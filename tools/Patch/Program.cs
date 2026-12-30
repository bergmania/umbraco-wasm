using System.IO.Compression;
using Mono.Cecil;
using Mono.Cecil.Cil;

// Usage: Patch <site directory> <output directory> <Shims.dll>
// Applies the IL changes that dependency injection can't make. Each patch checks how many places it matches.
(string site, string output, string shimsPath) = (args[0], args[1], args[2]);

using DefaultAssemblyResolver resolver = new();
resolver.AddSearchDirectory(site);
ReaderParameters parameters = new() { AssemblyResolver = resolver };
using ModuleDefinition shims = ModuleDefinition.ReadModule(shimsPath, parameters);

// OpenIddict needs a signing key to exist. Umbraco's tokens never use it, and the browser has no RSA.
Patch("Umbraco.Cms.Api.Common.dll", module =>
    Redirect(module, OpCodes.Call, "System.Security.Cryptography.RSA", "Create", Shim("PlaceholderRsa", "Create")));

// Examine hard-codes a merge scheduler that starts threads.
Patch("Examine.Lucene.dll", module =>
{
    (ILProcessor il, Instruction instruction) = Single(module, OpCodes.Newobj, "ErrorLoggingConcurrentMergeScheduler", ".ctor");
    il.InsertAfter(instruction, il.Create(OpCodes.Call, module.ImportReference(Shim("MergeSchedulers", "ToSerial"))));
});

// The Anthropic SDK turns on decompression, which the browser's HTTP handler does not allow.
Patch("Anthropic.dll", module =>
    Redirect(module, OpCodes.Callvirt, "System.Net.Http.HttpClientHandler", "set_AutomaticDecompression", Shim("HttpHandlers", "IgnoreAutomaticDecompression")));

// The Mistral and AWS SDKs build their HTTP client on sockets.
Patch("Mistral.SDK.dll", module => ReplaceBody(module, "MistralClient", "SetupClient", Shim("HttpHandlers", "CreateClient")));
Patch("AWSSDK.Core.dll", module => ReplaceBody(module, "HttpRequestMessageFactory", "CreateManagedHttpClient", Shim("HttpHandlers", "CreateBufferedClient")));

// Runtime compilation expects DLL files, threads and a file watcher.
Patch("Umbraco.Cms.DevelopmentMode.Backoffice.dll", module =>
{
    ReplaceBody(module, "RoslynCompiler", "CompileToFile", Shim("BrowserCompiler", "CompileModels"));
    ReplaceBody(module, "UmbracoRazorReferenceManager", "GetCompilationReferences", Shim("BrowserCompiler", "References"));
    ILProcessor options = Method(module, "CompilationOptionsProvider", "GetCompilationOptions").Body.GetILProcessor();
    options.InsertBefore(options.Body.Instructions.Single(i => i.OpCode == OpCodes.Ret), options.Create(OpCodes.Call, module.ImportReference(Shim("BrowserCompiler", "SingleThreaded"))));
    CacheViews(module);
    Redirect(module, OpCodes.Newobj, "System.IO.FileSystemWatcher", ".ctor", Shim("FileWatchers", "None"));
    Redirect(module, OpCodes.Callvirt, "System.IO.FileSystemWatcher", "add_Changed", Shim("FileWatchers", "IgnoreChanged"));
    Redirect(module, OpCodes.Callvirt, "System.IO.FileSystemWatcher", "set_EnableRaisingEvents", Shim("FileWatchers", "IgnoreEnable"), expected: 2);
});

// Razor finds tag helpers through its own copy of the reference list.
Patch("Microsoft.AspNetCore.Mvc.Razor.RuntimeCompilation.dll", module =>
    ReplaceBody(module, "RazorReferenceManager", "GetCompilationReferences", Shim("BrowserCompiler", "References")));

// Clean carries its images twice: in the seed, and in the package it installs from. The seed is already installed,
// and static hosts limit the size of one file.
Patch("Clean.dll", module =>
{
    const string name = "Clean.Migrations.package.zip";
    EmbeddedResource package = module.Resources.OfType<EmbeddedResource>().Single(r => r.Name == name);
    MemoryStream slim = new();
    using (ZipArchive source = new(package.GetResourceStream()))
    using (ZipArchive target = new(slim, ZipArchiveMode.Create, leaveOpen: true))
    using (Stream from = source.GetEntry("package.xml")!.Open())
    using (Stream to = target.CreateEntry("package.xml").Open())
    {
        from.CopyTo(to);
    }

    module.Resources.Remove(package);
    module.Resources.Add(new EmbeddedResource(name, package.Attributes, slim.ToArray()));
});

return 0;

MethodReference Shim(string type, string method) => shims.GetType($"Shims.{type}").Methods.Single(m => m.Name == method);

