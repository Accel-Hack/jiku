# Jiku v1.0 tooling

[English](tooling.en.md) · [日本語](tooling.jp.md)

This specification defines the external behavior of command-line tools and editor integrations that handle `.jiku` files: exit status, diagnostic output, how the input set is built, formatting, checking, formal verification, and positions in editors. Other documents define the meaning of the language; this one covers only how results reach people and programs. Sections 1–8 are normative. See also the [grammar](grammar.en.md), [Layer 2 conversion](lowering.en.md), [formal semantics](semantics.en.md), [references](references.en.md), and [conformance](governance.en.md) specifications.

## 1. Scope

- These requirements apply to tools that take `.jiku` files as input (formatting, checking, conversion, display). Functions called as a library are subject only to the diagnostic structure of section 3.1.
- **T-1** Tool names, command structure, and option names are not specified. A tool that provides a behavior this document names (such as `--check`) MUST follow that name and meaning.
- Conformance is declared with profile 8 "Tooling" in [conformance section 1](governance.en.md#conformance-profiles).

## 2. Exit status and output streams

```mermaid
flowchart TD
  CMD["CLI invocation"] --> ARG{"Args & options<br/>valid?"}
  ARG -->|No| E2["exit 2<br/>stderr only (stdout empty)"]
  ARG -->|Yes| RUN["Collect inputs & run<br/>(fmt / lint / diff / build)"]
  RUN --> RES{"Errors or<br/>unformatted files?"}
  RES -->|Yes| E1["exit 1<br/>diagnostics to stderr / JSON to stdout"]
  RES -->|No| E0["exit 0<br/>output & summary to stdout"]
```

| Exit status | Meaning |
| --- | --- |
| `0` | Success. No error diagnostics and, with `--check`, no file needs formatting. Warnings alone still give `0`. |
| `1` | Failure. At least one error diagnostic, a file that needs formatting under `--check`, or an input set that cannot be built (section 4). |
| `2` | Command-line error. A required argument is missing, an option is unknown, or an option value is invalid. |

- **T-2** A tool MUST NOT return any exit status other than these three, except when the tool itself terminates abnormally (for example, killed by a signal).
- `--help` and `--version` succeed with `0` and write to standard output.
- **T-3** Diagnostics and error explanations MUST go to standard error. Standard output carries only the tool's products (conversion output, the JSON report of section 3.3, and the summary line). With exit status `2`, a tool MUST NOT write anything to standard output.

## 3. Diagnostic output

### 3.1 Diagnostic structure

A single finding reported by a tool (a tool diagnostic) has these fields.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `file` | string | Yes | Path of the input file, written relative to the user's argument (section 4.1), not rewritten to an absolute path |
| `code` | string | Yes | Stable diagnostic code (section 3.4) |
| `severity` | `"error"` \| `"warning"` | Yes | Severity. `"info"` diagnostics are not reported as tool diagnostics. |
| `message` | string | Yes | Human-readable explanation. Its wording is not normative and may be translated or changed. |
| `span` | `JikuSpan` | No | Range in the file, in the units of [grammar section 3.4](grammar.en.md#34-encoding-numbers-positions-and-limits) |
| `path` | string | No | Location in the `SpecDocument` (for example `blocks.0.body`) |

- **T-4** Programs identify diagnostics by `code`, `severity`, `span`, and `path`. They MUST NOT depend on the wording of `message`.
- The order of diagnostics is not specified.

### 3.2 Text form

The default output for people writes each diagnostic on one or more lines.

```text
エラー: <file>: <message>
警告: <file>: <message>
```

- A `<message>` containing newlines is written as several lines.
- A checking tool MAY finish with a summary line on standard output (for example `2 ファイル、エラー 1 件、警告 0 件`). Its wording is not normative.

### 3.3 JSON report

**T-5** A tool that offers output for programs MUST write the following JSON to standard output on one line with `--format json`. It MUST NOT then write text-form diagnostics to standard error.

```json
{
  "version": 1,
  "files": 2,
  "diagnostics": [
    {
      "file": "specs/A.jiku",
      "code": "JIKU_REF_NOT_FOUND",
      "severity": "warning",
      "message": "入力内に参照先が見つかりません（spec://Z）。"
    }
  ]
}
```

- `version` is the version of the report format, `1` in this document. Adding fields does not change it. Changing the meaning of an existing field increments it.
- `files` is the number of files in the input set.
- **T-6** Each element of `diagnostics` has the structure of section 3.1. Readers MUST ignore unknown fields.
- **T-11** Strings are well-formed Unicode. An unpaired surrogate, for example from the source, MUST be replaced with U+FFFD, matching what the text form gives when written as UTF-8.
- The exit status follows section 2. After writing the JSON, a tool still returns `1` if there are errors.

### 3.4 Diagnostic codes

The `code` of a tool diagnostic is either a language diagnostic code ([grammar section 5](grammar.en.md#5-core-diagnostics), [blocks](blocks.en.md#validation-and-diagnostics)) or one of these tool codes.

| Code | Severity | Reported when |
| --- | --- | --- |
| `JIKU_INPUT_READ` | error | A file cannot be read or cannot be decoded as strict UTF-8 (section 4.2) |
| `JIKU_DUPLICATE_SPEC_KEY` | error | A page with the same `spec_key` is already in the input set ([references section 7](references.en.md#7-projects-and-resolution-rules) rule 1) |
| `JIKU_REF_NOT_FOUND` | error / warning | A non-TBD `spec://` target is not in the input set or its anchor does not exist. An error within the same page, a warning across pages (rules 2 and 3) |
| `JIKU_REF_TBD` | warning | A TBD `spec://` link (`?tbd`) is still unresolved (key omitted, or target page/anchor not in the input set) (rule 6) |
| `JIKU_REF_TBD_RESOLVED` | warning | A TBD `spec://` link (`?tbd`) points to a target that already exists in the input set and can have `?tbd` removed (rule 6) |
| `JIKU_LINT_<RULE>` | warning | A design lint warning. `<RULE>` is the rule name of [lowering section 6](lowering.en.md#6-design-lint-rules) in upper case (for example `unused_group` → `JIKU_LINT_UNUSED_GROUP`) |
| `JIKU_FMT_UNFORMATTED` | error | With `--check`, a file does not match the canonical form (section 5) |
| `JIKU_FMT_NOT_REGULAR_FILE` | error | A formatting target is not a regular file (section 5) |
| `JIKU_FMT_WRITE` | error | The formatted result cannot be written (section 5) |
| `JIKU_CODE_REF_NOT_FOUND` | warning / error | When Layer 4 filesystem verification is explicitly enabled, the target file of a `code://` reference does not exist |
| `JIKU_CODE_REF_OUT_OF_RANGE` | warning / error | When Layer 4 filesystem verification is explicitly enabled, the line range of a `code://` reference exceeds the target file's line count |
| `JIKU_CODE_REF_SYMBOL_NOT_FOUND` | warning / error | When Layer 4 filesystem verification is explicitly enabled, the symbol named by `code://...#symbol:<name>` is not found in the target file |
| `JIKU_EXTENSION_INVALID` | error / warning | A Layer 4 `x-` extension block validator plugin (`extensionValidators`) reported a schema or rule violation |
| `JIKU_MARKDOWN_NO_JIKU` | error | An explicitly passed Markdown file contains no fenced ` ```jiku ` code blocks |

When a page cannot be validated as Layer 2, report every validation diagnostic whose `severity` is `"error"` (`JIKU_PARSE_*`, `JIKU_SCHEMA_INVALID`, and so on).

## 4. Input set and reading files

[References section 7](references.en.md#7-projects-and-resolution-rules) defines projects, `spec_key` uniqueness, and `spec://` resolution. This section defines how a tool builds the input set from its arguments.

### 4.1 Input set

1. Arguments name one or more files or directories. Zero arguments is a command-line error (exit status `2`).
2. A file argument is taken as input regardless of its extension. For `.md` / `.markdown` files, tools extract fenced ` ```jiku ` blocks, derive `spec_key` from YAML frontmatter or the filename when `[spec ...]` is omitted, and map every diagnostic span back to the original Markdown coordinates.
   - For a non-ASCII filename stem, use `DOC-` followed by the eight lowercase hex digits of its UTF-8 FNV-1a 32-bit hash. Set `jiku_spec_key` explicitly to preserve an existing reference. Duplicate keys on either side stop the diff and identify both paths.
   - When comparing two Markdown files directly or via `jiku_diff`, use the first filename as the shared fallback if both omit explicit keys. Preserve source paths. Directory and Git comparisons keep separate keys, even with one file per side.
3. A directory argument collects only regular files **directly inside** it whose names end in `.jiku`, plus `.md` / `.markdown` files that contain at least one fenced ` ```jiku ` block (no recursion; plain Markdown without ` ```jiku ` is ignored). Symbolic links and subdirectories are not collected. Order is ascending by file name in UTF-16 code units. A directory with no matching files is an error that prevents building the input set.
4. Concatenate the files collected for each argument in argument order. When several arguments reach the same file (the same target after resolving symbolic links), keep only the first.
5. A path that does not exist, or is neither a file nor a directory, is an error that prevents building the input set.
6. When the input set cannot be built, the tool processes no file, writes the reason to standard error, and returns exit status `1`.

### 4.2 Reading files

- **T-7** Input MUST be decoded as strict UTF-8. Invalid byte sequences MUST NOT be replaced; report `JIKU_INPUT_READ`.
- A leading BOM and line breaks (CRLF, CR) follow [grammar section 3.4](grammar.en.md#34-encoding-numbers-positions-and-limits). The BOM is removed once, before lexing.
- Image assets are read from `assets/<filename>` directly inside the input file's directory ([references section 5](references.en.md#5-https-uris-and-assets)).

## 5. Formatting (fmt)

- A formatting tool rewrites each file into Layer 2 canonical form ([grammar section 3.5](grammar.en.md#35-canonical-formatting-rules)). It keeps `//` comments according to rule 8 of that section.
- Output is UTF-8 without BOM, with LF line breaks. A file whose content already equals the canonical form is not rewritten.
- **T-8** Writes MUST be atomic: write a temporary file in the same directory and then replace the original, so a failure keeps the original content. The file keeps its original permissions.
- When a file named directly by an argument is not a regular file (for example a symbolic link), do not rewrite its target; report `JIKU_FMT_NOT_REGULAR_FILE`. For this reason formatting does not resolve the link in the file-name part during the deduplication of section 4.1 item 4, and treats a link and its target as separate inputs.
- A page that cannot be validated (a Layer 2 error) is not rewritten; report the validation diagnostics. When the canonical form exceeds the document size limit, report `JIKU_MAX_LENGTH` and keep the original content. When writing fails, report `JIKU_FMT_WRITE`.
- With `--check`, do not rewrite files. Report `JIKU_FMT_UNFORMATTED` for each file that does not match the canonical form, and return exit status `1` if there is at least one.

## 6. Checking (lint)

- A checking tool validates each page of the input set as Layer 2 and reports warnings for recommended fields, design lint, and image counts. It then checks rules 1–3 and 6 of [references section 7](references.en.md#7-projects-and-resolution-rules) across the whole input set.
- For the second and subsequent pages with a duplicate `spec_key`, warnings and reference checks are not reported.
- A tool that offers an option stating that the input is part of a project (`partial` in the reference implementation) does not report non-TBD references to pages outside the input set, following rule 4; TBD links (`?tbd`) still follow rule 6.
- With warnings only, the exit status is `0`.
- **T-9** A tool MAY cache diagnostic results. It MUST report the same diagnostics for the same input whether or not the cache is used. A corrupt cache is treated as absent.

## 7. Editors and LSP

Editor integrations (Language Server Protocol and similar) map tool diagnostics as follows.

| Tool diagnostic | LSP `Diagnostic` |
| --- | --- |
| `span.start` / `span.end` | `range.start` / `range.end`. `line` is `span` `line - 1`; `character` is `col - 1`. |
| No `span` | `range` is the empty range at the start of the file (`line: 0, character: 0`) |
| `severity` `"error"` / `"warning"` / `"info"` | `DiagnosticSeverity` `1` (Error) / `2` (Warning) / `3` (Information) |
| `code` | `code` |
| — | `source` is `"jiku"` |
| `message` | `message` |

- **T-10** Position units: `col` counts UTF-16 code units, matching the LSP default position encoding (`utf-16`). When a language server negotiates another position encoding, it MUST convert to that unit.
- Line-break normalization does not change line numbers (the CR of a CRLF sits at the end of the line, so columns do not change either). A leading BOM does not count toward columns on line 1. If an editor treats the BOM as a character of the document, add 1 to `character` on line 1.
- A formatting request (`textDocument/formatting`) returns a single edit that replaces the whole document with the canonical form of section 5. Return no edit for a document that cannot be validated.
- A document being edited is validated with its unsaved content. Checks that use the input set (the reference checks of section 6) read other workspace files with their saved content.

Reference implementation: start the language server with `bun run lsp` (`src/tools/lsp.ts`) or `jiku lsp` (native Rust binary); it speaks LSP over standard input and output and supports diagnostics (with source spans), formatting, CEGIS quick fixes (`textDocument/codeAction`), completion (`textDocument/completion`), hover (`textDocument/hover`), go-to-definition (`textDocument/definition`), find references (`textDocument/references`), cross-file rename (`textDocument/prepareRename` and `textDocument/rename`), and document symbols (`textDocument/documentSymbol`). When an ancestor `jiku.json` explicitly includes the edited file in its non-recursive `inputs` list, the server uses that input set; otherwise the input set is the `.jiku` files in the edited page's directory (section 4.1 item 3), and an unsaved buffer (such as `untitled:`) is checked alone ([references section 7](references.en.md#7-projects-and-resolution-rules) rule 4). Edits are checked once typing pauses for 200 ms; saved neighbours are re-read only when they change. A message the server cannot use gets a JSON-RPC error (or, for a notification, a `window/logMessage`) and does not stop the server.

## 8. Formal verification and certificates (verify)

The formal verification subcommand (`jiku verify`) runs symbolic decision-table partitioning, ROBDD/BFS temporal model checking, and cross-block verification over the input set, emitting deterministic SHA-256 verification certificates per [semantics section 6](semantics.en.md#6-verification-certificates-and-completeness-contract).

| Verdict (`verdict`) | Meaning | Exit status |
| --- | --- | --- |
| `"verified"` | All pages passed syntax, schema, symbolic decision-table, temporal invariant, and cross-block checks completely with zero violations | `0` |
| `"failed"` | At least one syntax/schema error, decision conflict/gap/subsumed rule, invariant violation/deadlock, or cross-block finding | `1` |
| `"incomplete"` | No violation detected, but state-space or symbolic bounds prevented a complete proof | `1` |

- **T-12** `verify` MUST return exit status `0` only when every verified file has `verdict: "verified"`, `1` on `"failed"`, `"incomplete"`, or input-set failure, and `2` on command-line usage errors.
- **T-13** When `--certificate <path>` is specified, `verify` MUST write canonical deterministic JSON (including `source_sha256` and `certificate_sha256`) to that path. When multiple files are passed, `verify` resolves `decision_ref`, `permission_matrix`, and `data_model` references across the entire input set.
