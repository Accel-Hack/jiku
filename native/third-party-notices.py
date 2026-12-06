"""Collect notices for the Rust crates and JS modules in a release build."""
import json
import subprocess
import sys
from pathlib import Path

target, build_log, output = sys.argv[1:]
crate = Path(__file__).resolve().parent
metadata = json.loads(subprocess.check_output([
    "cargo", "metadata", "--locked", "--format-version=1", "--filter-platform", target,
    "--manifest-path", str(crate / "Cargo.toml"),
]))
notices = {}


def collect(name, directory):
    for path in sorted(directory.iterdir()):
        if path.is_file() and path.name.lower().startswith(("license", "licence", "copying", "notice")):
            text = path.read_text(encoding="utf-8").strip()
            notices.setdefault(text, set()).add(name)


collect("Jiku", crate.parent)

for package in metadata["packages"]:
    if package["source"]:
        directory = Path(package["manifest_path"]).parent
        collect(f'{package["name"]} {package["version"]}', directory)
        if package["name"] == "rquickjs-sys":
            collect("QuickJS", directory / "quickjs")

build = (json.loads(line) for line in Path(build_log).read_text(encoding="utf-8").splitlines())
out = next(Path(row["out_dir"]) for row in build
           if row["reason"] == "build-script-executed" and row["package_id"] == metadata["resolve"]["root"])
inputs = json.loads((out / "lint-inputs.json").read_text(encoding="utf-8"))["inputs"]
packages = set()
for source in inputs:
    path = (crate / source).resolve()
    if "node_modules" in path.parts:
        packages.add(next(parent for parent in path.parents if (parent / "package.json").is_file()))
for directory in sorted(packages):
    package = json.loads((directory / "package.json").read_text(encoding="utf-8"))
    collect(f'{package["name"]} {package["version"]}', directory)

with Path(output).open("w", encoding="utf-8") as file:
    for text, names in notices.items():
        file.write(", ".join(sorted(names)) + "\n\n" + text + "\n\n")
