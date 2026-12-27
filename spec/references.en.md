# Jiku v1.0 references and name resolution

[English](references.en.md) · [日本語](references.jp.md)

This specification defines how a specification page refers to other places: the syntax, normalization, and resolution of references, and the *project*, which is the scope in which references resolve. Sections 1–7 are normative. See also the [grammar](grammar.en.md), [Layer 2 conversion](lowering.en.md), [tooling](tooling.en.md), and [conformance](governance.en.md) specifications.

## 1. Kinds of reference

| Kind | Canonical form | Target | Existence checked |
| --- | --- | --- | --- |
| Page reference | `spec://[<KEY>][?tbd[=<note>]][#<anchor>]` | A page in the same project, or one of its blocks, elements, or columns (`?tbd` marks an unresolved TBD link) | Yes ([section 7](#7-projects-and-resolution-rules)) |
| External material reference | `ref://<KEY>[/<subkey>][#<anchor>]` | An informational reference link to an external material (file, URL, etc.) registered in the project | No (resolved by the host tool) |
| Code reference | `code://<path>[#L<start>[-L<end>]]` | A path relative to the repository root, with an optional line range | No |
| External reference | `http://...` / `https://...` | A resource on the web | No |
| Asset | `<filename>` | An image under `assets/` in the page's directory | No ([section 5](#5-https-uris-and-assets)) |

## 2. Writing references and resolving them to URIs

A reference can be a JSON string (`"spec://REV-001#roles"`, `"ref://fee-table"`) or a typed reference literal (`&REV-001#roles`). The lexical rule for the literal is `RefLiteral` in the [grammar](grammar.en.md). Remove the leading `&` to get the body `raw`, then resolve in order:

```mermaid
flowchart TD
  IN["&raw"] --> L{"Starts with #?"}
  L -->|Yes| RL["spec://<spec_key>#<anchor>"]
  L -->|No| A{"Starts with asset:<br/>and key=asset?"}
  A -->|Yes| RA["<filename>"]
  A -->|No| B{"Starts with code:?"}
  B -->|Yes| RB["code://<path>"]
  B -->|No| C{"Starts with http(s)://<br/>or spec://?"}
  C -->|Yes| RC["raw unchanged"]
  C -->|No| RD["spec://<raw>"]
```

| `raw` starts with | Resolved string | Example |
| --- | --- | --- |
| `#` | `"spec://"` + current document `spec_key` + `raw` (same-document shorthand) | `&#shipping-fee` → `"spec://ORDER#shipping-fee"` |
| `asset:` | The filename without `asset:`, only when the final property name is `asset`. For any other property keep `"asset:..."`. | `asset = &asset:ui.png` → `"ui.png"` |
| `code:` | `"code://"` followed by `raw` from its sixth character | `&code:src/a.ts#L10` → `"code://src/a.ts#L10"` |
| `http://` / `https://` (case-insensitive) | `raw` unchanged | `&https://example.com` → `"https://example.com"` |
| `spec://` | `raw` unchanged (never a doubled `spec://`) | `&spec://A-1` → `"spec://A-1"` |
| Anything else | `"spec://"` followed by `raw` | `&REV-001#roles` → `"spec://REV-001#roles"` |

Layer 2 validation records one `{ path, raw, resolved, span? }` entry in `references[]` per literal. `raw` is the source text including the leading `&`. Existing `&...` resolution rules are preserved unchanged; `ref://` is written exclusively as a JSON string (`"ref://..."`) to keep one canonical syntax ([conformance: One notation](governance.en.md#one-notation)).

**Canonical output** (`SpecDocument` → `.jiku`) writes a literal only under the conditions below. Otherwise it writes a JSON string.

- `spec://...`: the body lexes as a `RefLiteral` body (starts with `[A-Za-z_]` and continues with `RefBodyChar`) and does not start with `asset:`, `code:`, `http(s)://`, or `spec://`. Keyless TBD links (`spec://?tbd...`) begin with `?` and are therefore emitted as JSON strings.
- `code://...`: `code:<body>` lexes as a `RefLiteral` body.
- Asset: `asset:<filename>` lexes as a `RefLiteral` body.
- `http(s)://` and `ref://` are always written as JSON strings.

## 3. `spec://` URIs

```text
SpecUri  = "spec://" ( Key [ TbdQuery ] [ "#" Anchor ] / TbdQuery )
Key      = Segment
TbdQuery = "?tbd" [ "=" TbdNote ]
TbdNote  = 1*( any character except control chars, whitespace, "#", ")", "]", '"', "'", "<", ">", and "\" )
Anchor   = Segment *2( "." Segment )      ; at most 3 levels
Segment  = ALPHA *( ALPHA / DIGIT / "_" / "-" )
```

- The URI MUST be at most 500 characters and MUST NOT contain control characters. Percent-decoding `TbdNote` MUST NOT yield control characters.
- **TBD links (`?tbd`):** Used when the target page or anchor is not yet finalized. Following RFC 3986, the `?tbd` query precedes `#Anchor`.
  - Tentative key: `spec://payment-error?tbd`, `spec://payment-error?tbd=after-checkout`, or `spec://payment-error?tbd=retry-pending#retry` (structured fields also allow `&payment-error?tbd=after-checkout`).
  - Key undecided: `spec://?tbd` or `spec://?tbd=payment-error-screen` (JSON string `"spec://?tbd=payment-error-screen"` in structured fields; `[Payment error](spec://?tbd=payment-error-screen)` in Markdown).
  - An empty note (`?tbd=`) and a keyless anchor (`spec://?tbd#anchor`) MUST NOT be accepted.

The number of anchor levels decides what a reference can target. A target ID is the `id` a block gives to an element (table and column names in a physical model).

| Form | Target |
| --- | --- |
| `#<block>` | A block on the page (any type) |
| `#<block>.<item>` | A case in `acceptance_criteria` (ID unique across all scenarios in its block), a requirement in `requirements`, a node in `architecture` (`logical`), an entity in `data_model` (`logical`), a table in `data_model` (`physical`), an item with an ID in `field_definitions`, a stage in `data_flow` (`pipeline`), an item in `report_layout`, a region in `screen_layout`, an axis (`multi`) or flag in `state_transitions`, a screen in `screen_flow` |
| `#<block>.<table>.<column>` | A column in `data_model` (`physical`) |

Elements not in this table are not anchor targets. Adding or changing a block type MUST update this table at the same time.

## 4. `code://` URIs

```text
CodeUri  = "code://" Path [ "#L" Line [ "-L" Line ] / "#symbol:" Symbol ]
Path     = 1*( any character except control characters, whitespace, "#", and "\" )
Line     = a safe integer of at least 1, without leading zeros
Symbol   = [A-Za-z_$][A-Za-z0-9_$.-]*
```

- The URI MUST be at most 500 characters and MUST NOT contain control characters.
- No `/`-separated segment of `Path` may be empty, `.`, or `..` (MUST NOT). The first segment MUST NOT be a Windows drive (`^[A-Za-z]:$`).
- The URI MUST NOT contain percent-encoded `%2e`, `%2f`, `%5c`, or `%00` (case-insensitive).
- The end line MUST be at least the start line.
- The path is kept relative to the repository root. Its existence is not checked. Display follows R-8 in [conformance section 6](governance.en.md#6-renderer-requirements).

## 5. `http(s)://` URIs and assets

- An `http(s)://` URI MUST contain no control characters, start with `http://` or `https://` (case-insensitive), and parse without failure under the [WHATWG URL Standard](https://url.spec.whatwg.org/) URL parser.
- An asset filename MUST be at most 128 characters and match `^[a-zA-Z0-9][\w.-]*\.(?:png|jpe?g|webp|svg)$` (extension case-insensitive). It cannot contain a path separator, so it refers only to files directly under `assets/` in the page's directory. Write an image in a Markdown body as `![alt text](asset:<filename>)` ([lowering section 7](lowering.en.md#7-input-files-and-embedded-languages)).

### 5.1 `ref://` URIs

```text
RefUri   = "ref://" Key [ "/" SubKey ] [ "#" Anchor ]
Key      = Segment
SubKey   = Segment
Anchor   = Segment *2( "." Segment )      ; at most 3 levels
Segment  = ALPHA *( ALPHA / DIGIT / "_" / "-" )
```

- The URI MUST be at most 500 characters and MUST NOT contain control characters.
- Write `ref://` as a JSON string in reference properties (for example, `href = "ref://fee-table"`) and as a link in Markdown bodies (for example, `[Fee table](ref://fee-table)`). It MUST NOT use a `&...` typed reference literal.
- **Role (informational reference, not external normative delegation):** A `ref://` URI is an **informational reference link** pointing to source or supporting material for rules stated in the Jiku document; it does not import or delegate normative specification rules to external files ([rationale](rationale.en.md#21-include--import)).
  - Normative rules, rates, and constraints (for example, "Fee is 3%") belong in the Jiku document itself, with `ref://` linking to supporting evidence (for example, "Fee is 3%. See [Fee table](ref://fee-table)"). That keeps every rule change visible in Git diffs.
  - Because `ref://` URIs do not pin a material revision inside the manuscript, replacing a file on the host does not silently alter the normative meaning of the Jiku document (staleness tracking and review notifications belong to the host tool). Normative dependency on a version-pinned external specification is out of scope for `ref://`.
- `Key` identifies an external material registered in the project. The optional `SubKey` identifies a sub-item such as a sheet or section within the material, and the optional `Anchor` targets a structured block or element.
- Layer 2 validation checks only the syntax; existence resolution is delegated to the host tool. When the host tool returns no safe link target (for example, private references on a shared view), the renderer renders it safely as non-link text.

## 6. Properties that accept references

- General reference properties (`links.items[].href` and each block's `ref`, `*_ref`, and `*_refs`) accept `spec://`, `ref://`, `code://`, and `http(s)://`.
- Properties that relate specifications to each other accept only `spec://` (MUST): `origin`, `target`, and `via` of `impact_analysis`, and `decision_record.superseded_by`.
- Links in Markdown bodies may also use `spec://` and `ref://` and follow the same resolution rules.
- Values in extension blocks (`x-`) are not references ([lowering, extension blocks](lowering.en.md#extension-blocks-x-)).

## 7. Projects and resolution rules

A **project** is the set of specification pages validated together (the input set). [Tooling section 4.1](tooling.en.md#41-input-set) defines how a tool builds the input set from its arguments. The language specification defines only the rules that apply once the input set is given.

1. **Unique `spec_key`.** Within the input set each page MUST have a distinct `spec_key`. On a duplicate, the second and subsequent pages are errors, and their warnings and reference checks are not reported.
2. **References within a page.** A non-TBD reference to the page's own `spec_key` whose anchor is not a [section 3](#3-spec-uris) target is an error (MUST).
3. **References between pages.** A non-TBD reference to another `spec_key` whose page is not in the input set, or whose anchor does not exist, is a warning (MUST). It is not an error because someone else may be editing the target page at the same time.
4. **Partial input.** When a tool states that the input set is only part of the project (`partial: true` in the reference implementation), non-TBD references to pages outside the input set are not reported. Missing anchors on pages inside the input set still follow rules 2 and 3.
5. **Single-page validation.** When the Layer 2 Spec Validator checks a single page, it skips rules 2–4 and 6 and validates only the reference forms of sections 3–5.
6. **TBD links (`?tbd`).** A `spec://` reference with `?tbd` MUST NOT report `JIKU_REF_NOT_FOUND`. Instead, tools MUST report `JIKU_REF_TBD` (warning) when the target page or anchor is not present in the input set (or when the key is omitted), and `JIKU_REF_TBD_RESOLVED` (warning) when the target already exists in the input set so the author can remove `?tbd`.
