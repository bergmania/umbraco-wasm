namespace Shims;

/// <summary>The browser has no FileSystemWatcher. Umbraco uses one to notice models files that are edited outside the backoffice.</summary>
public static class FileWatchers
{
    public static FileSystemWatcher? None(string path) => null;

    public static void IgnoreChanged(FileSystemWatcher? watcher, FileSystemEventHandler handler)
    {
    }

    public static void IgnoreEnable(FileSystemWatcher? watcher, bool value)
    {
    }
}
