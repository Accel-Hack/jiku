# CI/CD integration guide (GitHub Actions)

[English](ci-integration.en.md) · [日本語](ci-integration.jp.md)

Automate canonical format checks, 0-token linting, TBD release gates, PR visual/Markdown diffs, and static site builds with the unified `jiku` CLI.

```mermaid
flowchart TD
  EV["PR / push to main"] --> FMT["jiku fmt --check<br/>Canonical format"]
  FMT --> LINT["jiku lint<br/>0-Token model & ref checks"]
  LINT --> DIFF["jiku diff (PR)<br/>Visual HTML & Markdown diff"]
  LINT --> TBD["jiku tbd --strict (main)<br/>Zero unresolved ? gate"]
  DIFF --> BUILD["jiku build<br/>Static interactive site"]
  TBD --> BUILD
```

## 1. Project manifest (`jiku.json`)

Place an explicit, non-recursive `jiku.json` at the repository root so commands can omit input paths ([rationale section 2.7](../spec/rationale.en.md#27-recursive-directory-collection)). Run `jiku init` to scaffold a starter project.

```json
{
  "inputs": ["./specs"],
  "outDir": "./dist"
}
```

## 2. Example GitHub Actions workflow

```yaml
name: Spec Check
on:
  pull_request:
  push:
    branches: [main]

jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: oven-sh/setup-bun@v2
      - run: bun install --frozen-lockfile
      - name: Format check
        run: bun x jiku fmt --check
      - name: Lint & cross-page checks
        run: bun x jiku lint
      - name: Release gate (no unresolved ? or open questions on main)
        if: github.ref == 'refs/heads/main'
        run: bun x jiku tbd --strict
      - name: Behavioral diff summary & visual HTML report
        if: github.event_name == 'pull_request'
        run: |
          bun x jiku diff --git "${{ github.event.pull_request.base.sha }}..${{ github.sha }}" --format markdown >> "$GITHUB_STEP_SUMMARY"
          bun x jiku diff --git "${{ github.event.pull_request.base.sha }}..${{ github.sha }}" --format html -o diff.html
      - name: Build static docs site
        run: bun x jiku build --title "Specifications" --out ./dist
```

## 3. Exit codes

Every command follows [tooling section 2](../spec/tooling.en.md#2-exit-status-and-output-streams).

| Exit code | Result | Conditions | stdout |
| --- | --- | --- | --- |
| `0` | Success | Zero errors (including warnings only, `--help`, `--version`) | Output / summary |
| `1` | Failure | Validation error, unformatted file (`fmt --check`), unresolved TBD (`tbd --strict`), or I/O failure | Per command |
| `2` | Usage error | Missing argument, unknown option, or invalid option value | Empty |
