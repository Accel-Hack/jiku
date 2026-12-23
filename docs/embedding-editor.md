# Embedding the Visual Editor (Web Components & Headless)

Jiku's visual editing UI is **framework-agnostic**. Drop it into React 19, Vue 3, Svelte, plain HTML, or internal platforms (such as ADeT X) in a few lines to provide live 0-token formal verification and 1-click CEGIS repairs.

```mermaid
flowchart LR
  HOST["Host Application<br/>React 19 · Vue 3 · Svelte · HTML"]
  WC["@jiku-lang/jiku/editor-elements<br/>jiku-block-editor / jiku-spec-editor"]
  CORE["@jiku-lang/jiku/editor<br/>Headless Session · Undo/Redo · CEGIS"]
  WASM["@jiku-lang/jiku/wasm<br/>Pure Rust + WASM Verification Engine"]
  HOST -->|".block / .source / --jiku-ed-*"| WC
  WC -->|"jiku-change / jiku-save"| HOST
  WC --> CORE
  CORE --> WASM
```

---

## 1. Choose an Integration Layer

All entry points have **zero React dependencies** and are **SSR-safe** (importing in Node.js, Bun, or Next.js never touches DOM globals).

| Use case | Entry point | What you get |
| --- | --- | --- |
| Visually edit a local repository in 1 command | `jiku studio [dir]` (Pure Rust binary / npm CLI) | Loopback `127.0.0.1` server, CSRF token guard, workspace file tree, Git `HEAD` behavioral diff, and atomic save |
| Edit a single block inline (ADeT X, wikis, admin panels) | `@jiku-lang/jiku/editor-elements` (`<jiku-block-editor>`) | Pass a `SpecBlock` JSON object or `.jiku` string; receive verified `SpecBlock` + canonical text via `jiku-save` |
| Edit a full `.jiku` / `.md` spec document (Studio, Playground) | `@jiku-lang/jiku/editor-elements` (`<jiku-spec-editor>`) | Built-in block tabs, visual/split/code views, Markdown prose preservation, and behavioral diff vs `baselineSource` |
| Build a 100% custom UI with your own component kit | `@jiku-lang/jiku/editor` | Pure immutable ops, stateful session, undo/redo, CEGIS repair execution, and SHA-256 certificates |

---

## 2. Quick Start (Vanilla HTML / TypeScript)

Initialize the Rust/WASM engine once via `initJikuWasm()`, register the Custom Elements, and mount `<jiku-block-editor>` or `<jiku-spec-editor>`.

```ts
import { initJikuWasm } from "@jiku-lang/jiku/wasm";
import { registerJikuEditorElements } from "@jiku-lang/jiku/editor-elements";

await initJikuWasm("/assets/jiku_wasm.wasm");
registerJikuEditorElements();

const el = document.createElement("jiku-block-editor");
el.setAttribute("locale", "en");
el.block = existingSpecBlock;
el.addEventListener("jiku-save", (ev) => {
  const { block, source, certificate } = (ev as CustomEvent).detail;
  console.log("Verified:", certificate.verdict, block, source);
});
document.getElementById("mount")!.append(el);
```

---

## 3. Framework Recipes

### React 19

Register the Custom Elements once in `useEffect`, pass structured JS properties via `ref`, and subscribe to `jiku-save`.

```tsx
import { useEffect, useRef } from "react";
import type { SpecBlock } from "@jiku-lang/jiku/document";
import {
  registerJikuEditorElements,
  type JikuBlockEditorElement,
  type JikuBlockSaveDetail,
} from "@jiku-lang/jiku/editor-elements";

export function JikuBlockModal({
  block,
  siblingBlocks,
  onSave,
}: {
  block: SpecBlock;
  siblingBlocks?: readonly SpecBlock[];
  onSave: (detail: JikuBlockSaveDetail) => void;
}) {
  const ref = useRef<JikuBlockEditorElement | null>(null);

  useEffect(() => {
    registerJikuEditorElements();
    const el = ref.current;
    if (!el) return;
    el.siblingBlocks = siblingBlocks;
    el.block = block;
    const handleSave = (ev: Event) => onSave((ev as CustomEvent<JikuBlockSaveDetail>).detail);
    el.addEventListener("jiku-save", handleSave);
    return () => el.removeEventListener("jiku-save", handleSave);
  }, [block, siblingBlocks, onSave]);

  return <jiku-block-editor ref={ref} locale="en" spec-key="ORDER" />;
}
```

### Vue 3

Mark `jiku-*` tags as custom elements in your Vite config, then bind properties and events directly in templates.

```ts
// vite.config.ts
vue({ template: { compilerOptions: { isCustomElement: (tag) => tag.startsWith("jiku-") } } });
```

