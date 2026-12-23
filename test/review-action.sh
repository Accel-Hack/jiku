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
for enforce in true false; do
  : > output
  : > summary
  FAIL_BREAKING="$enforce" FAIL_WARNINGS=false REQUIRE_COMPARABLE=false bash "$GITHUB_ACTION_PATH/review.sh"
  grep -qx "blocked=$enforce" output
  grep -q 'Impact · breaking' summary
  grep -q 'order.md:26' summary
done
if BASE_REF=missing bash "$GITHUB_ACTION_PATH/review.sh" 2>/dev/null; then
  echo 'Missing baseline should fail' >&2
  exit 1
fi

# A change of input shape alone must be able to block review.
# Remove the unrelated protected machine from both revisions.
sed -i '/## Order Lifecycle/,$d' order.md
git commit -qam 'Isolate the shipping table'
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

# Git quotes UTF-8 by default. The directory path must yield the same report
# as naming a file explicitly, without recursing into a nested directory.
mkdir -p specs/nested
cp "$GITHUB_ACTION_PATH/../../../examples/review/approved/shipping.md" "specs/送料.md"
cp "specs/送料.md" "specs/nested/skip.md"
git config core.quotePath true
git add specs
git commit -qm 'Japanese file'
sed -i 's/50/60/g' 'specs/送料.md'
git commit -qam 'Change shipping threshold'
for path in specs 'specs/送料.md'; do
  : > output
  : > summary
  PATHS="$path" bash "$GITHUB_ACTION_PATH/review.sh"
  grep -qx 'has_diff=true' output
  grep -q '55' summary
done

# Annotations point to the changed rule, not Markdown prose or a stale line.
: > output
PATHS=specs ANNOTATE=true LOCALE=ja bash "$GITHUB_ACTION_PATH/review.sh" >annotations
grep -q '^::warning file=specs/送料.md,line=9,title=Jiku.*結果が変わりました.*total=50' annotations
test "$(grep -c '^::warning' annotations)" = 1
# Workflow commands must never be emitted from embedded content.
echo '{"review":{"findings":[{"side":"after","file":"specs/送料.md","line":6,"reason":"outcome_changed","impact":"impact","example":"%0A\n::error::injected","test":"test"}]}}' >untrusted.json
node "$GITHUB_ACTION_PATH/annotations.mjs" untrusted.json HEAD~1 HEAD >escaped
grep -q '%250A%0A::error::injected' escaped
test "$(wc -l <escaped)" = 1

# An AI can change both the workflow and the protection in one patch.
cp "$GITHUB_ACTION_PATH/../../../examples/order-spec.md" order.md
git commit -qam approved
sed -i -e 's/ { requires.axes.payment = \[captured\] }//' \
  -e 's/requires.axes.order = \[confirmed\]/requires.axes.order = [confirmed, shipped]/' \
  -e '/^\[invariant #/,+2d' order.md
git commit -qam proposal
: > output
: > summary
FAIL_BREAKING=true bash "$GITHUB_ACTION_PATH/review.sh"
grep -qx 'blocked=true' output
grep -q 'baseline_invariant_violated.*confirm → ship' summary
for gate in true false; do
  : > output
  FAIL_BREAKING=false FAIL_PROTECTION="$gate" bash "$GITHUB_ACTION_PATH/review.sh"
  grep -qx "blocked=$gate" output
done

cat > access.jiku <<'SPEC'
[spec STORE] "Store"
version = 1

