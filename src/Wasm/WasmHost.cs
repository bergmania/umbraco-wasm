using Examine.Lucene;
using Examine.Lucene.Directories;
using Examine.Lucene.Providers;
using Lucene.Net.Store;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Mvc.Razor.RuntimeCompilation;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;
using Site;
using Umbraco.Cms.Api.Management.Services.NewsDashboard;
using Umbraco.Cms.Core;
using Umbraco.Cms.Core.DependencyInjection;
using Umbraco.Cms.Core.Factories;
using Umbraco.Cms.Core.Persistence.Repositories;
using Umbraco.Cms.Core.Runtime;
using Umbraco.Cms.Core.Services;
using Umbraco.Cms.Infrastructure.BackgroundJobs.Jobs;
using Umbraco.Cms.Infrastructure.Examine;
using WorkflowCore.Interface;

namespace UmbracoWasm;

/// <summary>Builds and starts Umbraco with replacements for everything the browser runtime does not support.</summary>
public static class WasmHost
{
    public static async Task<WebApplication> StartAsync(Uri origin)
    {
        Environment.SetEnvironmentVariable("DOTNET_hostBuilder__reloadConfigOnChange", "false");
        Environment.SetEnvironmentVariable("ASPNETCORE_hostBuilder__reloadConfigOnChange", "false");

        WebApplicationBuilder builder = WebApplication.CreateBuilder(new WebApplicationOptions
        {
            ApplicationName = "Site",
            ContentRootPath = Bridge.ContentRoot,
            WebRootPath = "wwwroot",
            EnvironmentName = Environments.Development,
        });
        builder.Host.UseDefaultServiceProvider(o => o.ValidateOnBuild = o.ValidateScopes = false);
        builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Serilog:Using:0"] = "Umbraco.Infrastructure",
            ["Serilog:WriteTo:0:Name"] = "UmbracoFile",
            ["Serilog:WriteTo:0:Args:Enabled"] = "false",
            ["ConnectionStrings:umbracoDbDSN"] = "Data Source=/app/umbraco/Data/Umbraco.sqlite.db;Foreign Keys=True;Pooling=True",
            ["ConnectionStrings:umbracoAutomateDbDSN"] = "Data Source=/app/umbraco/Data/Automate.sqlite.db;Foreign Keys=True;Pooling=True",
        });

        string[] assemblies = File.ReadAllText($"{Bridge.ContentRoot}/type-finder.txt").Trim().Split(',');
        builder.Configuration.AddInMemoryCollection(assemblies.Select((name, index) =>
            KeyValuePair.Create($"Umbraco:CMS:TypeFinder:AdditionalEntryAssemblies:{index}", (string?)name)));

        WebApplication app = await SiteApp.BuildAsync(builder, afterComposers: umbraco => Replace(umbraco, origin));
        await app.StartAsync();
        await UpgradeFinishedAsync(app.Services.GetRequiredService<IRuntimeState>());

        // The search indexes live in memory. Umbraco waits a minute before it rebuilds them, so do it now.
        await app.Services.GetRequiredService<IIndexRebuilder>()
            .RebuildIndexesAsync(onlyEmptyIndexes: false, TimeSpan.Zero, useBackgroundThread: false);
        return app;
    }

    /// <summary>
    /// Waits for package migrations. Umbraco runs them in the background when a returning visitor's database is older
    /// than the build, and indexes filled before they finish stay empty.
    /// </summary>
    private static async Task UpgradeFinishedAsync(IRuntimeState state)
    {
        while (state.Level != RuntimeLevel.Run)
        {
            if (state.Level == RuntimeLevel.BootFailed)
            {
                throw new InvalidOperationException("Umbraco could not start.", state.BootFailedException);
            }

            await Task.Delay(50);
        }
    }

    private static void Replace(IUmbracoBuilder umbraco, Uri origin)
    {
        IServiceCollection services = umbraco.Services;
        services.Replace(ServiceDescriptor.Singleton<IServer>(new BrowserServer(origin)));
        services.Replace(ServiceDescriptor.Singleton<IHostLifetime, BrowserLifetime>());
        services.Replace(ServiceDescriptor.Singleton<IMainDomLock, BrowserMainDomLock>());
        services.AddSingleton<Serilog.Core.ILogEventSink, BrowserLogSink>();
        services.Replace(ServiceDescriptor.Singleton<IMachineInfoFactory, BrowserMachineInfo>());
        services.RemoveAll<INewsDashboardService>();
        services.AddSingleton<INewsDashboardService, EmptyNewsDashboard>();
        services.Replace(ServiceDescriptor.Singleton<ITemporaryFileRepository, MemoryTemporaryFiles>());
        services.RemoveAll<IDataProtectionProvider>();
        services.AddSingleton<IDataProtectionProvider>(_ => ManagedDataProtection.Load("/app/umbraco/Data/master.key"));
        services.PostConfigureAll<LuceneDirectoryIndexOptions>(o =>
        {
            o.DirectoryFactory = new MemoryDirectoryFactory();
            o.NrtEnabled = false;
        });

        services.Replace(ServiceDescriptor.Singleton<IQueueProvider, AsyncQueueProvider>());
        services.Replace(ServiceDescriptor.Singleton<ILifeCycleEventPublisher, AsyncLifeCycleEventPublisher>());

#pragma warning disable ASPDEPR003 // Umbraco compiles templates at runtime through these options.
        services.PostConfigure<MvcRazorRuntimeCompilationOptions>(o =>
        {
            for (int i = 0; i < o.FileProviders.Count; i++)
            {
                o.FileProviders[i] = new InstantFileProvider(o.FileProviders[i]);
            }
        });
#pragma warning restore ASPDEPR003

        // DataProtectionHostedService warms up the key ring, which needs AES.
        // RebuildOnStartedHandler repeats the index rebuild that StartAsync already did. It also sleeps for a minute
        // inside the background queue, which delays every other index update.
        // ReportSiteJob sends telemetry to umbraco.com, and nothing may leave the browser on its own.
        Remove(services, "DataProtectionHostedService", "RebuildOnStartedHandler", nameof(ReportSiteJob));
    }

    /// <summary>Removes registrations by implementation type name. Fails when a package update renames one of them.</summary>
    private static void Remove(IServiceCollection services, params string[] implementationNames)
    {
        foreach (string name in implementationNames)
        {
            ServiceDescriptor[] matches = [.. services.Where(d => !d.IsKeyedService && d.ImplementationType?.Name == name)];
            if (matches.Length == 0)
            {
                throw new InvalidOperationException($"No registration found for {name}. Review WasmHost for this package version.");
            }

            foreach (ServiceDescriptor match in matches)
            {
                services.Remove(match);
            }
        }
    }

    private sealed class BrowserLifetime : IHostLifetime
    {
        public Task WaitForStartAsync(CancellationToken cancellationToken) => Task.CompletedTask;

        public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;
    }

    /// <summary>The service worker guarantees a single host, so there is nothing to lock.</summary>
    private sealed class BrowserMainDomLock : IMainDomLock
    {
        public Task<bool> AcquireLockAsync(int millisecondsTimeout) => Task.FromResult(true);

        public Task ListenAsync() => new TaskCompletionSource().Task;

        public void Dispose()
        {
        }
    }

    private sealed class MemoryDirectoryFactory : IDirectoryFactory
    {
        public Lucene.Net.Store.Directory CreateDirectory(LuceneIndex luceneIndex, bool forceUnlock) => new RAMDirectory();

        public void Dispose()
        {
        }
    }
}
