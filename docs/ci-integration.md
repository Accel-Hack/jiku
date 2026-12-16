# CI/CD integration guide (GitHub Actions)

[English](ci-integration.en.md) · [日本語](ci-integration.jp.md)

Automate canonical format checks, 0-token linting for `.jiku` and Markdown-embedded specs, TBD release gates, and PR behavioral/visual diffs using the built-in GitHub Action or the Node.js 22+ / Bun / Pure Rust CLI.

```mermaid
flowchart TD
  EV["PR / push to main"] --> FMT["jiku fmt --check<br/>Canonical format"]
  FMT --> LINT["jiku lint<br/>0-Token model & ref checks"]
  LINT --> DIFF["jiku diff (PR)<br/>Behavioral Markdown & SVG HTML"]
  LINT --> TBD["jiku tbd --strict (main)<br/>Zero unresolved ? gate"]
  DIFF --> PR["PR Comment<br/>.github/actions/jiku-diff"]
```

## 1. Quick setup with the composite GitHub Action

Use `.github/actions/jiku-diff` to lint both `.jiku` and Markdown-embedded specs and automatically post or update a behavioral diff comment on pull requests:

```yaml
name: Spec Check
on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read
  pull-requests: write

jobs:
  jiku:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: Accel-Hack/jiku/.github/actions/jiku-diff@v2
        with:
          paths: "docs/ specs/"
          locale: "en"
          fail-on-warnings: "true"
          require-comparable: "true"
          strict-tbd: ${{ github.ref == 'refs/heads/main' }}
```

## 2. Project manifest (`jiku.json`)

Place an explicit, non-recursive `jiku.json` at the repository root so commands can omit input paths ([rationale section 2.7](../spec/rationale.en.md#27-recursive-directory-collection)). Run `jiku init` to scaffold a starter project.

```json
{
  "inputs": ["./specs"],
  "outDir": "./dist"
}
```

## 3. Manual workflow (Pure Rust binary or Node.js 22+)

```yaml
# Option A: Pure Rust native binary (fast, zero Node/Bun required)
- run: curl -fsSL https://raw.githubusercontent.com/Accel-Hack/jiku/v2/install.sh | sh
- run: ~/.local/bin/jiku fmt --check specs/
- run: ~/.local/bin/jiku lint --locale en docs/ specs/

# Option B: Node.js 22+ (full CLI including HTML visual diff & OpenAPI/SQL drift)
- uses: actions/setup-node@v4
  with:
    node-version: "22"
- run: |
    curl -fsSL https://github.com/Accel-Hack/jiku/releases/latest/download/jiku-lang-jiku.tgz -o /tmp/jiku.tgz
    npm install --prefix /tmp/jiku-cli --no-save /tmp/jiku.tgz
- run: node /tmp/jiku-cli/node_modules/@jiku-lang/jiku/dist/cli.js lint --locale en docs/ specs/
- run: node /tmp/jiku-cli/node_modules/@jiku-lang/jiku/dist/cli.js diff --git origin/main..HEAD --format html -o diff.html specs/
```

## 4. Exit codes

Every command follows [tooling section 2](../spec/tooling.en.md#2-exit-status-and-output-streams).

| Exit code | Result | Conditions | stdout |
| --- | --- | --- | --- |
| `0` | Success | Zero errors (including warnings only, `--help`, `--version`) | Output / summary |
| `1` | Failure | Validation error, unformatted file (`fmt --check`), unresolved TBD (`tbd --strict`), or I/O failure | Per command |
| `2` | Usage error | Missing argument, unknown option, or invalid option value | Empty |

### Review coverage in a pull request

On Node.js / Bun, `jiku lint --fail-on-warnings specs/` exits with 1 on warnings, including invariant violations and truncated searches. The default remains 0 for warnings alone. Review the input columns and domains when a decision table cannot be compared.

Only connected functions are tested. Inspect `runSpecOracleSuite`'s `unchecked` field for unbound blocks and unknown IDs. `assertSpecOraclePassed(report)` rejects a run with zero checks. Use `assertSpecOraclePassed(report, { requireAll: true })` to require every adapter.


The Action's `fail-on-warnings` covers all current warnings. `require-comparable` rejects incomparable tables and truncated state diffs. Both default to `false`. Runs without changes and fork PRs skip new comments. Check the job summary for each run.
