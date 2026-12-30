#!/usr/bin/env bash
# Publish, assemble and boot under Node. Arguments are the paths to request.
cd "$(dirname "$0")/.."; . ./env.sh
dotnet publish src/Wasm -c Release -o artifacts/wasm > artifacts/publish.log 2>&1 || { grep -E 'error' artifacts/publish.log | sort -u | sed "s#$PWD#.#g" | cut -c1-400 | head; exit 1; }
tools/assemble.sh
node ${SCRIPT:-tools/node-harness.mjs} "$@" > artifacts/boot.log 2>&1; echo "exit $?"
