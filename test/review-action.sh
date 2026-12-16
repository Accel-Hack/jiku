#!/usr/bin/env bash
# Exercise the Action with the packaged CLI, without GitHub credentials.
set -euo pipefail
export JIKU_CLI="$PWD/dist/cli.js" GITHUB_ACTION_PATH="$PWD/.github/actions/jiku-diff"
export PATHS=order.md LOCALE=en STRICT_TBD=true FAIL_WARNINGS=true REQUIRE_COMPARABLE=true
export BASE_REF=HEAD HEAD_REF=HEAD
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export RUNNER_TEMP="$work" GITHUB_OUTPUT="$work/output" GITHUB_STEP_SUMMARY="$work/summary"
cp examples/order-spec.md "$work/order.md"
cd "$work"
git init -q
git config user.name review
git config user.email test@example.org
git add order.md
git commit -qm base
bash "$GITHUB_ACTION_PATH/review.sh"
grep -qx 'has_diff=false' output
grep -qx 'blocked=false' output
sed -i 's/ { requires.axes.payment = \[captured\] }//' order.md
git commit -qam changed
export BASE_REF=HEAD~1
: > output
bash "$GITHUB_ACTION_PATH/review.sh"
grep -qx 'has_diff=true' output
grep -qx 'blocked=true' output
grep -q 'STATE_INVARIANT_VIOLATION' summary
if BASE_REF=missing bash "$GITHUB_ACTION_PATH/review.sh" 2>/dev/null; then
  echo 'Missing baseline should fail' >&2
  exit 1
fi

# A change of input shape alone must be able to block review.
sed -i -e 's/| "tier" | "total" =>/| "tier" | "total" | "location" =>/' -e 's/| --- | --- =>/| --- | --- | --- =>/' -e '/| "pro" |/s/ =>/ | "*" =>/' -e '/| "free" |/s/ =>/ | "*" =>/' -e '/## Order Lifecycle/,$d' order.md
git commit -qam modified
export BASE_REF=HEAD~1 FAIL_WARNINGS=false
for required in true false; do
  : > output
  : > summary
  REQUIRE_COMPARABLE="$required" bash "$GITHUB_ACTION_PATH/review.sh"
  grep -qx "blocked=$required" output
  grep -q 'Incomplete comparisons: 1' summary
done
