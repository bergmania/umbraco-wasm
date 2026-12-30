using Lucene.Net.Index;

namespace Shims;

/// <summary>Replaces Lucene's threaded merge scheduler with one that merges on the calling thread.</summary>
public static class MergeSchedulers
{
    public static IMergeScheduler ToSerial(IMergeScheduler original)
    {
        original.Dispose();
        return new SerialMergeScheduler();
    }
}
