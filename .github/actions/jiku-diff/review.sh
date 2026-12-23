#!/usr/bin/env bash
set -euo pipefail
read -r -a paths <<< "${PATHS//$'\n'/ }"
if (( ${#paths[@]} == 0 )); then
  echo "Specify at least one input path" >&2
  exit 2
fi
for path in "${paths[@]}"; do
  if [[ "$path" == -* ]]; then echo "Use ./ for paths starting with a dash" >&2; exit 2; fi
done
out=$(mktemp -d "$RUNNER_TEMP/jiku-review.XXXXXX")
cli=(node "$JIKU_CLI")
"${cli[@]}" lint --locale "$LOCALE" --format json "${paths[@]}" > "$out/lint.json" || {
  cat "$out/lint.json" >&2
  exit 1
}
if [[ "$STRICT_TBD" == true ]]; then
  "${cli[@]}" tbd --strict --locale "$LOCALE" "${paths[@]}"
fi
# Validate refs even on older v2 releases that interpret missing revisions as empty trees.
base=$(git rev-parse --verify --end-of-options "$BASE_REF^{commit}")
head=$(git rev-parse --verify --end-of-options "$HEAD_REF^{commit}")
for format in json markdown; do
  "${cli[@]}" diff --git "$base..$head" --locale "$LOCALE" --format "$format" -o "$out/$format" "${paths[@]}"
done
# Only the policy already accepted on the base branch can govern this PR.
config=$(git ls-tree "$base" -- jiku.json)
if [[ -n "$config" ]]; then
  git show "$base:jiku.json" >"$out/base.json"
fi
if [[ ${VERIFY_CERTIFICATE:-false} == true ]]; then
  verify_args=(verify --format json)
  if [[ -n ${CERTIFICATE_PATH:-} ]]; then
    verify_args+=(--certificate "$CERTIFICATE_PATH")
  fi
  if "${cli[@]}" "${verify_args[@]}" "${paths[@]}" > "$out/verify.json"; then
    :
  else
    verify_rc=$?
    if [[ "$verify_rc" -ne 1 ]]; then
      exit "$verify_rc"
    fi
  fi
fi
node "$GITHUB_ACTION_PATH/summary.mjs" "$out"
if [[ ${ANNOTATE:-false} == true ]]; then
  node "$GITHUB_ACTION_PATH/annotations.mjs" "$out/json" "$base" "$head"
fi