[[permission_matrix #orders]] "Orders"
[role #buyer] "Buyer"
[action] "Delete"
permissions.buyer = deny
SPEC
git add access.jiku
git commit -qm denied
sed -i 's/= deny/= allow/' access.jiku
git commit -qam elevated
for gate in true false; do
  : > output
  PATHS=access.jiku FAIL_ESCALATION="$gate" bash "$GITHUB_ACTION_PATH/review.sh"
  grep -qx "blocked=$gate" output
done

# Replacing a block ID cannot suppress an approval. Avoid warnings and
# breaking-change gates so each policy is tested independently.
sed -i 's/#orders/#replacement/' access.jiku
git commit -qam replacement
: > output
PATHS=access.jiku FAIL_ESCALATION=true FAIL_BREAKING=false bash "$GITHUB_ACTION_PATH/review.sh"
grep -qx 'blocked=true' output
sed -i 's/= allow/= conditional/' access.jiku
echo 'condition = "Different owner and pending"' >>access.jiku
git commit -qam restricted
sed -i 's/Different owner and pending/Pending/' access.jiku
git commit -qam edited
for gate in true false; do
  : > output
  PATHS=access.jiku FAIL_CONDITION="$gate" bash "$GITHUB_ACTION_PATH/review.sh"
  grep -qx "blocked=$gate" output
done
grep -q 'permission_condition_changed' summary
cp "$GITHUB_ACTION_PATH/../../../examples/review/approved/payment.md" guard.md
git add guard.md
git commit -qm guarded
sed 's/#lifecycle/#changed/' "$GITHUB_ACTION_PATH/../../../examples/review/proposed/payment.md" >guard.md
git commit -qam unguarded
: > output
PATHS=guard.md FAIL_PROTECTION=true REQUIRE_COMPARABLE=false FAIL_BREAKING=false bash "$GITHUB_ACTION_PATH/review.sh"
grep -qx 'blocked=true' output

# Conditions also remain protected if the matrix ID changes in the same edit.
sed -i 's/#replacement/#another/' access.jiku
git commit -qam rename
: > output
BASE_REF=HEAD~2 PATHS=access.jiku FAIL_CONDITION=true FAIL_ESCALATION=false FAIL_BREAKING=false bash "$GITHUB_ACTION_PATH/review.sh"
grep -qx 'blocked=true' output

# The proposal cannot turn off a gate that was enabled at the base.
echo '{"inputs":["guard.md"],"reviewPolicy":{"failOnProtectionChange":true}}' >jiku.json
cp "$GITHUB_ACTION_PATH/../../../examples/review/approved/payment.md" guard.md
git add jiku.json guard.md
git commit -qm 'Approved policy'
echo '{"inputs":["guard.md"],"reviewPolicy":{"failOnProtectionChange":false}}' >jiku.json
cp "$GITHUB_ACTION_PATH/../../../examples/review/proposed/payment.md" guard.md
git commit -qam 'Proposed policy and removal'
: > output
PATHS=guard.md FAIL_PROTECTION=false REQUIRE_COMPARABLE=false bash "$GITHUB_ACTION_PATH/review.sh"
grep -qx 'blocked=true' output
grep -q 'Blocked by.*failOnProtectionChange' summary

# A fixed PR updates the existing bot comment. Never post a clean comment from scratch.
export REPORT="$work/report" GITHUB_REPOSITORY=org/project PR=42 EXPECTED_HEAD=abcd LOCALE=ja
echo '変更はありません' > "$REPORT"
cat > "$work/gh" <<'SH'
#!/bin/bash
case "$*" in
  'api --paginate '*) echo "$EXISTING" ;;
  'api repos/org/project/pulls/42 --jq .head.sha') echo "$CURRENT" ;;
  'api -X PATCH '*|'pr comment '*) echo "$*" >> "$RUNNER_TEMP/writes" ;;
  *) exit 2 ;;
esac
SH
chmod +x "$work/gh"
export PATH="$work:$PATH" EXISTING="" CURRENT=abcd HAS_DIFF=false
bash "$GITHUB_ACTION_PATH/comment.sh"
EXISTING=8 CURRENT=stale bash "$GITHUB_ACTION_PATH/comment.sh"
test ! -f writes
EXISTING=8 bash "$GITHUB_ACTION_PATH/comment.sh"
grep -q 'PATCH repos/org/project/issues/comments/8' writes
grep -q '変更はありません' "$REPORT.comment"
HAS_DIFF=true bash "$GITHUB_ACTION_PATH/comment.sh"
grep -q 'pr comment 42' writes
test "$(wc -l < writes)" = 2

# Verification certificates: verified spec passes and writes cert JSON; violated spec blocks.
cp "$GITHUB_ACTION_PATH/../../../examples/order-spec.md" verified-order.md
git add verified-order.md
git commit -qm 'Add verified order spec'
: > output
: > summary
PATHS=verified-order.md LOCALE=en BASE_REF=HEAD HEAD_REF=HEAD FAIL_WARNINGS=false FAIL_BREAKING=false FAIL_PROTECTION=false REQUIRE_COMPARABLE=false VERIFY_CERTIFICATE=true CERTIFICATE_PATH="$work/cert.json" bash "$GITHUB_ACTION_PATH/review.sh"
grep -qx 'certificate_verdict=verified' output
grep -qx 'blocked=false' output
grep -q 'Certificate · verified' summary
test -s "$work/cert.json"
grep -q '"certificate_sha256"' "$work/cert.json"

sed -i 's/ { requires.axes.payment = \[captured\] }//' verified-order.md
git commit -qam 'Break verified order spec'
: > output
: > summary
PATHS=verified-order.md LOCALE=en BASE_REF=HEAD~1 HEAD_REF=HEAD FAIL_WARNINGS=false FAIL_BREAKING=false FAIL_PROTECTION=false REQUIRE_COMPARABLE=false VERIFY_CERTIFICATE=true CERTIFICATE_PATH="$work/cert-fail.json" bash "$GITHUB_ACTION_PATH/review.sh"
grep -qx 'certificate_verdict=failed' output
grep -qx 'blocked=true' output
grep -q 'Blocked by.*verifyCertificate' summary
test -s "$work/cert-fail.json"
