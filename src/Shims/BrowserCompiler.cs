using System.Reflection;
using System.Reflection.Metadata;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.Emit;

namespace Shims;

/// <summary>Lets Umbraco compile models and Razor templates in the browser.</summary>
public static class BrowserCompiler
{
    /// <summary>One assembly name per line. Written by tools/assemble.sh.</summary>
    private const string AssemblyList = "/app/compile-references.txt";

    private static IReadOnlyList<MetadataReference>? _references;

    /// <summary>The browser has no DLL files, so read the metadata of the assemblies the runtime already holds in memory.</summary>
    public static IReadOnlyList<MetadataReference> References()
        => _references ??= [.. File.ReadLines(AssemblyList).Where(name => name.Length > 0).Select(Reference)];

    /// <summary>Roslyn's parallel mode blocks threads, and the browser has only one.</summary>
    public static CSharpCompilationOptions SingleThreaded(CSharpCompilationOptions options) => options.WithConcurrentBuild(false);

    /// <summary>Does the same as Umbraco's RoslynCompiler.CompileToFile, with the references and options above.</summary>
    public static void CompileModels(string sourcePath, string assemblyPath)
    {
        SyntaxTree tree = CSharpSyntaxTree.ParseText(
            File.ReadAllText(sourcePath),
            CSharpParseOptions.Default.WithLanguageVersion(LanguageVersion.Latest));
        CSharpCompilation compilation = CSharpCompilation.Create(
            "ModelsGeneratedAssembly",
            [tree],
            References(),
            SingleThreaded(new CSharpCompilationOptions(
                OutputKind.DynamicallyLinkedLibrary,
                optimizationLevel: OptimizationLevel.Release,
                assemblyIdentityComparer: DesktopAssemblyIdentityComparer.Default)));

        EmitResult result = compilation.Emit(assemblyPath);
        if (!result.Success)
        {
            throw new InvalidOperationException(
                "Roslyn could not compile the models:\n" + string.Join('\n', result.Diagnostics.Where(d => d.Severity == DiagnosticSeverity.Error)));
        }
    }

    private static unsafe MetadataReference Reference(string name)
    {
        Assembly assembly = Assembly.Load(name);
        if (!assembly.TryGetRawMetadata(out byte* metadata, out int length))
        {
            throw new InvalidOperationException($"No metadata available for {name}.");
        }

        // The runtime never unloads these assemblies, so the pointer stays valid.
        return AssemblyMetadata.Create(ModuleMetadata.CreateFromMetadata((IntPtr)metadata, length)).GetReference(filePath: name);
    }
}
