[English](README.en.md) · [日本語](README.jp.md)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/jiku-logo-dark.svg">
    <img src="assets/jiku-logo.svg" alt="Jiku" width="170">
  </picture>
</p>

Jiku is a text format for writing specifications. You can describe a workflow in prose, record its approval rules in a decision table, and draw its state transitions from the same `.jiku` file. Render the file as HTML to share the specification with someone who needs to read the diagrams.

[Language specification](spec/grammar.en.md) · [Layer architecture](spec/layers.en.md) · [Writing blocks](spec/blocks.en.md) · [Lowering & catalog](spec/lowering.en.md) · [References](spec/references.en.md) · [Tooling](spec/tooling.en.md) · [Internationalization](spec/i18n.en.md) · [Design decisions](spec/rationale.en.md) · [Specification changelog](spec/CHANGELOG.en.md) · [Migration guide](spec/migration.en.md) · [Conformance](spec/governance.en.md) · [Review guide](docs/layer-review-guide.en.md) · [Example catalog](examples/spec-catalog/README.en.md)

<p align="center">
  <a href="examples/hello-jiku.en.jiku">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/adoption-dark.en.svg">
      <img src="assets/adoption.en.svg" width="312" alt="Using Jiku? Yes → Great! Not yet → Try Jiku. → Installed → Great!">
    </picture>
  </a>
</p>

## Why Jiku?

Suppose an employee can now edit an expense claim that was returned for changes and resubmit it. In a state transition block, the change takes one line.

```diff
+ "Returned" -> "Pending" : "Employee edits and resubmits the claim"
```

A reviewer can read the new rule in a Git diff. Someone checking the approval workflow can follow the new arrow in the rendered diagram. The surrounding states and approval conditions live on the same page. [Expense claim workflow (Japanese)](examples/spec-catalog/WF-001.jiku)

- **Explain a rule alongside its rationale.** Write the background in Markdown, list conditions and outcomes in a decision table, and use arrows for changes of state.
- **Keep links through edits.** A block has a stable ID such as `#states`. It keeps its incoming links when you change its heading or move it. The diff tool can identify both edits.
- **Review a draft.** Mark a pending decision with a note such as `? "Confirm the resubmission deadline"`. Format the source and lint related pages together to find unresolved values and broken references. [References and unresolved values](spec/references.en.md)

### Choosing a format

<picture>
  <source media="(max-width: 600px)" srcset="assets/readme-formats-mobile.en.png">
  <img src="assets/readme-formats.en.png" width="736" alt="Recording a resubmission rule">
</picture>

<details>
<summary>Examples, use cases, and format specifications</summary>

- **JSON**<br>
  Add an object such as `{"from":"Returned","to":"Pending","event":"Resubmit"}` to an array. The application schema defines the keys. Exchange structured data with an API or another tool. [JSON specification](https://www.rfc-editor.org/rfc/rfc8259)
- **Markdown**<br>
  Write “Employees can edit and resubmit returned claims,” followed by the rationale and examples. Explain the reasoning behind a decision. [CommonMark specification](https://spec.commonmark.org/0.31.2/)
- **YAML**<br>
  Add a transition to a list and group its `from`, `to`, and `event` keys by indentation. Edit a structure defined by a consuming tool, such as a CI system. [YAML specification](https://yaml.org/spec/1.2.2/)
- **TOML**<br>
  Add a `[[transitions]]` entry with `from`, `to`, and `event` keys. Organize application or developer-tool settings. [TOML specification](https://toml.io/en/v1.1.0)
- **Jiku**<br>
  Add the arrow above. The block defines what its source, destination, and event mean. Review business rules in Git and share the same source as diagrams and tables. [Block reference](spec/blocks.en.md)

</details>

[Jiku source](examples/readme-tables.en.jiku)

## Installation

```sh
bun add github:Accel-Hack/jiku
```

To pin a revision, use `github:Accel-Hack/jiku#<commit-sha>`.

## Render your first diagram

The [hello example](examples/hello-jiku.en.jiku) contains this flowchart. Edit a label or change an arrow, then render it again to see the result.

```jiku
[spec HELLO-EN] "Using Jiku?"
version = 1

[[diagram #adoption]] "Getting started with Jiku"
source = """mermaid
flowchart TD
  ask{"Using Jiku?"}
  ask -->|Yes| great["Great!"]
  ask -->|Not yet| install["Try Jiku."]
  install -->|Installed| great
"""
```

With Bun 1.4.3, run the following commands. Open `hello-jiku.html` in a browser to read the diagram and its source offline.

```sh
git clone https://github.com/Accel-Hack/jiku.git
cd jiku
bun install --frozen-lockfile
bun run render:spec examples/hello-jiku.en.jiku hello-jiku.html --show-source
```

## Read a specification in code

```ts
import { parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";

const source = await Bun.file("examples/hello-jiku.en.jiku").text();
const page = parseSpecJiku(source);
console.log(page.blocks[0]?.id); // adoption
```

The [authoring catalog](examples/authoring-catalog.jiku) shows all 39 block types. The [Layer 2 specification](spec/lowering.en.md) describes how they map to JSON, and the [conformance specification](spec/governance.en.md) defines compatibility.

<picture>
  <source media="(max-width: 600px)" srcset="assets/readme-packages-mobile.en.png">
  <img src="assets/readme-packages.en.png" width="736" alt="Package entry points by task">
</picture>

<details>
<summary>Package names, APIs, and editor setup</summary>

- **Parse, format, or compare syntax trees**<br>
  `parseJikuCore`, `formatJikuCore`, and `diffJikuAst` from `@jiku-lang/jiku/core`. [Grammar](spec/grammar.en.md) · [Conformance fixtures](spec/conformance/)
- **Validate a page, write it back, or merge two revisions with a common ancestor**<br>
  `validateSpecJiku` and `formatSpecJiku` from `@jiku-lang/jiku/spec-blocks`, and merge utilities from `@jiku-lang/jiku/merge`. [JSON Schema](spec/document.schema.json)
- **Display a page in React**<br>
  Pass the page and its image and link resolvers to `DocumentView` from `@jiku-lang/jiku/renderer`.
- **Check, format, or convert files in bulk**<br>
  Use `lintSpecs`, `formatSpecs`, and `convertSpec` from `@jiku-lang/jiku/tools/lint`, `/fmt`, and `/convert` under the same tools prefix. A [standalone linter](native/README.en.md) is also available.
- **Get diagnostics and formatting in an editor**<br>
  Run `bun run lsp` as a language server over standard input and output. It reports diagnostics while you type and formats the whole page on request. VS Code and Neovim setup: [editors/](editors/README.en.md)

</details>

[Jiku source](examples/readme-tables.en.jiku)

## Development

Install dependencies at the repository root, then run the type checker and tests. See [ARCHITECTURE.en.md](ARCHITECTURE.en.md) for the implementation layers, [spec/layers.en.md](spec/layers.en.md) for the normative 4-layer contract, and [docs/layer-review-guide.en.md](docs/layer-review-guide.en.md) for the PR review guide.

```sh
bun run typecheck
bun run test
```