// Compiled templates survive a restart: look before compiling, and save before loading.
void CacheViews(ModuleDefinition module)
{
    (ILProcessor save, Instruction load) = Single(module, OpCodes.Callvirt, "InMemoryAssemblyLoadContextManager", "LoadCollectibleAssemblyFromStream");
    (Instruction assembly, Instruction symbols) = (load.Previous.Previous, load.Previous);
    if (!IsLoadLocal(assembly) || !IsLoadLocal(symbols))
    {
        throw new InvalidOperationException("CompileAndEmit has changed. Review the patch for this package version.");
    }

    save.InsertBefore(load, Copy(save, assembly));
    save.InsertBefore(load, Copy(save, symbols));
    save.InsertBefore(load, save.Create(OpCodes.Call, module.ImportReference(Shim("ViewCache", "Save"))));

    TypeDefinition compiler = module.GetTypes().Single(t => t.Name == "CollectibleRuntimeViewCompiler");
    MethodDefinition compile = compiler.Methods.Single(m => m.Name == "CompileAndEmit" && m.Parameters.Count == 1 && m.Parameters[0].ParameterType.FullName == "System.String");
    ILProcessor il = compile.Body.GetILProcessor();
    Instruction original = compile.Body.Instructions[0];
    foreach (Instruction instruction in (Instruction[])
    [
        il.Create(OpCodes.Ldarg_1),
        il.Create(OpCodes.Call, module.ImportReference(Shim("ViewCache", "Find"))),
        il.Create(OpCodes.Brfalse, original),
        il.Create(OpCodes.Ldarg_0),
        il.Create(OpCodes.Ldfld, compiler.Fields.Single(f => f.Name == "_loadContextManager")),
        il.Create(OpCodes.Call, module.ImportReference(Shim("ViewCache", "Assembly"))),
        il.Create(OpCodes.Call, module.ImportReference(Shim("ViewCache", "Symbols"))),
        il.Create(OpCodes.Callvirt, (MethodReference)load.Operand),
        il.Create(OpCodes.Call, module.ImportReference(Shim("ViewCache", "Describe"))),
        il.Create(OpCodes.Ret),
    ])
    {
        il.InsertBefore(original, instruction);
    }
}

bool IsLoadLocal(Instruction instruction) => instruction.OpCode.Name.StartsWith("ldloc", StringComparison.Ordinal);

Instruction Copy(ILProcessor il, Instruction instruction) => instruction.Operand is VariableDefinition variable ? il.Create(instruction.OpCode, variable) : il.Create(instruction.OpCode);

MethodDefinition Method(ModuleDefinition module, string type, string method)
    => module.GetTypes().Single(t => t.Name == type).Methods.Single(m => m.Name == method);

(ILProcessor Processor, Instruction Instruction) Single(ModuleDefinition module, OpCode opCode, string type, string method)
    => Calls(module, opCode, type, method, 1)[0];

void Redirect(ModuleDefinition module, OpCode opCode, string type, string method, MethodReference shim, int expected = 1)
{
    foreach ((_, Instruction instruction) in Calls(module, opCode, type, method, expected))
    {
        instruction.OpCode = OpCodes.Call;
        instruction.Operand = module.ImportReference(shim);
    }
}

// Passes the method's own arguments, without "this", to a static shim.
void ReplaceBody(ModuleDefinition module, string type, string method, MethodReference shim)
{
    MethodDefinition target = Method(module, type, method);
    if (target.Parameters.Count != shim.Parameters.Count)
    {
        throw new InvalidOperationException($"{type}.{method} has new parameters. Review the patch for this package version.");
    }

    target.Body = new MethodBody(target);
    ILProcessor il = target.Body.GetILProcessor();
    foreach (ParameterDefinition parameter in target.Parameters)
    {
        il.Emit(OpCodes.Ldarg, parameter);
    }

    il.Emit(OpCodes.Call, module.ImportReference(shim));
    il.Emit(OpCodes.Ret);
}

List<(ILProcessor Processor, Instruction Instruction)> Calls(ModuleDefinition module, OpCode opCode, string type, string method, int expected)
{
    var matches = module.GetTypes()
        .SelectMany(t => t.Methods)
        .Where(m => m.HasBody)
        .SelectMany(m => m.Body.Instructions
            .Where(i => i.OpCode == opCode && i.Operand is MethodReference r && r.Name == method && r.DeclaringType.FullName.EndsWith(type, StringComparison.Ordinal))
            .Select(i => (Processor: m.Body.GetILProcessor(), Instruction: i)))
        .ToList();
    return matches.Count == expected
        ? matches
        : throw new InvalidOperationException($"Expected {expected} calls to {type}.{method} in {module.Name}, found {matches.Count}. Review the patch for this package version.");
}

void Patch(string file, Action<ModuleDefinition> apply)
{
    using ModuleDefinition module = ModuleDefinition.ReadModule(Path.Combine(site, file), parameters);
    apply(module);
    module.Write(Path.Combine(output, file));
    Console.WriteLine($"Patched {file}");
}
