using Umbraco.Community.AI.BrowserProvider;

namespace Site;

/// <summary>Builds the Umbraco application. Shared by the native host and the WebAssembly host.</summary>
public static class SiteApp
{
    public static async Task<WebApplication> BuildAsync(WebApplicationBuilder builder, Action<IUmbracoBuilder>? beforeBackOffice = null, Action<IUmbracoBuilder>? afterComposers = null)
    {
        IUmbracoBuilder umbraco = builder.CreateUmbracoBuilder();
        beforeBackOffice?.Invoke(umbraco);
        umbraco.AddBackOffice().AddWebsite().AddComposers();
        umbraco.Services.AddBrowserAI();
        afterComposers?.Invoke(umbraco);
        umbraco.Build();

        WebApplication app = builder.Build();
        await app.BootUmbracoAsync();

        app.UseUmbraco()
            .WithMiddleware(u =>
            {
                u.UseBackOffice();
                u.UseWebsite();
            })
            .WithEndpoints(u =>
            {
                u.UseBackOfficeEndpoints();
                u.UseWebsiteEndpoints();
            });

        return app;
    }
}
