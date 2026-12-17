#!/usr/bin/env bash
# Test release downloads using local archives, without publishing or moving tags.
set -euo pipefail
version=$(node -p 'require("./package.json").version')
assets=.work/release
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export RUNNER_TEMP="$work" GITHUB_OUTPUT="$work/out" JIKU_INSTALL_DIR="$work/bin"
export PATH="$work:$PATH" VERSION="v$version" JIKU_VERSION="v$version"

# The CI smoke test runs on Linux x64. Release builds also test the platform matrix.
archive=jiku-x86_64-unknown-linux-gnu.tar.gz
tar -czf "$work/$archive" -C native/target/debug jiku
cp "$assets/jiku-lang-jiku.tgz" "$work/"
(cd "$work" && sha256sum "$archive" jiku-lang-jiku.tgz > SHA256SUMS.txt)
cat > "$work/curl" <<'SH'
#!/bin/sh
set -eu
test "$1" = -fsSL
test "$3" = -o
case "$2" in
  "https://github.com/Accel-Hack/jiku/releases/download/$VERSION/"*) ;;
  "https://github.com/Accel-Hack/jiku/releases/latest/download/"*) ;;
  *) exit 2 ;;
esac
cp "$RUNNER_TEMP/${2##*/}" "$4"
SH
chmod +x "$work/curl"

sh install.sh
test "$("$work/bin/jiku" --version)" = "jiku $version"
"$work/bin/jiku" lint examples/order-spec.md
action=.github/actions/jiku-diff/install-release.sh
VERSION=latest bash "$action"
cli=$(sed -n 's/^path=//p' "$GITHUB_OUTPUT")
test "$(node "$cli" --version)" = "jiku $version"
node test/mcp-stdio.mjs "$cli"
node test/revision-artifacts.mjs "$work/bin/jiku" "$cli"
node test/installed-adapters.mjs "$cli"
cmp "$assets/jiku-lang-jiku-$version.tgz" "$assets/jiku-lang-jiku.tgz"
bash test/publish-npm.sh "$assets" "$version"
cmp "$assets/jiku_wasm.wasm" wasm/jiku_wasm.wasm
cmp "$assets/jiku-vscode-$version.vsix" "$assets/jiku-vscode.vsix"
unzip -tq "$assets/jiku-vscode.vsix"
unzip -p "$assets/jiku-vscode.vsix" extension/package.json > "$work/vsix.json"
test "$(node -p 'require(process.argv[1]).version' "$work/vsix.json")" = "$version"

# A tampered release or missing checksum must never replace the installed CLI.
printf 'tamper' >> "$work/$archive"
printf 'tamper' >> "$work/jiku-lang-jiku.tgz"
for failure in mismatch absent; do
  if [[ "$failure" == absent ]]; then : > "$work/SHA256SUMS.txt"; fi
  if sh install.sh >"$work/log" 2>&1; then echo "installer accepted $failure"; exit 1; fi
  grep -Eq 'SHA256 mismatch|Missing checksum' "$work/log"
  if bash "$action" >"$work/log" 2>&1; then echo "Action accepted $failure"; exit 1; fi
  grep -Eq 'FAILED|no properly formatted' "$work/log"
  cmp native/target/debug/jiku "$work/bin/jiku"
done
echo "Verified native install, Action, npm, VSIX and WASM for $VERSION"
