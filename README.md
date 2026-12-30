# Umbraco 17 in WebAssembly

Umbraco CMS 17.9.0 with Umbraco.Automate 17.6.1 and Umbraco.AI 17.11.0, running entirely in a browser tab. The content comes from the Clean starter kit 7.0.8. The server is a plain static file server. ASP.NET Core, Razor, SQLite and the Management API run on .NET 10 in a web worker.

This is an experiment, not an official Umbraco product.

## Run it

Visitors to a hosted copy need none of this. The scripts turn the source into the static files in `artifacts/dist`.

You need macOS or Linux with Python 3, rsync, cpio and Node 22 or later. It's developed on an Apple silicon Mac, and GitHub Actions builds it on Ubuntu.

```bash
./setup.sh
```

```bash
./build.sh
```

```bash
./start.sh
```

`setup.sh` is only needed once. It installs the .NET SDK in this folder and leaves your own installation alone. Open http://localhost:5180/umbraco for the backoffice and http://localhost:5180 for the website. The login page shows the login and fills it in. "Start over" on that page deletes all changes.

Every visitor gets a private copy of the database in their own browser, so the demo login in `seed/demo-login.json` and the image key in `src/Site/appsettings.json` are public on purpose. Never use them on a real site.

## How a request travels

```mermaid
flowchart LR
  UI[Backoffice or website in an iframe] -->|fetch| SW[Service worker]
  SW -->|static file| FS[Static file server]
  SW -->|everything else| W[Web worker: .NET + Umbraco]
  W --> DB[(SQLite in memory)]
  DB -->|changed files every 2 s| IDB[(IndexedDB)]
```

## What is replaced

Umbraco's packages are the ones from NuGet. Services the browser can't support are swapped through dependency injection in `src/Wasm/WasmHost.cs`:

| Service | Reason | Replacement |
| --- | --- | --- |
| Web server | No sockets | `BrowserServer` |
| Data protection | No AES | AES-256-GCM from BouncyCastle |
| MainDom lock, machine info | No named semaphores or process ID | Single-host versions |
| Workflow queue and event publisher | They block a thread | `Channel<T>` versions |
| Search index storage | No threads or file locks | In-memory Lucene, rebuilt at startup |
| Temporary uploads | Umbraco blocks on async file reads | In-memory repository |

Some calls can't be reached that way, so `tools/Patch` rewrites them in eight assemblies at build time: an unused RSA key (Umbraco), a threaded merge scheduler (Examine), a decompression setting (Anthropic SDK), HTTP clients built on sockets (Mistral and AWS SDKs), and the compiler references, threading, file watcher and compiled template cache (Umbraco's development mode package and Razor runtime compilation). It also removes the second copy of Clean's images from `Clean.dll`. The build fails if a package update moves one of them.

## AI

The Umbraco.AI packages for Umbraco 17 are installed: prompts, agents, Copilot, search, Automate and 13 providers. Left out are the Deploy packages, which need Umbraco Deploy, and the Cloudflare, Z.AI and TypeSafe providers, whose services don't accept calls from a browser.

You can try it without an API key. [Umbraco.Community.AI.BrowserProvider](https://github.com/filipbech/Umbraco.Community.AI.BrowserProvider) by Filip Bech uses Gemini Nano, the model that is built into Chrome 148 and later on a computer. The seed has a connection, a default profile, an agent for Copilot and an "Improve text" prompt that use it. The "Browser model" tab in the AI section shows whether your computer can run the model, and downloads it. `src/Wasm/wwwroot/App_Plugins/BrowserModel` contains that tab and a fix for system prompts, which version 1.0.0 of the provider sends in an option that Chrome now ignores.

The other providers need your own key.

## Templates and models

ModelsBuilder runs in `InMemoryAuto` mode. Umbraco compiles templates and models with Roslyn in the web worker, and an edit shows on the next request. Roslyn reads the metadata of the assemblies that are already in memory, so there are no extra downloads.

Compiled templates are cached in `umbraco/Data/TEMP/InMemoryAuto/Views` and saved in IndexedDB (`src/Shims/ViewCache.cs`). The cache key covers the template, every `_ViewImports.cshtml`, the models and the build. `build.sh` fills the cache for the starter kit with `tools/precompile.mjs`, so the first visitor doesn't wait for the compiler.

## Refresh the seed

The seed in `seed/` (databases, media and generated models) comes from the native site. Start it with `./run-native.sh`, change it and stop it. `tools/refresh-seed.sh` copies the main database without logins and the name of your computer. Copy `Automate.sqlite.db` from `src/Site/umbraco/Data` and the files in `src/Site/wwwroot/media` yourself. `all.dll.path` must point to the path under `/app`.

## Hosting

`artifacts/dist` is the whole site: static files, no server code. The host must:

- serve it from the root of its own (sub)domain over HTTPS. Umbraco uses fixed addresses such as `/umbraco` and `/media`, so a folder on another site doesn't work.
- return `index.html` for unknown addresses.

`wrangler.jsonc` and `_headers` set this up for Cloudflare Pages. GitHub Actions builds and tests every push (`.github/workflows/build.yml`). To publish, run the workflow by hand with "Publish to Cloudflare Pages" checked. That needs a Pages project named `umbraco-wasm` and two repository secrets, `CLOUDFLARE_API_TOKEN` (permission: Cloudflare Pages, Edit) and `CLOUDFLARE_ACCOUNT_ID`. The build fails if a file is over Cloudflare's 25 MiB limit, or, on your own computer, if a file contains your user or computer name. Everything in the folder is public, including the demo password and the seed database.

## Tests

With no server running:

- `node tools/content-test.mjs`
- `node tools/automate-test.mjs`
- `node tools/ai-test.mjs`
- `node tools/template-test.mjs`
- `node tools/clean-test.mjs`
- `node tools/upgrade-test.mjs`

`tools/browser-test.js` is a Playwright snippet for the full journey in a real browser. It needs `tools/serve.mjs` and `tools/lib/mock-model.mjs`.

`tools/update-test.js` is another one. It checks that Umbraco still opens for a returning visitor after you publish a new build. It needs `tools/serve.mjs` and `tools/lib/update-server.mjs`.

## Limits

- One tab at a time can run the host.
- A change made less than about two seconds before you close the tab can be lost.
- API keys are stored in this browser's IndexedDB. The encryption key sits next to them, so treat them as readable by anyone with access to the browser profile.
- AI calls go straight from the browser to the provider. The provider must allow that (CORS). The tests use a mock, not the real services.
- Gemini Nano can't use tools, so agents can only chat with it. Chrome lists English, German, French, Spanish and Japanese as supported.
- AI Search is installed but not set up. It needs a profile for embeddings, which Gemini Nano doesn't offer.
- Email and calls to servers without CORS don't work.
- The news dashboard is empty and the telemetry job is removed. The browser test sees no outside calls except to the AI provider. Clean's fonts and scripts are local copies in `src/Site/wwwroot/assets/vendor`. The Packages section embeds the Umbraco Marketplace, so opening it contacts umbraco.com.
- The first template edit after a start takes about five seconds, because the compiler has to warm up. Later edits take about half a second. Changing a document type recompiles all templates, so the next page view can take about five seconds too.
- Clean links to `/media/favicon.png`, which the package does not contain.

## License

The code is [MIT](LICENSE). The templates, images and content come from [Clean](https://github.com/prjseal/Clean) by Paul Seal (MIT). `src/Site/wwwroot/assets/vendor/README.md` lists the fonts and scripts. A build contains many NuGet packages with their own licenses, and writes them to `licenses.txt`.
