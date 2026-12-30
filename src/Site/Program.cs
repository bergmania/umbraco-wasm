using Site;

WebApplication app = await SiteApp.BuildAsync(WebApplication.CreateBuilder(args));
await app.RunAsync();
