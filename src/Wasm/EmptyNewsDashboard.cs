using Umbraco.Cms.Api.Management.Services.NewsDashboard;
using Umbraco.Cms.Api.Management.ViewModels.NewsDashboard;

namespace UmbracoWasm;

/// <summary>Keeps the backoffice from fetching news from umbraco.com. Everything runs locally.</summary>
public sealed class EmptyNewsDashboard : INewsDashboardService
{
    public Task<NewsDashboardResponseModel> GetItemsAsync() => Task.FromResult(new NewsDashboardResponseModel { Items = [] });
}
