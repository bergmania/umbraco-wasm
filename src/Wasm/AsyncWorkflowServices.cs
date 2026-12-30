using System.Threading.Channels;
using Microsoft.Extensions.Logging;
using WorkflowCore.Interface;
using WorkflowCore.Models.LifeCycleEvents;

namespace UmbracoWasm;

/// <summary>An in-memory workflow queue that awaits work instead of blocking a thread.</summary>
public sealed class AsyncQueueProvider : IQueueProvider
{
    private static readonly TimeSpan _idle = TimeSpan.FromSeconds(1);
    private readonly Dictionary<QueueType, Channel<string>> _channels =
        Enum.GetValues<QueueType>().ToDictionary(type => type, _ => Channel.CreateUnbounded<string>());

    public bool IsDequeueBlocking => true;

    public Task QueueWork(string id, QueueType queue) => _channels[queue].Writer.WriteAsync(id).AsTask();

    public async Task<string> DequeueWork(QueueType queue, CancellationToken cancellationToken)
    {
        using CancellationTokenSource timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(_idle);
        try
        {
            return await _channels[queue].Reader.ReadAsync(timeout.Token);
        }
        catch (OperationCanceledException)
        {
            // The contract signals an empty queue with null.
            return null!;
        }
    }

    public Task Start() => Task.CompletedTask;

    public Task Stop() => Task.CompletedTask;

    public void Dispose()
    {
    }
}

/// <summary>Publishes workflow life cycle events from an async loop.</summary>
public sealed class AsyncLifeCycleEventPublisher(ILifeCycleEventHub hub, ILogger<AsyncLifeCycleEventPublisher> logger) : ILifeCycleEventPublisher
{
    private Channel<LifeCycleEvent>? _events;

    public void PublishNotification(LifeCycleEvent evt) => _events?.Writer.TryWrite(evt);

    public void Start()
    {
        _events = Channel.CreateUnbounded<LifeCycleEvent>();
        _ = PumpAsync(_events.Reader);
    }

    public void Stop() => _events?.Writer.TryComplete();

    public void Dispose() => Stop();

    private async Task PumpAsync(ChannelReader<LifeCycleEvent> reader)
    {
        await foreach (LifeCycleEvent item in reader.ReadAllAsync())
        {
            try
            {
                await hub.PublishNotification(item);
            }
            catch (Exception exception)
            {
                logger.LogError(exception, "Publishing a workflow life cycle event failed");
            }
        }
    }
}
