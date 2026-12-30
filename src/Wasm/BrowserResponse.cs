using System.IO.Pipelines;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;

namespace UmbracoWasm;

/// <summary>Streams a response back to JavaScript as start, chunk and end events.</summary>
public sealed class BrowserResponse : Stream, IHttpResponseFeature, IHttpResponseBodyFeature
{
    private readonly int _id;
    private readonly Stack<(Func<object, Task> Callback, object State)> _onStarting = new();
    private readonly Stack<(Func<object, Task> Callback, object State)> _onCompleted = new();
    private PipeWriter? _writer;
    private bool _ended;

    public BrowserResponse(int id)
    {
        _id = id;
        Body = this;
    }

    public int StatusCode { get; set; } = StatusCodes.Status200OK;

    public string? ReasonPhrase { get; set; }

    public IHeaderDictionary Headers { get; set; } = new HeaderDictionary();

    public Stream Body { get; set; }

    public bool HasStarted { get; private set; }

    public Stream Stream => this;

    public PipeWriter Writer => _writer ??= PipeWriter.Create(this, new StreamPipeWriterOptions(leaveOpen: true));

    public override bool CanRead => false;

    public override bool CanSeek => false;

    public override bool CanWrite => true;

    public override long Length => throw new NotSupportedException();

    public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }

    public void OnStarting(Func<object, Task> callback, object state)
    {
        if (HasStarted)
        {
            throw new InvalidOperationException("The response has already started.");
        }

        _onStarting.Push((callback, state));
    }

    public void OnCompleted(Func<object, Task> callback, object state) => _onCompleted.Push((callback, state));

    public void DisableBuffering()
    {
    }

    public async Task StartAsync(CancellationToken cancellationToken = default)
    {
        if (HasStarted)
        {
            return;
        }

        while (_onStarting.TryPop(out (Func<object, Task> Callback, object State) item))
        {
            await item.Callback(item.State);
        }

        SendHead();
    }

    public Task SendFileAsync(string path, long offset, long? count, CancellationToken cancellationToken = default) =>
        SendFileFallback.SendFileAsync(this, path, offset, count, cancellationToken);

    public async Task CompleteAsync()
    {
        if (_ended)
        {
            return;
        }

        if (_writer is not null)
        {
            await _writer.FlushAsync();
        }

        await StartAsync();
        End(null);
    }

    public void Fail(Exception exception)
    {
        if (_ended)
        {
            return;
        }

        Console.Error.WriteLine(exception.ToString());
        if (!HasStarted)
        {
            StatusCode = StatusCodes.Status500InternalServerError;
            Headers.Clear();
            SendHead();
            End(null);
            return;
        }

        End(exception.GetType().Name);
    }

    public async Task FireCompletedAsync()
    {
        while (_onCompleted.TryPop(out (Func<object, Task> Callback, object State) item))
        {
            try
            {
                await item.Callback(item.State);
            }
            catch (Exception exception)
            {
                Console.Error.WriteLine(exception.ToString());
            }
        }
    }

    public override async ValueTask WriteAsync(ReadOnlyMemory<byte> buffer, CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();
        await StartAsync(cancellationToken);
        Send(buffer.Span);
    }

    public override Task WriteAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken) =>
        WriteAsync(buffer.AsMemory(offset, count), cancellationToken).AsTask();

    public override void Write(byte[] buffer, int offset, int count)
    {
        // Only works when the OnStarting callbacks complete synchronously. This runtime cannot block.
        StartAsync().GetAwaiter().GetResult();
        Send(buffer.AsSpan(offset, count));
    }

    public override void Flush() => StartAsync().GetAwaiter().GetResult();

    public override Task FlushAsync(CancellationToken cancellationToken) => StartAsync(cancellationToken);

    public override int Read(byte[] buffer, int offset, int count) => throw new NotSupportedException();

    public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();

    public override void SetLength(long value) => throw new NotSupportedException();

    private void Send(ReadOnlySpan<byte> data)
    {
        if (data.Length > 0 && !_ended)
        {
            Bridge.ResponseChunk(_id, data.ToArray());
        }
    }

    private void SendHead()
    {
        HasStarted = true;
        string[][] headers = [.. Headers.SelectMany(h => h.Value.Select(v => new[] { h.Key, v ?? string.Empty }))];
        Bridge.ResponseStart(_id, StatusCode, JsonSerializer.Serialize(headers));
    }

    private void End(string? error)
    {
        _ended = true;
        Bridge.ResponseEnd(_id, error);
    }
}
