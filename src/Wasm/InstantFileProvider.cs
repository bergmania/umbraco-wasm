using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Primitives;

namespace UmbracoWasm;

/// <summary>
/// Notices template edits on the next request. The default provider falls back to polling every four seconds in the browser.
/// </summary>
internal sealed class InstantFileProvider : IFileProvider
{
    private readonly IFileProvider _inner;

    public InstantFileProvider(IFileProvider inner) => _inner = inner;

    public IFileInfo GetFileInfo(string subpath) => _inner.GetFileInfo(subpath);

    public IDirectoryContents GetDirectoryContents(string subpath) => _inner.GetDirectoryContents(subpath);

    public IChangeToken Watch(string filter) => filter.Contains('*') ? _inner.Watch(filter) : new Token(_inner, filter);

    private sealed class Token : IChangeToken
    {
        private readonly IFileProvider _files;
        private readonly string _path;
        private readonly (bool Exists, long Length, DateTimeOffset LastModified) _initial;

        public Token(IFileProvider files, string path)
        {
            _files = files;
            _path = path;
            _initial = Read();
        }

        public bool HasChanged => Read() != _initial;

        public bool ActiveChangeCallbacks => false;

        public IDisposable RegisterChangeCallback(Action<object?> callback, object? state) => EmptyDisposable.Instance;

        private (bool Exists, long Length, DateTimeOffset LastModified) Read()
        {
            IFileInfo file = _files.GetFileInfo(_path);
            return file.Exists ? (true, file.Length, file.LastModified) : default;
        }
    }

    private sealed class EmptyDisposable : IDisposable
    {
        public static readonly EmptyDisposable Instance = new();

        public void Dispose()
        {
        }
    }
}
