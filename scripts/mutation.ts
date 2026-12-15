/**
 * Mutation check for the decisions the specification depends on.
 *
 * Each mutant breaks one rule in a scratch copy of the repository and runs the
 * test suite there. A mutant that the suite does not catch ("survived") means
 * the rule is untested, and the script fails.
 *
 *   bun scripts/mutation.ts            # every mutant
 *   bun scripts/mutation.ts lint-      # mutants whose id starts with "lint-"
 */
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";

export type Mutant = {
  id: string;
  /** The rule the mutant breaks, with the specification section that states it. */
  rule: string;
  file: string;
  from: string;
  to: string;
};

export const mutants: readonly Mutant[] = [
  {
    id: "field-numbering-gap-free",
    rule: "Standalone field_definitions numbering skips rows without an id so numbers have no gaps.",
    file: "src/specs/field-numbering.ts",
    from: "    if (!field.id) continue;\n    labels.set(field.id, String(next++));",
    to: "    const current = next++;\n    if (!field.id) continue;\n    labels.set(field.id, String(current));",
  },
  {
    id: "screen-layout-area-rect",
    rule: "Each screen_layout region token in areas must form a contiguous rectangle (lowering.md 4.3).",
    file: "src/specs/screen-layout-areas.ts",
    from: "if (box.count !== expectedCount) return null;",
    to: "if (false) return null;",
  },
  {
    id: "screen-layout-by-region",
    rule: "screen_layout display.numbering = by_region emits <region>-<item> labels.",
    file: "src/specs/field-numbering.ts",
    from: 'mode === "by_region"\n          ? `${regionNum}-${regionNext++}`\n          : String(flatNext++);',
    to: "String(flatNext++);",
  },
  {
    id: "screen-layout-custom-field-ids",
    rule: "screen_layout kind = custom regions extract data-field-id values from HTML source.",
    file: "src/specs/field-numbering.ts",
    from: 'region.kind === "custom"\n          ? extractHtmlFieldIds(region.source)',
    to: 'region.kind === "custom"\n          ? []',
  },
  {
    id: "html-mock-meta-reject",
    rule: "HTML mock sources (html and screen_layout kind = custom) must reject <meta> and <base> tags.",
    file: "src/specs/block-fields.ts",
    from: "(s) => !disallowedHtmlMockTagCheckPattern.test(s),",
    to: "() => true,",
  },
  {
    id: "html-field-binding-type",
    rule: "html.fields must reference a field_definitions block on the same page (lowering.md 3).",
    file: "src/specs/document.ts",
    from: 'if (!target || target.type !== "field_definitions") return false;',
    to: "if (!target) return false;",
  },
  {
    id: "embedded-queue-full",
    rule: "An ISR producer cannot wait for space in a full queue.",
    file: "src/specs/embedded/communication.ts",
    from: "c.on_full === \"block\"",
    to: "c.on_full === \"drop_oldest\"",
  },
  {
    id: "embedded-memory-end",
    rule: "A region may occupy the final byte of its bank.",
    file: "src/specs/embedded/memory.ts",
    from: "start + r.size > end",
    to: "start + r.size >= end",
  },
  {
    id: "embedded-deadline",
    rule: "Completion at the deadline is on time.",
    file: "src/renderer/components/embedded/execution.tsx",
    from: "end <= l.deadline",
    to: "end < l.deadline",
  },
  {
    id: "embedded-bit-overlap",
    rule: "Adjacent bit fields may not share even one bit.",
    file: "src/specs/embedded/bits.ts",
    from: "f.lsb <= previous",
    to: "f.lsb < previous",
  },
  {
    id: "embedded-timing-limit",
    rule: "A duration exactly at the specified minimum is within range.",
    file: "src/renderer/components/embedded/timing.tsx",
    from: "elapsed >= (i.min ?? 0)",
    to: "elapsed > (i.min ?? 0)",
  },
  {
    id: "lint-same-page-ref-severity",
    rule: "A missing anchor on the same page is an error (references.md 7 rule 2)",
    file: "src/tools/lint.ts",
    from: 'const severity = ref.key === page.key ? "error" : "warning";',
    to: 'const severity = ref.key !== page.key ? "error" : "warning";',
  },
  {
    id: "lint-partial-keeps-present-pages",
    rule: "With partial input, missing anchors on present pages are still reported (references.md 7 rule 4)",
    file: "src/tools/lint.ts",
    from: "if (!target && options.partial) continue;",
    to: "if (options.partial) continue;",
  },
  {
    id: "lint-duplicate-spec-key",
    rule: "spec_key is unique in the input set (references.md 7 rule 1)",
    file: "src/tools/lint.ts",
    from: "const existing = documents.get(page.key);",
    to: "const existing = undefined as LintedPage | undefined;",
  },
  {
    id: "merge-divergence",
    rule: "Values diverge only when all three pairwise comparisons differ (governance.md 4)",
    file: "src/specs/merge/block-merge.ts",
    from: "    !equalValue(current, proposal)\n",
    to: "    true\n",
  },
  {
    id: "lex-leading-zero",
    rule: "Numbers have no leading zero (grammar.md 3.2)",
    file: "src/core/lexer.ts",
    from: 'if (intPart.length > 1 && intPart.startsWith("0")) {',
    to: "if (false) {",
  },
  {
    id: "code-uri-parent-segment",
    rule: "code:// paths have no .. segment (references.md 4)",
    file: "src/specs/spec-uri.ts",
    from: 'seg === "." || seg === ".."',
    to: 'seg === "."',
  },
  {
    id: "code-uri-length",
    rule: "code:// URIs are at most 500 characters (references.md 4)",
    file: "src/specs/spec-uri.ts",
    from: "const maxCodeReferenceLength = 500;",
    to: "const maxCodeReferenceLength = 5000;",
  },
  {
    id: "input-strict-utf8",
    rule: "Input is strict UTF-8 (tooling.md T-7)",
    file: "src/tools/inputs.ts",
    from: "fatal: true",
    to: "fatal: false",
  },
  {
    id: "tbd-strict-by-default",
    rule: "Unresolved ? is rejected unless allowTbd is set (lowering.md 2.1)",
    file: "src/specs/jiku/document.ts",
    from: "options?.allowTbd ?? false",
    to: "options?.allowTbd ?? true",
  },
  {
    id: "diff-table-rows-in-order",
    rule: "Table rows are compared in order (governance.md 3)",
    file: "src/core/diff.ts",
    from: 'return "rows";',
    to: "return undefined;",
  },
  {
    id: "diff-edges-in-order",
    rule: "Edge statements are compared in source order (governance.md 3)",
    file: "src/core/diff.ts",
    from: 'return stmt.from.kind === "wildcard" ? "wildcard_edge" : "edge";',
    to: "return undefined;",
  },
  {
    id: "diff-spec-ordered-properties",
    rule: "Manifest-declared ordered properties are compared in source order by diffSpecJiku (governance.md 3)",
    file: "src/specs/jiku/document.ts",
    from: "orderedPropertyGroup: orderedSpecPropertyGroup,",
    to: "orderedPropertyGroup: undefined,",
  },
  {
    id: "extension-block-warning",
    rule: "Each extension block reports JIKU_EXTENSION_BLOCK (governance.md 2.3)",
    file: "src/specs/jiku/blocks/extension.ts",
    from: 'code: "JIKU_EXTENSION_BLOCK",',
    to: 'code: "JIKU_EXTENSION",',
  },
  {
    id: "canonical-trailing-comment",
    rule: "Canonical form keeps trailing comments (grammar.md 3.5 rule 8)",
    file: "src/core/formatter.ts",
    from: "if (trailing === undefined) return [...lines, text];",
    to: "return [...lines, text];",
  },
  {
    id: "report-well-formed-unicode",
    rule: "The JSON report writes unpaired surrogates as U+FFFD (tooling.md T-11)",
    file: "src/tools/diagnostics.ts",
    from: 'value.replace(loneSurrogate, "\\uFFFD")',
    to: "value",
  },
  {
    id: "renderer-external-link-rel",
    rule: "External links open without access to the page (governance.md 6 R-7)",
    file: "src/renderer/components/reader-links.tsx",
    from: '{ target: "_blank", rel: "noopener noreferrer" }',
    to: '{ target: "_blank", rel: "" }',
  },
  {
    id: "renderer-content-lang",
    rule: "The element holding the page content carries the page lang (governance.md 6 R-15)",
    file: "src/renderer/components/document-view.tsx",
    from: "lang={spec.lang}",
    to: "lang={undefined}",
  },
  {
    id: "edge-undirected-lookahead",
    rule: "Layer 1 recognizes -- as an undirected edge operator (grammar.md 3.3)",
    file: "src/core/parser.ts",
    from: 'if (tok.kind === "arrow" || tok.kind === "dash2") return true;',
    to: 'if (tok.kind === "arrow") return true;',
  },
  {
    id: "require-directed-edge",
    rule: "Directed-edge blocks reject undirected -- edges (lowering.md 4.4)",
    file: "src/specs/jiku/blocks/shared.ts",
    from: 'if (stmt.op === "->") return true;',
    to: "return true;",
  },
  {
    id: "data-model-columns-property",
    rule: "Physical data_model rejects columns = [...] property syntax (lowering.md 4.4)",
    file: "src/specs/jiku/blocks/data-model.ts",
    from: "if (tbl.columns !== undefined) {",
    to: "if (false) {",
  },
  {
    id: "crud-access-property",
    rule: "crud_matrix rejects direct access = ... property assignment (lowering.md 4.4)",
    file: "src/specs/jiku/blocks/workflows.ts",
    from: '"JIKU_CRUD_ACCESS_PROPERTY",',
    to: '"JIKU_INVALID_TYPE",',
  },
  {
    id: "annotation-hover-li",
    rule: "Annotation hover/focus outline covers list items and table cells matching annotationTextSelector",
    file: "src/renderer/document.css",
    from: "p, li, th, td, pre, dt, dd, h3, h4, blockquote, img.attachment",
    to: "p, img.attachment",
  },
  {
    id: "lens-progress-overlay-guard",
    rule: "Progress overlay button requires section screenProgress or todoTotal, not pageImplStatus alone",
    file: "src/renderer/components/document-lens-bar.tsx",
    from: "meta.totals.screensWithProgress > 0 || meta.totals.todoTotal > 0;",
    to: "meta.totals.screensWithProgress > 0 || meta.totals.todoTotal > 0 || Boolean(meta.pageImplStatus);",
  },
  {
    id: "cover-inline-markdown",
    rule: "DocumentCover renders spec.title and spec.description via InlineRichText",
    file: "src/renderer/components/document-view.tsx",
    from: "<InlineRichText body={spec.title} allowLinks={false} />",
    to: "{spec.title}",
  },
  {
    id: "md-nested-link-collect",
    rule: "inlineMarkdownLinks walks link children so nested autolinks are collected",
    file: "src/specs/inline-markdown.ts",
    from: "        links.push(node.href);\n        walk(node.children);",
    to: "        links.push(node.href);",
  },
  {
    id: "md-rejected-link-inert",
    rule: "InlineRichText suppresses inner links when the outer link is rejected",
    file: "src/renderer/components/blocks/content.tsx",
    from: "return (\n              <Fragment key={index}>{renderNodes(node.children, true)}</Fragment>\n            );",
    to: "return (\n              <Fragment key={index}>{renderNodes(node.children, insideLink)}</Fragment>\n            );",
  },
  {
    id: "md-escape-cell-pipe",
    rule: "escapeCell does not double-escape already-escaped table pipes",
    file: "src/specs/markdown.ts",
    from: '.replaceAll(/(?<!\\\\)((?:\\\\\\\\)*)\\|/g, "$1\\\\|")',
    to: '.replaceAll("|", "\\\\|")',
  },
  {
    id: "md-escape-link-label",
    rule: "escapeLinkLabel escapes backslashes as well as brackets",
    file: "src/specs/markdown.ts",
    from: 'function escapeLinkLabel(label: string) {\n  return label.replaceAll(/([\\\\[\\]])/g, "\\\\$1");\n}',
    to: 'function escapeLinkLabel(label: string) {\n  return label.replaceAll(/([[\\]])/g, "\\\\$1");\n}',
  },
  {
    id: "md-format-link-destination",
    rule: "formatLinkDestination encodes backslashes and newlines and wraps parens",
    file: "src/specs/markdown.ts",
    from: '  return /[\\s()]/.test(encoded) ? `<${encoded}>` : encoded;',
    to: "  return encoded;",
  },
  {
    id: "perf-side-effects",
    rule: "package.json declares sideEffects preserving CSS and browser scripts for tree-shaking",
    file: "package.json",
    from: '  "sideEffects": ["**/*.css", "./src/renderer/*.js"],',
    to: '  "sideEffects": true,',
  },
  {
    id: "perf-richtext-hoisted-components",
    rule: "RichText passes module-level markdownComponents so paragraphs do not remount across renders",
    file: "src/renderer/components/blocks/content.tsx",
    from: "        components={markdownComponents}",
    to: "        components={{ ...markdownComponents }}",
  },
  {
    id: "perf-image-lazy-loading",
    rule: "ImageBlock adds loading=\"lazy\" and decoding=\"async\" to attachment images",
    file: "src/renderer/components/blocks/media.tsx",
    from: '      loading="lazy"\n      decoding="async"',
    to: '      decoding="sync"',
  },
  {
    id: "perf-diagram-hashed-key",
    rule: "DiagramBlock hashes figure key instead of embedding raw Mermaid source",
    file: "src/renderer/components/blocks/media.tsx",
    from: "      key={hashDiagramFigureKey([",
    to: "      key={JSON.stringify([",
  },
  {
    id: "perf-spec-inspector-clear-peek",
    rule: "spec-inspector.js exposes globalThis.__jikuClearPeekCache for host cache invalidation",
    file: "src/renderer/spec-inspector.js",
    from: "  globalThis.__jikuClearPeekCache = clearPeekCache;",
    to: "",
  },
  {
    id: "perf-document-view-memo",
    rule: "DocumentSections is wrapped with React.memo to skip redundant full-document renders",
    file: "src/renderer/components/document-view.tsx",
    from: "export const DocumentSections = memo(function DocumentSections({",
    to: "export const DocumentSections = (function DocumentSections({",
  },
  {
    id: "ref-max-length-500",
    rule: "ref:// URIs are at most 500 characters (references.md 5.1).",
    file: "src/specs/spec-uri.ts",
    from: "href.length > maxExternalReferenceLength ||",
    to: "href.length > maxExternalReferenceLength + 1 ||",
  },
  {
    id: "ref-extended-check",
    rule: "General reference fields accept ref:// URIs via isExtendedReference (references.md 6).",
    file: "src/specs/spec-uri.ts",
    from: "parseExternalReference(href) !== undefined ||",
    to: "false ||",
  },
  {
    id: "ref-markdown-label-resolve",
    rule: "Markdown export resolves link labels for ref:// URIs (markdown.ts).",
    file: "src/specs/markdown.ts",
    from: "    : extRef\n      ? linkLabels?.[extRef.href]\n      : undefined;",
    to: "    : undefined;",
  },
  {
    id: "ref-inline-markdown-allow",
    rule: "Markdown inline URL sanitizer preserves ref:// links (content.tsx).",
    file: "src/renderer/components/blocks/content.tsx",
    from: "    parseExternalReference(href) !== undefined ||\n    parseCodeReference(href) !== undefined",
    to: "    parseCodeReference(href) !== undefined",
  },
  {
    id: "ref-plain-fail-closed",
    rule: "Unresolved ref:// targets render safely as ref-plain non-link elements (references.md 5.1).",
    file: "src/renderer/components/reader-links.tsx",
    from: '    return { kind: "ref-plain", href: "" };',
    to: '    return { kind: "ref", href: target };',
  },
  {
    id: "wave3-image-ref-plain-fail-closed",
    rule: "ImageBlock renders unresolved ref:// annotations fail-closed as non-link spans.",
    file: "src/renderer/components/blocks/media.tsx",
    from: '                resolved.kind === "unsafe" ||\n                resolved.kind === "ref-plain"',
    to: '                resolved.kind === "unsafe"',
  },
  {
    id: "wave3-inspector-ref-safe-target",
    rule: "Inspector makeRefLink rejects unsafe/control-char resolved ref:// hrefs fail-closed.",
    file: "src/renderer/inspector-model.ts",
    from: "      !/[\\u0000-\\u001f\\u007f]/.test(trimmedTarget) &&\n      /^(?:https?:\\/\\/|\\/(?![/\\\\])|\\.\\.?\\/|#)/i.test(trimmedTarget)",
    to: "      true",
  },
  {
    id: "wave3-scoped-block-id-preserve",
    rule: "BlockContent preserves exact block object reference when scope does not alter block.id.",
    file: "src/renderer/components/document-view.tsx",
    from: "  return itemBlockId === block.id ? block : { ...block, id: itemBlockId };",
    to: "  return { ...block, id: itemBlockId };",
  },
  {
    id: "wave3-diagrams-scoped-mutation",
    rule: "Diagram MutationObserver redraws only mutated .diagram elements rather than the whole page.",
    file: "src/renderer/diagrams.js",
    from: "          void queueDiagrams({ elements: [...mutatedDiagrams] });",
    to: "          void queueDiagrams();",
  },
  {
    id: "wave3-lenses-detached-cleanup",
    rule: "Document lenses exit presentation mode when the mounted document root or lens bar is detached.",
    file: "src/renderer/document-lenses.js",
    from: "        upgradeScheduled = false;\n        if (\n          activePresent &&\n          (!activePresent.docRoot.isConnected || !activePresent.bar.isConnected)\n        ) {",
    to: "        upgradeScheduled = false;\n        if (false) {",
  },
  {
    id: "wave3-glossary-first-match",
    rule: "glossaryByAnchor WeakMap index preserves first-match order on duplicate (blockId, termId) entries.",
    file: "src/renderer/components/reader-links.tsx",
    from: "        if (!index.has(key)) index.set(key, entry);",
    to: "        index.set(key, entry);",
  },
  {
    id: "wave3-references-external-cache",
    rule: "collectExternalReferences reuses WeakMap-cached parsed references for the same document.",
    file: "src/specs/references.ts",
    from: "  const cached = externalReferencesCache.get(document);\n  if (cached && cached.blocksRef === document.blocks) return [...cached.result];",
    to: "  const cached = externalReferencesCache.get(document);\n  if (false && cached && cached.blocksRef === document.blocks) return [...cached.result];",
  },
  {
    id: "wave3-richtext-plain-fast-path",
    rule: "RichText plain-paragraph fast path bypasses react-markdown only when no Markdown syntax or autolink characters exist.",
    file: "src/renderer/components/blocks/content.tsx",
    from: "function isPlainSingleParagraph(body: string): boolean {\n  return body.length > 0 && !plainRichTextUnsafePattern.test(body);\n}",
    to: "function isPlainSingleParagraph(body: string): boolean {\n  return body.length > 0;\n}",
  },
  {
    id: "wave3-inspector-payload-cache",
    rule: "buildDiagramInspectorPayload reuses WeakMap-cached payload for identical block and resolvers.",
    file: "src/renderer/inspector-model.ts",
    from: "        entry.resolveLink === resolveLink &&\n        entry.resolveImage === resolveImage",
    to: "        false",
  },
  {
    id: "wave3-document-menu-memo",
    rule: "DocumentMenu is wrapped with React.memo to skip redundant TOC renders.",
    file: "src/renderer/components/document-menu.tsx",
    from: "export const DocumentMenu = memo(function DocumentMenu({",
    to: "export const DocumentMenu = (function DocumentMenu({",
  },
  {
    id: "wave3-render-omit-unused-lenses",
    rule: "renderFile omits document-lenses.js when the rendered document has no DocumentLensBar.",
    file: "src/render.tsx",
    from: "  const needsLensesRuntime = bodyHtml.includes('data-doc-lenses=\"\"');",
    to: "  const needsLensesRuntime = true;",
  },
  {
    id: "wave3-lens-bar-js-ready",
    rule: "document.css renders .doc-lens-bar[hidden] without CLS under html[data-jiku-js=\"1\"] while preserving No-JS hidden exports.",
    file: "src/renderer/document.css",
    from: 'html[data-jiku-js="1"] .spec-document .doc-lens-bar[hidden] {\n  display: grid;\n}',
    to: 'html[data-jiku-js="1"] .spec-document .doc-lens-bar[hidden] {\n  display: none;\n}',
  },
  {
    id: "wave3-comments-fast-path",
    rule: "transferJikuComments skips AST matching and formatting when source has no comments.",
    file: "src/core/comments.ts",
    from: "  if (!hasAnyComments(source)) return;",
    to: "  if (false) return;",
  },
  {
    id: "wave3-comments-two-pointer",
    rule: "attachJikuComments uses the O(C + A) active-stack scan on sorted anchors and comments.",
    file: "src/core/comments.ts",
    from: "  if (isSortedByStart(anchors) && isSortedByLine(comments)) {",
    to: "  if (false) {",
  },
  {
    id: "wave3-diff-tbd-scope",
    rule: "diffJikuAst passes scoped TBD targets to collectAstTbdsAndValues instead of formatting unrelated values.",
    file: "src/core/diff.ts",
    from: "    targetScopes: prevMeta.tbds.size > 0 ? prevMeta.scopes : undefined,",
    to: "    targetScopes: undefined,",
  },
  {
    id: "wave3-patch-count-readonly",
    rule: "countBlockTextOccurrences traverses strings read-only via visitBlockStrings without cloning.",
    file: "src/specs/patch.ts",
    from: "  visitBlockStrings(block, (value) => {\n    count += countOccurrences(value, text);\n  });",
    to: "  mapBlockStrings(block, (value) => {\n    count += countOccurrences(value, text);\n    return value;\n  });",
  },
  {
    id: "wave3-lint-target-files",
    rule: "lintSources restricts diagnostics and reference checks to options.targetFiles when provided.",
    file: "src/tools/lint.ts",
    from: "    if (targetFiles && !targetFiles.has(file)) continue;",
    to: "    if (false && targetFiles && !targetFiles.has(file)) continue;",
  },
  {
    id: "wave3-lsp-target-files",
    rule: "JikuLanguageServer passes targetFiles to lintSources so only the active file is checked.",
    file: "src/tools/lsp.ts",
    from: "    return lintSources(sources, { partial, targetFiles: new Set([self]) }, this.inspectFor(self, uri, text))",
    to: "    return lintSources(sources, { partial }, this.inspectFor(self, uri, text))",
  },
  {
    id: "print-compact-flow-threshold",
    rule: "screen_flow marks flows with <= 12 screens as compact for print map visibility.",
    file: "src/renderer/components/blocks/screen-flow.tsx",
    from: "const PRINT_COMPACT_FLOW_MAX_SCREENS = 12;",
    to: "const PRINT_COMPACT_FLOW_MAX_SCREENS = 2;",
  },
  {
    id: "print-screen-flow-journeys-render",
    rule: "screen_flow renders print-only journey storyboard expansion when journeys exist.",
    file: "src/renderer/components/blocks/screen-flow.tsx",
    from: '      {journeys.length > 0 && (\n        <div\n          className="jiku-print-expansion"',
    to: '      {false && journeys.length > 0 && (\n        <div\n          className="jiku-print-expansion"',
  },
  {
    id: "print-arch-all-ordered-guard",
    rule: "architecture only hides the raw connections table in print when every connection has an order.",
    file: "src/renderer/components/blocks/design-diagrams.tsx",
    from: "  const allConnectionsOrdered =\n    hasOrder && orderedSteps.length === block.connections.length;",
    to: "  const allConnectionsOrdered = hasOrder;",
  },
  {
    id: "print-arch-sequence-ref-column",
    rule: "architecture print sequence table preserves ref links when ordered connections carry ref targets.",
    file: "src/renderer/components/blocks/design-diagrams.tsx",
    from: "  const hasStepRef = orderedSteps.some((step) => step.ref !== undefined);",
    to: "  const hasStepRef = false;",
  },
  {
    id: "print-data-flow-all-stages",
    rule: "data_flow renders all pipeline stages in the print-only static expansion.",
    file: "src/renderer/components/blocks/data-flow.tsx",
    from: '      {steps.length > 0 && (\n        <div\n          className="jiku-print-expansion"',
    to: '      {false && steps.length > 0 && (\n        <div\n          className="jiku-print-expansion"',
  },
  {
    id: "logic-decision-conflict-unique",
    rule: "Under hit_policy = unique, overlapping rows trigger decision_table_conflict (lowering.md 6).",
    file: "src/specs/logic.ts",
    from: '  if (policy !== "unique" && policy !== "any") return [];',
    to: '  if (policy !== "any") return [];',
  },
  {
    id: "logic-decision-conflict-any-outcomes",
    rule: "Under hit_policy = any, overlapping rows with identical outcomes do not trigger decision_table_conflict (lowering.md 6).",
    file: "src/specs/logic.ts",
    from: '        policy === "any" &&\n        JSON.stringify(ruleA.outcomes) === JSON.stringify(ruleB.outcomes)',
    to: '        policy === "any" &&\n        false',
  },
  {
    id: "logic-decision-wildcard-intersect",
    rule: "Decision-table conflict intersection treats wildcard '*' as matching any concrete cell value (lowering.md 4.4).",
    file: "src/specs/logic.ts",
    from: '    if (a === "*") {\n      witness[i] = b === "*" ? "*" : (b[0] ?? "");',
    to: '    if (false) {\n      witness[i] = b === "*" ? "*" : (b[0] ?? "");',
  },
  {
    id: "logic-decision-multivalue-match",
    rule: "Multi-value decision table list cells match any member value (lowering.md 4.4).",
    file: "src/specs/logic.ts",
    from: "    if (!normalized.includes(selected)) return false;",
    to: "    if (normalized[0] !== selected) return false;",
  },
  {
    id: "logic-decision-domain-gap-lint",
    rule: "decision_table with full condition_domains reports uncovered combinations as decision_table_gap (lowering.md 6).",
    file: "src/specs/lint.ts",
    from: "          if (gaps.checked && gaps.uncoveredCount > 0) {",
    to: "          if (false && gaps.checked && gaps.uncoveredCount > 0) {",
  },
  {
    id: "logic-state-declared-invariant-lint",
    rule: "Declared state_transitions [invariant #id] violations are reported as state_invariant_violation (lowering.md 6).",
    file: "src/specs/logic.ts",
    from: "  const invariants = mergeInvariants(\n    declaredStateMachineInvariants(block),\n    options.invariants,\n  );",
    to: "  const invariants = mergeInvariants(\n    [],\n    options.invariants,\n  );",
  },
  {
    id: "logic-api-example-schema-lint",
    rule: "api_operation / event_contract example payloads are validated against their paired JSON Schema (lowering.md 6).",
    file: "src/specs/json-schema-check.ts",
    from: '    if (\n      allowed.length > 0 &&\n      !allowed.some((expected) => matchesJsonSchemaType(value, expected))\n    ) {',
    to: "    if (false) {",
  },
  {
    id: "logic-glossary-avoid-word-boundary",
    rule: "ASCII glossary avoid terms enforce word boundaries so substrings inside other identifiers do not false-positive (lowering.md 6).",
    file: "src/specs/lint.ts",
    from: "    if (!asciiWordCharPattern.test(before) && !asciiWordCharPattern.test(after)) {",
    to: "    if (true) {",
  },
  {
    id: "logic-cross-page-lint-wired",
    rule: "lintSources executes cross-page acceptance_case_mismatch and glossary_avoid_term checks across the project (lowering.md 6).",
    file: "src/tools/lint.ts",
    from: "      ? inspectCrossPageLintDiagnostics(pageList.map((p) => p.crossPage))",
    to: "      ? {}",
  },
  {
    id: "logic-state-creation-null-start",
    rule: "Axes declaring creation_transitions start BFS exploration from pre-creation null (lowering.md 4.4).",
    file: "src/specs/logic.ts",
    from: "    initialAxes[axis.id] = axis.creations.length > 0 ? null : axis.initial;",
    to: "    initialAxes[axis.id] = axis.initial;",
  },
  {
    id: "logic-state-requires-axes-enforced",
    rule: "State-machine BFS exploration enforces requires.axes cross-axis constraints (lowering.md 4.4).",
    file: "src/specs/logic.ts",
    from: "  for (const [axisId, expectedStates] of Object.entries(requires.axes ?? {})) {\n    const actual = currentByAxis[axisId] ?? null;\n    if (!actual || !expectedStates.includes(actual)) return false;\n  }",
    to: "  for (const [axisId, expectedStates] of Object.entries(requires.axes ?? {})) {\n    const actual = currentByAxis[axisId] ?? null;\n    if (false && (!actual || !expectedStates.includes(actual))) return false;\n  }",
  },
  {
    id: "logic-state-invariant-counterexample",
    rule: "analyzeStateMachine reports shortest counterexample traces for forbidden-state invariants (lowering.md 4.4).",
    file: "src/specs/logic.ts",
    from: "      if (matchesForbiddenInvariant(inv, current.axes, fixedFlags, currentDynamicFlags)) {",
    to: "      if (false && matchesForbiddenInvariant(inv, current.axes, fixedFlags, currentDynamicFlags)) {",
  },
  {
    id: "logic-state-unreachable-lint",
    rule: "Multi-axis state_transitions unreachable transitions are reported as state_unreachable_transition (lowering.md 6).",
    file: "src/specs/lint.ts",
    from: "          const analysis = analyzeStateMachine(block);\n          if (!analysis.truncated) {",
    to: "          const analysis = analyzeStateMachine(block);\n          if (false && !analysis.truncated) {",
  },
  {
    id: "logic-acceptance-case-mismatch",
    rule: "Same-page acceptance_criteria cases inconsistent with referenced decision_table trigger acceptance_case_mismatch (lowering.md 6).",
    file: "src/specs/lint.ts",
    from: '        result.targetSpecKey !== doc.spec_key ||\n        result.status === "pass" ||\n        result.status === "skipped"',
    to: "        true",
  },
  {
    id: "logic-acceptance-ref-fallback",
    rule: "verifyAcceptanceAgainstDecisionTables falls back to scenario.ref when case.requirement_ref does not point to a decision_table.",
    file: "src/specs/logic.ts",
    from: "        const candidateRefs = [\n          testCase.requirement_ref,\n          scenario.ref,\n        ].filter((href): href is string => Boolean(href));",
    to: "        const candidateRefs = [\n          testCase.requirement_ref,\n        ].filter((href): href is string => Boolean(href));",
  },
  {
    id: "logic-behavior-diff-changed-outcomes",
    rule: "diffDecisionTableBehavior reports input combinations whose evaluated outcomes changed (lowering.md 4.4).",
    file: "src/specs/logic.ts",
    from: "        JSON.stringify(prev.outcomes) !== JSON.stringify(next.outcomes)",
    to: "        false",
  },
  {
    id: "logic-export-well-formed-unicode",
    rule: "formatTestOracleJson replaces unpaired UTF-16 surrogates with U+FFFD (tooling.md T-11).",
    file: "src/tools/export-cases.ts",
    from: '        ? value.replace(loneSurrogate, "\\uFFFD")',
    to: "        ? value",
  },
  {
    id: "lsp-span-ref-not-found",
    rule: "lintSources attaches source spans to JIKU_REF_NOT_FOUND diagnostics.",
    file: "src/tools/lint.ts",
    from: "          ...(ref.span ? { span: ref.span } : {}),",
    to: "          ...(false && ref.span ? { span: ref.span } : {}),",
  },
  {
    id: "lsp-span-duplicate-key",
    rule: "lintSources attaches header spans to JIKU_DUPLICATE_SPEC_KEY diagnostics.",
    file: "src/tools/lint.ts",
    from: "          ...(page.headerSpan ? { span: page.headerSpan } : {}),",
    to: "          ...(false && page.headerSpan ? { span: page.headerSpan } : {}),",
  },
  {
    id: "lsp-config-reject-glob",
    rule: "jiku.json rejects glob patterns in inputs to preserve explicit non-recursive input lists (rationale.md §2.7).",
    file: "src/tools/config.ts",
    from: '    if (item.includes("*") || item.includes("?")) {',
    to: "    if (false) {",
  },
  {
    id: "lsp-rename-validate-id",
    rule: "LSP rename rejects invalid Jiku identifiers before producing workspace edits.",
    file: "src/tools/lsp-intelligence.ts",
    from: "  if (isSpecKey ? !VALID_SPEC_KEY_RE.test(newName) : !VALID_ID_RE.test(newName)) {",
    to: "  if (false) {",
  },
  {
    id: "lsp-definition-resolve",
    rule: "LSP definition resolves cross-page references to their declared anchor location.",
    file: "src/tools/lsp-intelligence.ts",
    from: "  return { uri: def.uri, range: def.nameRange };",
    to: "  return null;",
  },
  {
    id: "editor-preview-renderer-find",
    rule: "VS Code client resolves src/render.tsx adjacent to the discovered language server.",
    file: "editors/vscode/client.js",
    from: '  const candidate = resolve(dirname(serverPath), "..", "render.tsx");',
    to: '  const candidate = resolve(dirname(serverPath), "..", "nonexistent.tsx");',
  },
  {
    id: "editor-preview-error-fallback",
    rule: "VS Code live preview renders a safe error message panel when Jiku validation fails.",
    file: "editors/vscode/extension.js",
    from: "        entry.panel.webview.html = previewErrorHtml(error instanceof Error ? error.message : String(error));",
    to: '        entry.panel.webview.html = "";',
  },
  {
    id: "cli-usage-exit-2",
    rule: "Unknown CLI subcommands exit with status 2 and write nothing to stdout (tooling.md T-2, T-3).",
    file: "src/cli.ts",
    from: "      default:\n        io.stderr(`未知のコマンドです: ${command}\\n`);\n        return 2;",
    to: "      default:\n        io.stderr(`未知のコマンドです: ${command}\\n`);\n        return 1;",
  },
  {
    id: "cli-tbd-strict-exit-1",
    rule: "jiku tbd --strict fails with exit code 1 when unresolved TBDs or open questions exist.",
    file: "src/cli.ts",
    from: "        return strict && report.totalCount > 0 ? 1 : 0;",
    to: "        return 0;",
  },
  {
    id: "cli-diff-has-changes",
    rule: "diffSpecSources omits pages with formatting/comment-only differences.",
    file: "src/tools/diff.ts",
    from: "    if (hasSemanticChanges(semantic) || behavior) {",
    to: "    if (true) {",
  },
  {
    id: "cli-site-escape-script-json",
    rule: "buildSpecSite escapes '<' in embedded JSON script tags so '</script>' cannot break out of the CSP-protected index.",
    file: "src/site.tsx",
    from: '  return JSON.stringify(value).replaceAll("<", "\\\\u003c");',
    to: "  return JSON.stringify(value);",
  },
  {
    id: "bridge-openapi-drift-missing",
    rule: "detectOpenApiDrift reports response_mismatch when a spec response status is missing from OpenAPI.",
    file: "src/tools/drift.ts",
    from: "      if (!actualStatuses.has(status)) {",
    to: "      if (false) {",
  },
  {
    id: "bridge-sql-drift-nullable",
    rule: "detectSqlDdlDrift reports column_mismatch when SQL DDL column nullability diverges from the spec.",
    file: "src/tools/drift.ts",
    from: "      if (sc.nullable !== ac.nullable) {",
    to: "      if (false) {",
  },
  {
    id: "bridge-oracle-negative-reject",
    rule: "verifyStateMachineImplementation fails when an implementation allows a negative blocked transition.",
    file: "src/tools/oracle-runner.ts",
    from: "    if (res.ok) {",
    to: "    if (false) {",
  },
  {
    id: "bridge-code-ref-line-bounds",
    rule: "checkCodeReferences reports JIKU_CODE_REF_OUT_OF_RANGE when a code:// line reference exceeds the target file length.",
    file: "src/tools/code-refs.ts",
    from: "        (maxLine !== undefined && maxLine > lines)",
    to: "        false",
  },
  {
    id: "plugin-renderer-custom-dispatch",
    rule: "DocumentView dispatches registered Layer 4 extensionRenderers for matching x- extension blocks.",
    file: "src/renderer/components/document-view.tsx",
    from: "  const custom = extensionRenderers?.[block.type];",
    to: "  const custom = undefined;",
  },
  {
    id: "plugin-validator-emit",
    rule: "lintSources runs registered Layer 4 extensionValidators and reports JIKU_EXTENSION_INVALID diagnostics.",
    file: "src/tools/lint.ts",
    from: "    if (options.extensionValidators && page.extensionBlocks) {",
    to: "    if (false && options.extensionValidators && page.extensionBlocks) {",
  },
  {
    id: "playground-csp-hash",
    rule: "buildPlaygroundHtml embeds the exact SHA-256 hash of the inline playground bundle in script-src CSP.",
    file: "src/playground.tsx",
    from: "    `script-src 'sha256-${scriptSha256}'`,",
    to: "    `script-src 'sha256-invalid'`,",
  },
  {
    id: "playground-title-escape",
    rule: "buildPlaygroundHtml escapes HTML special characters in options.title so tags cannot inject into <title> or <h1>.",
    file: "src/playground.tsx",
    from: '    .replaceAll("<", "&lt;")',
    to: '    .replaceAll("<", "<")',
  },
  {
    id: "vdiff-html-csp-hash",
    rule: "buildSpecDiffHtml embeds the exact SHA-256 hash of the inline filter script in script-src CSP.",
    file: "src/diff-report.tsx",
    from: "  const policy = `default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'sha256-${scriptSha256}'; base-uri 'none'; form-action 'none'`;",
    to: "  const policy = `default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'sha256-invalid'; base-uri 'none'; form-action 'none'`;",
  },
  {
    id: "vdiff-html-title-escape",
    rule: "buildSpecDiffHtml escapes HTML special characters in options.title so tags cannot inject into <title>.",
    file: "src/diff-report.tsx",
    from: '    .replaceAll("<", "&lt;")',
    to: '    .replaceAll("<", "<")',
  },
];

