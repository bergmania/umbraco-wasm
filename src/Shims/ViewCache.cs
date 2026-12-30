using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Mvc.Razor.Compilation;
using Microsoft.AspNetCore.Razor.Hosting;

namespace Shims;

/// <summary>
/// Keeps compiled templates between starts. Compiling is slow in WebAssembly, and Umbraco only caches templates in memory.
/// The browser runs one compilation at a time, so the state between <see cref="Find"/> and <see cref="Save"/> can be static.
/// </summary>
public static class ViewCache
{
    private const string ContentRoot = "/app";
    private const string Models = $"{ContentRoot}/umbraco/Data/TEMP/InMemoryAuto";
    private const string Folder = $"{Models}/Views";

    private static string? _file;

    /// <summary>Looks for a compiled version of the template exactly as it is now.</summary>
    public static bool Find(string relativePath)
    {
        _file = FileFor(relativePath);
        return File.Exists($"{_file}.dll");
    }

    public static Stream Assembly() => new MemoryStream(File.ReadAllBytes($"{_file}.dll"));

    public static Stream? Symbols() => File.Exists($"{_file}.pdb") ? new MemoryStream(File.ReadAllBytes($"{_file}.pdb")) : null;

    public static CompiledViewDescriptor Describe(Assembly assembly) => new(new RazorCompiledItemLoader().LoadItems(assembly).Single());

    /// <summary>Stores a compiled template and removes older versions of it.</summary>
    public static void Save(Stream assembly, Stream? symbols)
    {
        if (_file is null)
        {
            return;
        }

        Directory.CreateDirectory(Folder);
        foreach (string old in Directory.GetFiles(Folder, $"{Path.GetFileName(_file).Split('-')[0]}-*"))
        {
            File.Delete(old);
        }

        // The assembly goes last, because its presence marks the entry as complete.
        Write($"{_file}.pdb", symbols);
        Write($"{_file}.dll", assembly);
    }

    private static void Write(string path, Stream? content)
    {
        if (content is null)
        {
            return;
        }

        using (FileStream file = File.Create(path))
        {
            content.CopyTo(file);
        }

        content.Position = 0;
    }

    /// <summary>The name covers everything that affects the result: the template, all imports, the models and the build.</summary>
    private static string? FileFor(string relativePath)
    {
        string template = ContentRoot + relativePath;
        string models = $"{Models}/models.hash";
        if (!File.Exists(template) || !File.Exists(models))
        {
            return null;
        }

        using IncrementalHash hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        IEnumerable<string> imports = Directory.GetFiles(ContentRoot, "_ViewImports.cshtml")
            .Concat(Directory.GetFiles($"{ContentRoot}/Views", "_ViewImports.cshtml", SearchOption.AllDirectories))
            .Order(StringComparer.Ordinal);
        foreach (string path in (string[])[template, .. imports, models, $"{ContentRoot}/build-id.txt"])
        {
            byte[] content = File.ReadAllBytes(path);
            hash.AppendData(Encoding.UTF8.GetBytes($"{path}\n{content.Length}\n"));
            hash.AppendData(content);
        }

        string name = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(relativePath)))[..16];
        return $"{Folder}/{name}-{Convert.ToHexString(hash.GetHashAndReset())[..32]}";
    }
}
