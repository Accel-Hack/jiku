#!/usr/bin/env bash
# Exercise registry responses against the packed artifact without contacting npm.
set -euo pipefail
assets=$1
version=$2
state=$(mktemp -d)
trap 'rm -rf "$state"' EXIT
export state version npm_config_offline=true GITHUB_STEP_SUMMARY="$state/summary"
openssl dgst -sha512 -binary "$assets/jiku-lang-jiku-$version.tgz" | openssl base64 -A > "$state/hash"

cat > "$state/npm" <<'SH'
#!/usr/bin/env bash
set -eu
echo "$1" >> "$state/calls"
case "$1" in
  view)
    test "$2" = "@jiku-lang/jiku@$version"
    case "$scenario" in
      denied) echo "npm error code E403" >&2; exit 1 ;;
      mismatch) echo "sha512-wrong"; exit 0 ;;
      delayed)
        if (( $(cat "$state/elapsed") >= 240 )); then
          echo "sha512-$(cat "$state/hash")"
          exit 0
        fi ;;
    esac
    echo "npm error code E404" >&2
    exit 1 ;;
  publish) [[ "$*" == *"--provenance"* ]] ;;
  install)
    test "$2" = --prefix
    mkdir -p "$3/node_modules/.bin"
    printf '#!/bin/sh\necho "jiku %s"\n' "$version" > "$3/node_modules/.bin/jiku"
    chmod +x "$3/node_modules/.bin/jiku" ;;
  *) exit 2 ;;
esac
SH
cat > "$state/sleep" <<'SH'
#!/bin/sh
set -eu
elapsed=$(cat "$state/elapsed")
echo "$((elapsed + $1))" > "$state/elapsed"
SH
chmod +x "$state/npm" "$state/sleep"
export PATH="$state:$PATH"

run_publish() {
  scenario=$1 bash scripts/publish-npm.sh "$assets" "v$version" --publish > "$state/log" 2>&1
}

# Four minutes to propagate. Repeating the job must only verify and install.
echo 0 > "$state/elapsed"
run_publish delayed
run_publish delayed
test "$(grep -c '^publish$' "$state/calls")" = 1
test "$(grep -c '^install$' "$state/calls")" = 2
grep -q 'Verified an existing release' "$state/summary"

for scenario in mismatch denied timeout; do
  : > "$state/calls"
  echo 0 > "$state/elapsed"
  if run_publish "$scenario"; then echo "Unexpected success for $scenario"; exit 1; fi
  if grep -q '^install$' "$state/calls"; then exit 1; fi
  case "$scenario" in
    mismatch) grep -q 'integrity mismatch' "$state/log" ;;
    denied) grep -q 'E403' "$state/log" ;;
    timeout)
      grep -q 'still unavailable' "$state/log"
      test "$(cat "$state/elapsed")" = 900
      test "$(grep -c '^publish$' "$state/calls")" = 1
      continue ;;
  esac
  test "$(cat "$state/calls")" = view
done
echo "Verified npm propagation, retries, mismatch, registry errors and timeout."
