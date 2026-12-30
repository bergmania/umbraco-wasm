using Umbraco.Cms.Core.Factories;

namespace UmbracoWasm;

/// <summary>Identifies this host without a process ID, which the browser does not have.</summary>
public sealed class BrowserMachineInfo : IMachineInfoFactory
{
    private readonly string _localIdentity = $"browser/{Guid.NewGuid():N}";

    public string GetMachineIdentifier() => "browser";

    public string GetLocalIdentity() => _localIdentity;
}