```html
<jiku-spec-editor
  locale="en"
  file-path="specs/order.md"
  :source.prop="markdownSource"
  :baselineSource.prop="headSource"
  @jiku-save="(e) => saveFile(e.detail.source)"
/>
```

### Headless API (Custom UI)

Use `@jiku-lang/jiku/editor` directly when binding to MUI, Radix, shadcn, or a bespoke design system.

```ts
import { createBlockEditorSession } from "@jiku-lang/jiku/editor";

const session = createBlockEditorSession(block, { specKey: "SHOP", locale: "en" });
session.subscribe((state) => renderCustomUi(state));
session.dispatch({ type: "dt_set_outcome", rowIndex: 2, colIndex: 0, value: "$7" });
session.applyRepair(session.getState().repairs[0]!.id);
```

---

## 4. Attributes, Properties & Events

### Attributes and JS Properties

| Element | Name | Kind | Description |
| --- | --- | --- | --- |
| Both | `locale` | Attribute (`"ja"` \| `"en"`) | UI labels and lint/repair message language |
| Both | `theme` | Attribute (`"light"` \| `"dark"`) | Built-in light or dark color palette |
| Both | `mode` | Attribute (`"visual"` \| `"split"` \| `"code"`) | Initial view mode (`<jiku-block-editor>` supports `visual` / `code`) |
| Both | `read-only` | Boolean attribute | Disables all edits and CEGIS repair buttons |
| Both | `hide-actions` | Boolean attribute | Hides Save/Cancel buttons for auto-saving hosts |
| `<jiku-block-editor>` | `spec-key` / `block-id` | Attribute | `spec_key` for verification and target block ID when `.source` is used |
| `<jiku-block-editor>` | `.block` / `.siblingBlocks` / `.relatedDocs` | JS property | Editable `SpecBlock` plus sibling/related blocks for cross-block verification |
| `<jiku-spec-editor>` | `file-path` | Attribute | File path used for `.jiku`/`.md` detection and header badge |
| `<jiku-spec-editor>` | `.source` / `.baselineSource` | JS property | Full document text and optional baseline for live behavioral diffs |

### Custom Events (`bubbles: true, composed: true`)

| Event | Trigger | Key fields in `event.detail` |
| --- | --- | --- |
| `jiku-change` | Every edit, undo/redo, CEGIS repair, or format | `source`, `valid`, `warnings`, `certificate`, `repairs`, `behaviorDiff`, `dirty` (plus `block`, `blockId`, `blockSource` on block editor) |
| `jiku-save` | Save button clicked on a valid spec | `source`, `certificate` (plus `block`, `blockId`, `blockSource` on block editor; `document` on spec editor) |
| `jiku-cancel` | Cancel button clicked (`<jiku-block-editor>`) | `{ blockId }` (resets internal session to last saved snapshot) |

---

## 5. Theming with `--jiku-ed-*` CSS Custom Properties

Shadow DOM isolates internal styles from the host page. Override `--jiku-ed-*` variables on the element or `:root` to match your design system.

```css
jiku-block-editor,
jiku-spec-editor {
  --jiku-ed-bg: var(--surface);
  --jiku-ed-border: var(--border);
  --jiku-ed-text: var(--foreground);
  --jiku-ed-accent: var(--primary);
  --jiku-ed-radius: 8px;
}
```

### Theme Tokens

| CSS variable | Purpose |
| --- | --- |
| `--jiku-ed-bg` / `--jiku-ed-surface` / `--jiku-ed-surface-muted` | Editor canvas, toolbar, and secondary cards |
| `--jiku-ed-border` / `--jiku-ed-border-strong` | Default and emphasized borders |
| `--jiku-ed-text` / `--jiku-ed-text-muted` | Primary and secondary foreground text |
| `--jiku-ed-accent` / `--jiku-ed-accent-bg` / `--jiku-ed-accent-text` | Primary buttons, active tabs, and CEGIS repair buttons |
| `--jiku-ed-ok` / `--jiku-ed-ok-bg` | Verified badge and `allow` permission chips |
| `--jiku-ed-warn` / `--jiku-ed-warn-bg` | Findings, gaps, and `conditional` permission chips |
| `--jiku-ed-error` / `--jiku-ed-error-bg` | Syntax errors, conflict rows, and `deny` permission chips |
| `--jiku-ed-radius` / `--jiku-ed-font` / `--jiku-ed-mono` | Corner radius, UI font family, and monospace font family |

---

## 6. Related Documentation

- [Tooling Specification (CLI / LSP)](../spec/tooling.en.md) — `jiku` CLI commands and diagnostics
- [Formal Semantics & Certificates](../spec/semantics.en.md) — CEGIS repair hints and SHA-256 certificates
- [Reference Implementation Architecture](../ARCHITECTURE.en.md) — 4-layer boundaries and Pure Rust + WASM engine
