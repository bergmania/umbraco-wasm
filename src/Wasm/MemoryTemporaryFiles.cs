using System.Collections.Concurrent;
using Umbraco.Cms.Core.Models.TemporaryFile;
using Umbraco.Cms.Core.Persistence.Repositories;

namespace UmbracoWasm;

/// <summary>
/// Keeps uploads in memory until they are attached to content. Umbraco's validators block on this repository,
/// which only works here when the reads complete synchronously.
/// </summary>
public sealed class MemoryTemporaryFiles : ITemporaryFileRepository
{
    private readonly ConcurrentDictionary<Guid, TemporaryFileModel> _files = new();

    public Task<TemporaryFileModel?> GetAsync(Guid key) => Task.FromResult(_files.GetValueOrDefault(key));

    public async Task SaveAsync(TemporaryFileModel model)
    {
        await using Stream source = model.OpenReadStream();
        using MemoryStream copy = new();
        await source.CopyToAsync(copy);
        byte[] content = copy.ToArray();
        _files[model.Key] = new TemporaryFileModel
        {
            FileName = model.FileName,
            Key = model.Key,
            AvailableUntil = model.AvailableUntil,
            OpenReadStream = () => new MemoryStream(content, writable: false),
        };
    }

    public Task DeleteAsync(Guid key)
    {
        _files.TryRemove(key, out _);
        return Task.CompletedTask;
    }

    public Task<IEnumerable<Guid>> CleanUpOldTempFiles(DateTime dateTime)
    {
        Guid[] expired = [.. _files.Values.Where(f => f.AvailableUntil < dateTime).Select(f => f.Key)];
        foreach (Guid key in expired)
        {
            _files.TryRemove(key, out _);
        }

        return Task.FromResult<IEnumerable<Guid>>(expired);
    }
}
