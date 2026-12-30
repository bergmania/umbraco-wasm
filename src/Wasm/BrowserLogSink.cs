using Serilog.Core;
using Serilog.Events;

namespace UmbracoWasm;

/// <summary>Writes warnings and errors to the browser console. Set LOG_LEVEL to change the threshold.</summary>
public sealed class BrowserLogSink : ILogEventSink
{
    private readonly LogEventLevel _minimum =
        Enum.TryParse(Environment.GetEnvironmentVariable("LOG_LEVEL"), out LogEventLevel level) ? level : LogEventLevel.Warning;

    public void Emit(LogEvent logEvent)
    {
        if (logEvent.Level < _minimum)
        {
            return;
        }

        string source = logEvent.Properties.TryGetValue("SourceContext", out LogEventPropertyValue? value) ? value.ToString("l", null) : string.Empty;
        string line = $"[{logEvent.Level}] {source}: {logEvent.RenderMessage()}";
        (logEvent.Level >= LogEventLevel.Error ? Console.Error : Console.Out)
            .WriteLine(logEvent.Exception is null ? line : $"{line}\n{logEvent.Exception}");
    }
}
