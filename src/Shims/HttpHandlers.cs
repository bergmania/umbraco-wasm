using System.Net;

namespace Shims;

/// <summary>Skips handler settings the browser controls itself.</summary>
public static class HttpHandlers
{
    /// <summary>The browser always decompresses responses, and its handler throws when this is set.</summary>
    public static void IgnoreAutomaticDecompression(HttpClientHandler handler, DecompressionMethods methods)
    {
    }

    /// <summary>
    /// Replaces a client built on sockets, which the browser does not have. A client passed in by the caller is kept.
    /// The parameter is an object so that this project does not need a reference to every SDK.
    /// </summary>
    public static HttpClient CreateClient(object? argument) => argument as HttpClient ?? new HttpClient();

    /// <summary>The AWS SDK reads responses synchronously, which only works when they are already in memory.</summary>
    public static HttpClient CreateBufferedClient(object? argument) => new(new BufferingHandler());

    private sealed class BufferingHandler() : DelegatingHandler(new HttpClientHandler())
    {
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            HttpResponseMessage response = await base.SendAsync(request, cancellationToken);
            await response.Content.LoadIntoBufferAsync(cancellationToken);
            return response;
        }
    }
}
