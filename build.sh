#!/usr/bin/env bash
# Full build: site, patches, WebAssembly host and the static output in artifacts/dist.
set -e
cd "$(dirname "$0")"; . ./env.sh
dotnet publish src/Site -c Release -o artifacts/site -v q
dotnet build src/Shims -c Release -v q
mkdir -p artifacts/patched
dotnet run --project tools/Patch -c Release -- artifacts/site artifacts/patched src/Shims/bin/Release/net10.0/Shims.dll
cp src/Shims/bin/Release/net10.0/Shims.dll artifacts/patched/
# Publish adds files but never removes old ones.
rm -rf artifacts/wasm
dotnet publish src/Wasm -c Release -o artifacts/wasm -v q
rm -rf artifacts/compiled-views
tools/assemble.sh
# Compile the starter kit's templates now, so the first visitor does not have to wait for it.
node tools/precompile.mjs
tools/assemble.sh
