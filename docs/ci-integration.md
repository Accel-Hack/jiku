# CI/CD integration guide (GitHub Actions)

[English](ci-integration.en.md) · [日本語](ci-integration.jp.md)

Automate canonical format checks, 0-token linting for `.jiku` and Markdown-embedded specs, TBD release gates, and PR behavioral/visual diffs using the built-in GitHub Action or the Node.js 22+ / Bun / Pure Rust CLI.

```mermaid
flowchart TD
  EV["PR / push to main"] --> FMT["jiku fmt --check<br/>Canonical format"]
  FMT --> LINT["jiku lint<br/>0-Token model & ref checks"]
  LINT --> VERIFY["jiku verify --certificate<br/>SHA-256 formal certificate"]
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
          verify-certificate: "true"
          certificate-path: "dist/verify-cert.json"
          strict-tbd: ${{ github.ref == 'refs/heads/main' }}
```

PR checks annotate up to ten findings on the proposed revision with examples and follow-up checks. See the summary for deleted blocks. Set `annotate: "false"` to disable annotations.

## 2. Project manifest (`jiku.json`)

Place an explicit, non-recursive `jiku.json` at the repository root so commands can omit input paths ([rationale section 2.7](../spec/rationale.en.md#27-recursive-directory-collection)). Run `jiku init` to scaffold a starter project.

```json
{
  "inputs": ["./specs"],
  "outDir": "./dist"
}
```

### Set up a review

Run `jiku init --review` to create the sample, `jiku.json`, `.github/workflows/jiku-review.yml`, `.mcp.json` and `AGENTS.md`. Existing files are preserved. Put `jiku` on the MCP client's PATH.

With the npm CLI, `jiku diff before.md after.md --policy` uses the local policy, prints the evidence and returns exit code 1 if a rule blocks the change.

```json
{
  "inputs": ["./specs"],
  "reviewPolicy": {
    "failOnBreaking": true,
    "failOnProtectionChange": true,
    "failOnEscalation": true,
    "failOnConditionChange": true,
    "requireComparable": true
  }
}
```

The GitHub Action reads `jiku.json` at the root of the base commit. A proposal cannot relax its own checks by editing that file. Gates explicitly enabled in the workflow still apply.

## 3. Manual workflow (Pure Rust binary or Node.js 22+)

```yaml
# Option A: Pure Rust native binary (fast, zero Node/Bun required)
- run: curl -fsSL https://raw.githubusercontent.com/Accel-Hack/jiku/v2/install.sh | sh
- run: ~/.local/bin/jiku fmt --check specs/
- run: ~/.local/bin/jiku lint --locale en docs/ specs/
- run: ~/.local/bin/jiku verify --certificate dist/cert.json docs/ specs/

# Option B: Node.js 22+ (full CLI including HTML visual diff & OpenAPI/SQL drift)
- uses: actions/setup-node@v4
  with:
    node-version: "22"
# Run npm install -D @jiku-lang/jiku locally and commit the package lockfile first.
- run: npm ci
- run: npx jiku lint --locale en docs/ specs/
- run: npx jiku verify --certificate dist/cert.json docs/ specs/
- run: npx jiku diff --git origin/main..HEAD --format html -o diff.html specs/
```

## 4. Exit codes

Every command follows [tooling section 2](../spec/tooling.en.md#2-exit-status-and-output-streams).

| Exit code | Result | Conditions | stdout |
| --- | --- | --- | --- |
| `0` | Success | Zero errors (`verify` requires every file to be `verified`; warnings only, `--help`, `--version`) | Output / summary |
| `1` | Failure | Validation error, `verify` `failed` / `incomplete`, unformatted file (`fmt --check`), unresolved TBD (`tbd --strict`), or I/O failure | Per command |
| `2` | Usage error | Missing argument, unknown option, or invalid option value | Empty |

### Review coverage in a pull request

On Node.js / Bun, `jiku lint --fail-on-warnings specs/` exits with 1 on warnings, including invariant violations and truncated searches. The default remains 0 for warnings alone. Review the input columns and domains when a decision table cannot be compared.

Only connected functions are tested. Inspect `runSpecOracleSuite`'s `unchecked` field for unbound blocks and unknown IDs. `assertSpecOraclePassed(report)` rejects a run with zero checks. Use `assertSpecOraclePassed(report, { requireAll: true })` to require every adapter.


The Action's `fail-on-warnings` covers all current warnings. `require-comparable` rejects incomparable tables and truncated state diffs. Both default to `false`. Runs without changes and fork PRs skip new comments. Check the job summary for each run.

### Preserve approved constraints

| Action input (default `false`) | Changes that block the check |
| --- | --- |
| `fail-on-breaking` | A new path violating an approved invariant, stricter API inputs or weaker response guarantees |
| `fail-on-protection-change` | A removed or changed invariant, even without a new path |
| `fail-on-escalation` | A new grant or a change from denied to conditional access |
| `fail-on-condition-change` | Edits or removal of permission conditions, including a condition left unmatched by a renamed action or matrix. A reviewer assesses the wording. |
| `require-comparable` | Search limits, unmapped axes or unsupported schema changes |
| `verify-certificate` | Runs `jiku verify` to emit SHA-256 verification certificates and blocks `failed` or `incomplete` verdicts (optionally saved via `certificate-path`) |

Across block ID changes, removed invariants and grants in new matrices are reviewed separately. A protection with no matching block is marked `baseline_unmapped`.

`review.approvals` lists changes requiring approval. `review.unchecked` lists exclusions and incomplete comparisons. `complete` applies to the modeled checks. API checks cover types, required fields, enums, bounds and array items. Full JSON Schema compatibility, Markdown prose and implementation behavior remain outside the checks.

Set `locale: "en"` for English reports and summaries. A clean run updates an existing bot comment without posting a new one. Superseded runs skip the update.
