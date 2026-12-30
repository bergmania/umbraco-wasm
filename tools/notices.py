"""Writes the license notices for every package in the build. Usage: notices.py <project.assets.json> <output>"""
import json, os, re, sys

assets, output = json.load(open(sys.argv[1])), sys.argv[2]
root = next(iter(assets["packageFolders"]))
field = lambda text, name: (re.search(rf"<{name}\b[^>]*>([^<]+)</{name}>", text) or [None, ""])[1].strip()
texts, lines = {}, []
for name, library in sorted(assets["libraries"].items(), key=lambda item: item[0].lower()):
    if library["type"] != "package":
        continue
    folder = os.path.join(root, library["path"])
    nuspec = open(os.path.join(folder, next(f for f in os.listdir(folder) if f.endswith(".nuspec"))), encoding="utf-8-sig").read()
    files = [f for f in library["files"] if re.search(r"(^|/)(licen[sc]e|copying|notice|third-?party-?notices)[^/]*$", f, re.I)]
    license = field(nuspec, "license") or field(nuspec, "licenseUrl") or "see the package page"
    lines.append(f"{name.replace('/', ' ')} | {license} | {field(nuspec, 'copyright') or field(nuspec, 'authors')} | https://www.nuget.org/packages/{name}")
    for file in files:
        texts.setdefault(open(os.path.join(folder, file), encoding="utf-8-sig", errors="replace").read().strip(), []).append(name)

with open(output, "w", encoding="utf-8") as out:
    out.write("This site contains the packages below. Some assemblies are modified to run in a browser.\n")
    out.write("Fonts and scripts of the starter kit: /assets/vendor/README.md in the source.\n")
    out.write("Font Awesome Free 6.5.1 (CC BY 4.0, MIT), Bootstrap 5.3.2 (MIT), Lora and Open Sans (SIL OFL 1.1).\n\n")
    out.write("\n".join(lines))
    for text, packages in texts.items():
        out.write(f"\n\n{'=' * 80}\n{', '.join(packages)}\n{'=' * 80}\n{text}")
print(f"{len(lines)} packages, {len(texts)} license texts")
