#!/usr/bin/env bash
# Use the identical versioned tarball path for Check, Release and retries.
set -euo pipefail
assets=$(cd "$1" && pwd)
version=${2#v}
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[a-zA-Z0-9.-]+)?$ ]]
tarball="$assets/jiku-lang-jiku-$version.tgz"
cmp "$tarball" "$assets/jiku-lang-jiku.tgz"
package="@jiku-lang/jiku@$version"
actual=$(tar -xOf "$tarball" package/package.json | node -p 'const p = JSON.parse(require("fs").readFileSync(0)); p.name + "@" + p.version')
test "$actual" = "$package"

if [[ ${3:-} != --publish ]]; then
  npm publish "$tarball" --access public --ignore-scripts --dry-run
  exit 0
fi

integrity="sha512-$(openssl dgst -sha512 -binary "$tarball" | openssl base64 -A)"
verify() {
  local published
  published=$(npm view "$package" dist.integrity --prefer-online) || return 1
  [[ "$published" == "$integrity" ]]
}
# A retry may find the original upload already visible. Never replace it.
if verify 2>/dev/null; then
  result="Verified an existing release of $package"
else
  npm publish "$tarball" --access public --ignore-scripts --provenance
  result="Published $package with provenance"
  for delay in 0 5 15 30; do
    sleep "$delay"
    if verify; then break; fi
  done
  verify || { echo "npm integrity mismatch for $package" >&2; exit 1; }
fi
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
npm install --prefix "$work" --no-audit --no-fund --ignore-scripts "$package"
test "$("$work/node_modules/.bin/jiku" --version)" = "jiku $version"
echo "$result. Verified integrity and CLI installation from npmjs.org."
if [[ -n ${GITHUB_STEP_SUMMARY:-} ]]; then
  echo "$result. Verified integrity and CLI installation from npmjs.org." >> "$GITHUB_STEP_SUMMARY"
fi
