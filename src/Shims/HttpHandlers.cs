using System.Net;

namespace Shims;

/// <summary>Skips handler settings the browser controls itself.</summary>
public static class HttpHandlers
{
    /// <summary>The browser always decompresses responses, and its handler throws when this is set.</summary>
    public static void IgnoreAutomaticDecompression(HttpClientHandler handler, DecompressionMethods methods)
    {
    }
}
