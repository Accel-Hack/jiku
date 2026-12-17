#!/usr/bin/env bash
# Update only our own sticky comment, including when a fix removes the diff.
set -euo pipefail
endpoint="repos/$GITHUB_REPOSITORY/issues"
existing=$(gh api --paginate "$endpoint/$PR/comments" --jq '.[] | select(.user.login == "github-actions[bot]" and (.body | startswith("<!-- jiku-behavioral-diff -->"))) | .id' | sed -n '1p')
if [[ -z "$existing" && "$HAS_DIFF" != true ]]; then exit 0; fi
body="$REPORT.comment"
{
  echo '<!-- jiku-behavioral-diff -->'
  if [[ "$LOCALE" == ja ]]; then echo '## Jiku 仕様レビュー'; else echo '## Jiku spec review'; fi
  echo
  echo "${EXPECTED_HEAD:0:12}"
  echo
  cat "$REPORT"
} > "$body"
# A slower run for a superseded head must never replace a newer report.
current=$(gh api "repos/$GITHUB_REPOSITORY/pulls/$PR" --jq .head.sha)
if [[ "$current" != "$EXPECTED_HEAD" ]]; then exit 0; fi
if [[ -n "$existing" ]]; then
  gh api -X PATCH "$endpoint/comments/$existing" -F "body=@$body" --silent
else
  gh pr comment "$PR" --body-file "$body"
fi
