# Reference implementation architecture

[English](ARCHITECTURE.en.md) · [日本語](ARCHITECTURE.jp.md)

The reference implementation (`src/`) is split into the layers below. Each layer imports only the layers listed under "May depend on". `test/code-health.test.ts` checks this rule and the absence of import cycles.

| Layer | Location | Role | May depend on |
| --- | --- | --- | --- |
| core | `src/core/` | Layer 1: lexing, parsing, canonical form, semantic diff, comments | none |
| leaf | `src/text.ts`, `src/diagram-style.ts` | Small helpers used by any layer | none |
| domain | `src/specs/` (except adapters) | The page model (`SpecDocument`), schema, lint, references, merge, patch | leaf |
| adapter | `src/specs/jiku/`, `src/specs/importers/`, `src/specs/importers.ts`, `src/specs/markdown.ts` | Conversion between the model and external formats (`.jiku`, Markdown, OpenAPI, SQL DDL) | domain, core, leaf |
| tools | `src/tools/` | Formatting, checking, conversion, and other tools ([spec/tooling.en.md](spec/tooling.en.md)) | adapter, domain, core, leaf |
| ui | `src/ui/` | Generic UI components | none |
| renderer | `src/renderer/` | HTML display | domain, adapter, ui, leaf |
| app | `src/render.tsx` | Display CLI | all |

## One definition per fact

The same knowledge is not written in several places; it is derived from one definition. The main ones:

- The list and handling of page metadata: `pageMetadataFields` (`src/specs/document.ts`)
- The document version: `specDocumentVersion` (same file)
- The static JSON Schema: generated from the valibot schema (`spec/document.schema.json` is generated)
- Agreement with the specification: `test/spec-docs.test.ts` cross-checks diagnostic codes, metadata order, and the conformance suite version

## No unused code

`noUnusedLocals` and `noUnusedParameters` in `tsconfig.json`, together with the checks in `test/code-health.test.ts` (internal modules export only names used elsewhere), keep unused code out. Functions of the public entry points (`exports` in `package.json`) stay because downstream packages use them, but tests such as `test/public-api.test.tsx` must exercise each of them (also checked by `test/code-health.test.ts`).

## Test strength

`bun run test:mutation` (`scripts/mutation.ts`) breaks one important rule of the specification at a time (reference existence, merge divergence, unresolved values, comments in canonical form, display safety, and so on) in a scratch copy and runs the tests there, failing if any change goes unnoticed. CI runs it too. If refactoring moves a mutated snippet, `test/mutation.test.ts` reports it in the ordinary test run.

`bun run test:e2e` (`scripts/browser-e2e.ts`) renders every example to HTML and opens it in headless Chrome at a desktop width (1280px) and a phone width (390px), checking for script errors, CSP violations, horizontal overflow, blocks that are not rendered, and images that fail to load. Screenshots go to `.work/e2e/`. Set `CHROME_PATH` to choose the browser. CI runs it too.

`test/editors.test.ts` checks the editor integrations in `editors/` against the real language server, including a headless Neovim that CI installs. `bun scripts/vscode-e2e.ts` runs the VS Code extension in a real VS Code. It is not part of CI because of the download size ([editors/README.en.md](editors/README.en.md)).
