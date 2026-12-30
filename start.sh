#!/usr/bin/env bash
# Serves the finished build at http://localhost:5180. The server only sends static files.
cd "$(dirname "$0")" && exec node tools/serve.mjs "${1:-5180}"
