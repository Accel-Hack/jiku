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

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
integrity="sha512-$(openssl dgst -sha512 -binary "$tarball" | openssl base64 -A)"
verify() {
  local published
  if ! published=$(npm view "$package" dist.integrity --prefer-online 2>"$work/view.err"); then
    # Only a missing version permits a publish or another visibility check.
    if grep -q 'code E404' "$work/view.err"; then return 1; fi
    cat "$work/view.err" >&2
    exit 1
  fi
  if [[ "$published" != "$integrity" ]]; then
    echo "npm integrity mismatch for $package" >&2
    exit 1
  fi
}
# A retry may find the original upload already visible. Never replace it.
if verify; then
  result="Verified an existing release of $package"
else
  npm publish "$tarball" --access public --ignore-scripts --provenance
  result="Published $package with provenance"
  # npm can accept the upload several minutes before the version is readable.
  remaining=30
  until verify; do
    if (( remaining == 0 )); then
      echo "npm accepted $package but it is still unavailable. Retry verification once it is visible." >&2
      exit 1
    fi
    echo "Waiting for $package to become available on npm ($remaining checks left)."
    sleep 30
    remaining=$((remaining - 1))
  done
fi
npm install --prefix "$work" --no-audit --no-fund --ignore-scripts "$package"
test "$("$work/node_modules/.bin/jiku" --version)" = "jiku $version"
echo "$result. Verified integrity and CLI installation from npmjs.org."
if [[ -n ${GITHUB_STEP_SUMMARY:-} ]]; then
  echo "$result. Verified integrity and CLI installation from npmjs.org." >> "$GITHUB_STEP_SUMMARY"
fi
