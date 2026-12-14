# CI/CD integration guide (GitHub Actions)

[English](ci-integration.en.md) · [日本語](ci-integration.jp.md)

Use the unified `jiku` CLI to automate formatting checks, cross-page design linting, TBD release gates, PR semantic/behavioral diff summaries, and static documentation site builds.

## 1. Project manifest (`jiku.json`)

Place an explicit, non-recursive `jiku.json` at the repository root so commands can omit input paths ([rationale section 2.7](../spec/rationale.en.md#27-implicit-recursive-directory-walking)).

```json
{
  "inputs": ["./specs"],
  "outDir": "./dist"
}
```

Run `jiku init` to scaffold `jiku.json` and a starter page in a new project.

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
      - name: Semantic & behavioral diff summary
        if: github.event_name == 'pull_request'
        run: bun x jiku diff --git "${{ github.event.pull_request.base.sha }}..${{ github.sha }}" --format markdown >> "$GITHUB_STEP_SUMMARY"
      - name: Build static docs site
        run: bun x jiku build --title "Specifications" --out ./dist
```

## 3. Exit codes

Every command follows [tooling section 2](../spec/tooling.en.md#2-exit-status-and-output-streams):

- `0`: success (including warnings only, `--help`, and `--version`)
- `1`: failure (validation errors, unformatted files with `fmt --check`, unresolved TBDs with `tbd --strict`, or I/O errors)
- `2`: command-line usage error (writes nothing to standard output)
