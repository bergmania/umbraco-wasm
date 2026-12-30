using System.Collections.Concurrent;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;

namespace UmbracoWasm;

/// <summary>An <see cref="IServer"/> that receives requests from JavaScript instead of a socket.</summary>
public sealed class BrowserServer : IServer
{
    private readonly ConcurrentDictionary<int, CancellationTokenSource> _active = new();
    private Func<IFeatureCollection, Task>? _process;

    public BrowserServer(Uri origin)
    {
        ServerAddressesFeature addresses = new();
        addresses.Addresses.Add(origin.GetLeftPart(UriPartial.Authority));
        Features.Set<IServerAddressesFeature>(addresses);
    }

    public IFeatureCollection Features { get; } = new FeatureCollection();

    public Task StartAsync<TContext>(IHttpApplication<TContext> application, CancellationToken cancellationToken)
        where TContext : notnull
    {
        _process = async features =>
        {
            BrowserResponse response = (BrowserResponse)features.Get<IHttpResponseFeature>()!;
            TContext context = application.CreateContext(features);
            Exception? failure = null;
            try
            {
                await application.ProcessRequestAsync(context);
                await response.CompleteAsync();
            }
            catch (Exception exception)
            {
                failure = exception;
                response.Fail(exception);
            }

            await response.FireCompletedAsync();
            application.DisposeContext(context, failure);
        };
        return Task.CompletedTask;
    }

    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;

    public void Dispose()
    {
    }

    public void Abort(int id)
    {
        if (_active.TryGetValue(id, out CancellationTokenSource? source))
        {
            source.Cancel();
        }
    }

    public async Task ProcessAsync(int id, string method, Uri url, string[][] headers, byte[] body)
    {
        // Leave the JavaScript call stack before running the pipeline.
        await Task.Yield();

        using CancellationTokenSource aborted = new();
        _active[id] = aborted;
        try
        {
            HeaderDictionary requestHeaders = new() { ["Host"] = url.Authority };
            foreach (string[] header in headers)
            {
                requestHeaders.Append(header[0], header[1]);
            }

            if (body.Length > 0)
            {
                requestHeaders.ContentLength = body.Length;
            }

            BrowserResponse response = new(id);
            FeatureCollection features = new();
            features.Set<IHttpRequestFeature>(new HttpRequestFeature
            {
                Method = method,
                Scheme = url.Scheme,
                Protocol = "HTTP/1.1",
                PathBase = string.Empty,
                Path = Uri.UnescapeDataString(url.AbsolutePath),
                QueryString = url.Query,
                RawTarget = url.PathAndQuery,
                Headers = requestHeaders,
                Body = new MemoryStream(body, writable: false),
            });
            features.Set<IHttpRequestBodyDetectionFeature>(new BodyDetection(body.Length > 0));
            features.Set<IHttpResponseFeature>(response);
            features.Set<IHttpResponseBodyFeature>(response);
            features.Set<IHttpRequestLifetimeFeature>(new HttpRequestLifetimeFeature { RequestAborted = aborted.Token });
            features.Set<IHttpConnectionFeature>(new HttpConnectionFeature
            {
                ConnectionId = "browser",
                RemoteIpAddress = System.Net.IPAddress.Loopback,
                LocalIpAddress = System.Net.IPAddress.Loopback,
                LocalPort = url.Port,
            });
            features.Set<IHttpMaxRequestBodySizeFeature>(new BodySizeLimit());

            await _process!(features);
        }
        finally
        {
            _active.TryRemove(id, out _);
        }
    }

    private sealed record BodyDetection(bool CanHaveBody) : IHttpRequestBodyDetectionFeature;

    private sealed class BodySizeLimit : IHttpMaxRequestBodySizeFeature
    {
        public bool IsReadOnly => false;

        public long? MaxRequestBodySize { get; set; }
    }
}
