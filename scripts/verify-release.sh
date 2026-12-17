#!/usr/bin/env bash
# Check the actual public release from a Linux x64 runner, including installation.
set -euo pipefail
tag=$1
[[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[a-zA-Z0-9.-]+)?$ ]]
version=${tag#v}
mkdir -p "$2"
assets=$(cd "$2" && pwd)
gh release download "$tag" --repo Accel-Hack/jiku --dir "$assets"
(
  cd "$assets"
  sha256sum --check --strict SHA256SUMS.txt
  for name in jiku-{aarch64,x86_64}-{apple-darwin,unknown-linux-gnu}.tar.gz \
      jiku-x86_64-pc-windows-msvc.zip jiku_wasm.wasm \
      jiku-lang-jiku{,-"$version"}.tgz jiku-vscode{,-"$version"}.vsix; do
    test -s "$name"
    sha256sum "$name" | grep -Fx -f - SHA256SUMS.txt
  done
  cmp "jiku-vscode-$version.vsix" jiku-vscode.vsix
  unzip -tq jiku-vscode.vsix
  manifest=$(unzip -p jiku-vscode.vsix extension/package.json | node -p 'JSON.parse(require("fs").readFileSync(0)).version')
  test "$manifest" = "$version"
)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
JIKU_VERSION="$tag" JIKU_INSTALL_DIR="$work/bin" sh install.sh
test "$("$work/bin/jiku" --version)" = "jiku $version"
"$work/bin/jiku" lint examples/order-spec.md
npm install --prefix "$work" --ignore-scripts --no-audit --no-fund "$assets/jiku-lang-jiku.tgz"
test "$("$work/node_modules/.bin/jiku" --version)" = "jiku $version"
"$work/node_modules/.bin/jiku" lint examples/order-spec.md
# Retrying npm for an older release must not apply newer behavioral requirements.
if [[ "$version" == "$(node -p 'require("./package.json").version')" ]]; then
  node test/revision-artifacts.mjs "$work/bin/jiku" "$work/node_modules/@jiku-lang/jiku/dist/cli.js"
fi
