#!/usr/bin/env bash
# Runs the native reference site. The first boot creates the databases and installs the Clean starter kit.
cd "$(dirname "$0")"; . ./env.sh
g(){ python3 -c "import json;print(json.load(open('seed/demo-login.json'))['$1'])"; }
export Umbraco__CMS__Unattended__UnattendedUserName="$(g name)" Umbraco__CMS__Unattended__UnattendedUserEmail="$(g email)" Umbraco__CMS__Unattended__UnattendedUserPassword="$(g password)"
export ASPNETCORE_ENVIRONMENT=Development ASPNETCORE_URLS=http://localhost:5170
cd src/Site && exec dotnet bin/Release/net10.0/Site.dll
