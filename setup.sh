#!/usr/bin/env bash
# Installs the .NET SDK and the WebAssembly tools in .tools/dotnet. Your own .NET installation is not changed.
set -e
cd "$(dirname "$0")"; mkdir -p .tools
curl -fsSL https://dot.net/v1/dotnet-install.sh -o .tools/dotnet-install.sh
bash .tools/dotnet-install.sh --version 10.0.405 --install-dir .tools/dotnet --no-path
. ./env.sh
dotnet workload install wasm-tools
