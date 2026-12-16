#!/usr/bin/env bash
set -euo pipefail

dir=$(mktemp -d "$RUNNER_TEMP/jiku-cli.XXXXXX")
if [[ "$VERSION" == latest ]]; then
  release=latest/download
elif [[ "$VERSION" =~ ^v[0-9]+[.][0-9]+[.][0-9]+([-+][a-zA-Z0-9.-]+)?$ ]]; then
  release="download/$VERSION"
else
  echo "Expected latest or a release tag such as v2.3.0" >&2
  exit 2
fi
url="https://github.com/Accel-Hack/jiku/releases/$release"
curl -fsSL "$url/jiku-lang-jiku.tgz" -o "$dir/jiku-lang-jiku.tgz"
curl -fsSL "$url/SHA256SUMS.txt" -o "$dir/SHA256SUMS.txt"
(
  cd "$dir"
  check=(sha256sum)
  if ! command -v sha256sum >/dev/null; then check=(shasum -a 256); fi
  awk '$2 == "jiku-lang-jiku.tgz" { print $1 "  jiku-lang-jiku.tgz" }' SHA256SUMS.txt | "${check[@]}" -c -
)
npm install --prefix "$dir" --ignore-scripts --no-save --no-audit --no-fund "$dir/jiku-lang-jiku.tgz"
echo "path=$dir/node_modules/@jiku-lang/jiku/dist/cli.js" >> "$GITHUB_OUTPUT"
