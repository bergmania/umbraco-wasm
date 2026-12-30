using System.Runtime.InteropServices.JavaScript;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.Extensions.DependencyInjection;

namespace UmbracoWasm;

/// <summary>The JavaScript interop surface of the host.</summary>
public static partial class Bridge
{
    public const string ContentRoot = "/app";

    private static WebApplication? _app;
    private static BrowserServer? _server;

    [JSImport("responseStart", "bridge")]
    internal static partial void ResponseStart(int id, int status, string headersJson);

    [JSImport("responseChunk", "bridge")]
    internal static partial void ResponseChunk(int id, [JSMarshalAs<JSType.MemoryView>] Span<byte> chunk);

    [JSImport("responseEnd", "bridge")]
    internal static partial void ResponseEnd(int id, string? error);

    [JSExport]
    internal static void WriteFile(string path, byte[] content)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllBytes(path, content);
    }

    [JSExport]
    internal static byte[] ReadFile(string path) => File.ReadAllBytes(path);

    /// <summary>Lists files below a directory as JSON: path, size and last write time in ticks.</summary>
    [JSExport]
    internal static string ListFiles(string directory)
    {
        if (!Directory.Exists(directory))
        {
            return "[]";
        }

        IEnumerable<string> rows = new DirectoryInfo(directory)
            .EnumerateFiles("*", SearchOption.AllDirectories)
            .Select(f => $"[{JsonSerializer.Serialize(f.FullName)},{f.Length},\"{f.LastWriteTimeUtc.Ticks}\"]");
        return $"[{string.Join(',', rows)}]";
    }

    [JSExport]
    internal static async Task StartAsync(string origin)
    {
        try
        {
            _app = await WasmHost.StartAsync(new Uri(origin));
            _server = (BrowserServer)_app.Services.GetRequiredService<IServer>();
        }
        catch (Exception exception)
        {
            Console.Error.WriteLine(exception.ToString());
            throw;
        }
    }

    [JSExport]
    internal static Task HandleAsync(int id, string method, string url, string headersJson, byte[] body)
    {
        BrowserServer server = _server ?? throw new InvalidOperationException("The host is not started.");
        string[][] headers = JsonSerializer.Deserialize<string[][]>(headersJson) ?? [];
        return server.ProcessAsync(id, method, new Uri(url), headers, body);
    }

    [JSExport]
    internal static void Abort(int id) => _server?.Abort(id);
}