const root = resolve(import.meta.dir, "..");

function trackedFiles(): string[] {
  const listed = spawnSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" });
  if (listed.status !== 0) throw new Error(listed.stderr);
  return listed.stdout.split("\0").filter(Boolean);
}

/** A copy of the tracked files that shares node_modules with the repository. */
function scratchCopy(): string {
  const work = join(root, ".work");
  mkdirSync(work, { recursive: true });
  const dir = mkdtempSync(join(work, "mutation-"));
  for (const file of trackedFiles()) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    copyFileSync(join(root, file), join(dir, file));
  }
  symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
  return dir;
}

function main() {
  const prefix = process.argv[2] ?? "";
  const selected = mutants.filter((m) => m.id.startsWith(prefix));
  if (selected.length === 0) throw new Error(`no mutant matches ${prefix}`);
  const dir = scratchCopy();
  const survived: Mutant[] = [];
  try {
    // A broken scratch environment must not count as detection.
    const testArgs = ["test", "--path-ignore-patterns", "**/mutation.test.ts", "./test"];
    const baseline = spawnSync("bun", testArgs, { cwd: dir, encoding: "utf8" });
    if (baseline.status !== 0) throw new Error("Mutation baseline failed:\n" + baseline.stderr);
    for (const mutant of selected) {
      const path = join(dir, mutant.file);
      const original = readFileSync(path, "utf8");
      const count = original.split(mutant.from).length - 1;
      if (count !== 1) throw new Error(`${mutant.id}: expected one match in ${mutant.file}, found ${count}`);
      writeFileSync(path, original.replace(mutant.from, mutant.to));
      try {
        // The fixture-integrity test checks the unmodified source and would kill every mutant.
        // Expected failures can print entire rendered documents. Only the exit status is used.
        const run = spawnSync("bun", testArgs, { cwd: dir, stdio: "ignore" });
        if (run.error || run.status === null) throw run.error ?? new Error("Mutation test process interrupted");
        const caught = run.status !== 0;
        console.log(`${caught ? "caught  " : "SURVIVED"} ${mutant.id}: ${mutant.rule}`);
        if (!caught) survived.push(mutant);
      } finally {
        writeFileSync(path, original);
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  console.log(`${selected.length - survived.length}/${selected.length} mutants caught`);
  if (survived.length > 0) process.exit(1);
}

if (import.meta.main) main();
