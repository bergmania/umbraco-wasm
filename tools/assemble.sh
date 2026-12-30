#!/usr/bin/env bash
# Collects the runtime, static assets and the server's virtual file system in artifacts/dist.
set -e
cd "$(dirname "$0")/.."
D=artifacts/dist; mkdir -p $D
# Start clean, but keep the folder itself, because the static server uses it.
find $D -mindepth 1 -maxdepth 1 -exec rm -rf {} +
rsync -a --delete artifacts/wasm/wwwroot/_framework/ $D/_framework/
# The site's own files can be edited in the backoffice, so Umbraco serves those instead of the static server.
rsync -a --exclude '*.map' --exclude mockServiceWorker.js --exclude /media --exclude /css --exclude /scripts --exclude /assets artifacts/site/wwwroot/ $D/
rsync -a src/Wasm/wwwroot/ $D/
V=$D/__host/vfs; rm -rf $V; mkdir -p $V/umbraco/Data/TEMP/InMemoryAuto $V/Views $V/wwwroot
cp src/Site/appsettings.json $V/
# The browser has no DLL folder to scan, so tell Umbraco which assemblies contain composers.
(cd artifacts/site && ls Umbraco*.dll Clean*.dll | grep -v SqlServer | sed 's/\.dll$//' | paste -sd, -) > $V/type-finder.txt
# Templates and models can use any assembly in the app.
(cd src/Wasm/bin/Release/net10.0 && ls *.dll | sed 's/\.dll$//') > $V/compile-references.txt
rsync -a src/Site/Views/ $V/Views/
rsync -a src/Site/wwwroot/{css,assets} $V/wwwroot/
rsync -a seed/media/ $V/wwwroot/media/
rsync -a seed/models/ $V/umbraco/Data/TEMP/InMemoryAuto/
# Compiled templates are only valid for the exact build they come from.
ls $D/_framework | shasum -a 256 | cut -d' ' -f1 > $V/build-id.txt
if [ -d artifacts/compiled-views ]; then rsync -a artifacts/compiled-views/ $V/umbraco/Data/TEMP/InMemoryAuto/Views/; fi
cp seed/data/*.db $V/umbraco/Data/
(cd artifacts/site/wwwroot && find . -name umbraco-package.json | cpio -pdmu --quiet "$OLDPWD/$V/wwwroot")
mkdir -p $V/wwwroot/App_Plugins/DemoLogin && cp src/Wasm/wwwroot/App_Plugins/DemoLogin/umbraco-package.json $V/wwwroot/App_Plugins/DemoLogin/
# The demo login is shown on the login page. Everyone who gets the build can read it, so never reuse this password.
python3 -c 'import json;a=json.load(open("seed/demo-login.json"));print(json.dumps({k:a[k] for k in ("email","password")}))' > $D/App_Plugins/DemoLogin/credentials.json
# The server reads the login and backoffice logos from its web root.
rm -rf $V/wwwroot/umbraco/backoffice/assets; mkdir -p $V/wwwroot/umbraco/assets
cp artifacts/site/wwwroot/umbraco/assets/* $V/wwwroot/umbraco/assets/
(cd $V && find . -type f | sed 's#^\./##' | sort | python3 -c 'import sys,json;print(json.dumps(sys.stdin.read().split("\n")[:-1]))') > $D/__host/vfs.json
python3 tools/notices.py src/Site/obj/project.assets.json $D/licenses.txt
# The service worker needs to know which paths are static files.
(cd $D && find . -type f -not -path './__host/*' -not -path './_framework/*' -not -name index.html -not -name sw.js | sed 's#^\.##' | python3 -c 'import sys,json;print(json.dumps(sys.stdin.read().split("\n")[:-1]))') > $D/__host/static.json
node tools/scrub.mjs
# A static host rejects files that are too large, so find out here.
large=$(find $D -type f -size +25600k); [ -z "$large" ] || { echo "Too large for Cloudflare (25 MiB): $large"; exit 1; }
