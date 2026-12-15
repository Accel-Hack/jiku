import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import * as v from "valibot";
import * as baseBlocks from "@jiku-lang/jiku/base-blocks";
import * as patterns from "@jiku-lang/jiku/patterns";
import {
  diagramStyleMeta,
  diagramStyleSchema,
  diagramStyles,
  isDiagramStyle,
} from "@jiku-lang/jiku/diagram-style";
import {
  isKnownSpecBlockType,
  listSpecBlockTypeSummaries,
  specBlockTypes,
} from "@jiku-lang/jiku/document-json-schema";
import { inspectMarkdownImages } from "@jiku-lang/jiku/markdown-images";
import { hasAsciiWordBoundary } from "@jiku-lang/jiku/glossary-text";
import {
  applySpecPatch,
  countBlockTextOccurrences,
  hasSpecPatchChanges,
} from "@jiku-lang/jiku/patch";
import { lookupAvoidNote } from "@jiku-lang/jiku/presentation";
import {
  collectSpecReferencesByBlock,
  specReferences,
} from "@jiku-lang/jiku/references";
import { formatBlockItemTitle, referenceTitle } from "@jiku-lang/jiku/spec-link";
import { isDocStatus } from "@jiku-lang/jiku/spec-metadata";
import { parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { listBlocks } from "@jiku-lang/jiku/tools/block";
import { JikuLoader, type JikuLoaderProps, TextArea } from "@jiku-lang/jiku/ui";

// Public entry points that this repository itself does not call. Each test
// pins the behavior that downstream packages rely on.

test("the patterns entry point still exports schemas moved to the base pack", () => {
  const kind: patterns.ChecklistKind = "verify";
  expect(patterns.checklistKinds).toContain(kind);
  expect(patterns.checklistKinds).toBe(baseBlocks.checklistKinds);
  expect(patterns.checklist).toBe(baseBlocks.checklist);
  expect(patterns.codeTabs).toBe(baseBlocks.codeTabs);
  expect(patterns.compare).toBe(baseBlocks.compare);
});

const page = parseSpecJiku(`[spec API-1] "公開 API"
version = 1

[[markdown #intro]] "はじめに"
body = """markdown
[別ページ](spec://OTHER-1#rules) と [自分](spec://API-1#reqs.r1)
"""

[[requirements #reqs]] "要件"

[req #r1]
goal = "ログインできる"
priority = must
`);

test("diagram styles: list, schema, guard and metadata agree", () => {
  expect(diagramStyles.length).toBeGreaterThan(0);
  for (const style of diagramStyles) {
    expect(isDiagramStyle(style)).toBe(true);
    expect(v.is(diagramStyleSchema, style)).toBe(true);
    expect(diagramStyleMeta[style].id).toBe(style);
  }
  expect(isDiagramStyle("no-such-style")).toBe(false);
  expect(isDiagramStyle(1)).toBe(false);
});

test("block types: guard and summaries cover the 40 standard types", () => {
  expect(specBlockTypes).toHaveLength(40);
  expect(isKnownSpecBlockType("markdown")).toBe(true);
  expect(isKnownSpecBlockType("x-acme.gantt")).toBe(false);
  const summaries = listSpecBlockTypeSummaries();
  expect(summaries.map((s) => s.type)).toEqual([...specBlockTypes]);
  expect(summaries.every((s) => s.label.length > 0)).toBe(true);
});

test("patch: apply metadata and block ops, count text, detect empty patches", () => {
  expect(hasSpecPatchChanges({})).toBe(false);
  expect(hasSpecPatchChanges({ block_ops: [] })).toBe(false);
  expect(hasSpecPatchChanges({ lang: "ja" })).toBe(true);
  const next = applySpecPatch(page, {
    lang: "ja",
    block_ops: [
      { op: "replace_text", block_id: "intro", old: "別ページ", new: "他のページ" },
    ],
  });
  expect(next.lang).toBe("ja");
  expect(countBlockTextOccurrences(next.blocks[0], "他のページ")).toBe(1);
  expect(countBlockTextOccurrences(next.blocks[0], "")).toBe(0);
  expect(applySpecPatch(next, { lang: null }).lang).toBeUndefined();
  expect(() => applySpecPatch(page, {})).toThrow();
});

test("references: hrefs and per-block references", () => {
  expect(specReferences(page)).toEqual([
    "spec://OTHER-1#rules",
    "spec://API-1#reqs.r1",
  ]);
  expect(
    collectSpecReferencesByBlock(page).map((r) => [r.blockId, r.reference.key]),
  ).toEqual([
    ["intro", "OTHER-1"],
    ["intro", "API-1"],
  ]);
});

test("spec links: item titles resolve through block anchors", () => {
  expect(formatBlockItemTitle("要件", "ログインできる")).toBe("要件 / ログインできる");
  expect(referenceTitle(page, "reqs")).toBe("要件");
  expect(referenceTitle(page, "reqs.r1")).toContain("要件 / ");
  expect(referenceTitle(page, "missing")).toBeUndefined();
});

test("small guards and helpers", () => {
  expect(isDocStatus("active")).toBe(true);
  expect(isDocStatus("finished")).toBe(false);
  expect(lookupAvoidNote({ 顧客: "利用者と書く" }, "顧客")).toBe("利用者と書く");
  expect(lookupAvoidNote({ 顧客: "利用者と書く" }, "toString")).toBeUndefined();
  expect(lookupAvoidNote(undefined, "顧客")).toBeUndefined();
  expect(hasAsciiWordBoundary("use API now", 4, 7, "API")).toBe(true);
  expect(hasAsciiWordBoundary("useAPInow", 3, 6, "API")).toBe(false);
});

test("inspectMarkdownImages collects asset images and reports bad ones", () => {
  expect(inspectMarkdownImages("本文だけ")).toEqual({ assets: [], issues: [] });
  const ok = inspectMarkdownImages("![画面](asset:ui.png)");
  expect(ok.assets).toEqual(["ui.png"]);
  expect(ok.issues).toEqual([]);
  expect(inspectMarkdownImages("![外部](https://example.com/a.png)").issues.length).toBe(1);
});

test("TextArea renders a textarea marked as a UI input", () => {
  expect(renderToStaticMarkup(<TextArea defaultValue="x" />)).toBe(
    '<textarea data-ui-input="">x</textarea>',
  );
});

test("JikuLoader renders full and inline Axis & Brackets variants with accessible attributes and unique gradient IDs", () => {
  const fullProps: JikuLoaderProps = {
    variant: "full",
    size: 84,
    label: "Jiku を読み込み中...",
    phases: ["文章", "判定表", "状態遷移"],
  };
  const both = renderToStaticMarkup(
    <div>
      <JikuLoader {...fullProps} />
      <JikuLoader variant="full" ariaLabel="Loading spec" />
    </div>,
  );
  expect(both).toContain('data-ui-loader="full"');
  expect(both).toContain('role="status"');
  expect(both).toContain('aria-live="polite"');
  expect(both).toContain('width="84"');
  expect(both).toContain("Jiku を読み込み中...");
  expect(both).toContain("jiku-loader-phase-1");
  expect(both).toContain("状態遷移");
  expect(both).toContain('aria-label="Loading spec"');

  const gradIds = [...both.matchAll(/id="(jiku-loader-spine-[^"]+)"/g)].map(
    (m) => m[1],
  );
  expect(gradIds).toHaveLength(2);
  expect(gradIds[0]).not.toBe(gradIds[1]);

  const inline = renderToStaticMarkup(
    <JikuLoader variant="inline" size={14} label="解析中" />,
  );
  expect(inline).toContain('data-ui-loader="inline"');
  expect(inline).toContain('width="14"');
  expect(inline).toContain("jiku-loader-mini-core");
  expect(inline).toContain("解析中");
  expect(inline).not.toContain("aria-label=");

  const hidden = renderToStaticMarkup(
    <JikuLoader variant="inline" aria-hidden="true" />,
  );
  expect(hidden).not.toContain('role="status"');
  expect(hidden).not.toContain("aria-live=");
});

let dir = "";
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "jiku-public-api-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

test("listBlocks outlines the blocks of a page file", async () => {
  const file = join(dir, "API-1.jiku");
  await writeFile(
    file,
    '[spec API-1] "公開 API"\nversion = 1\n\n[[markdown #intro]] "はじめに"\nbody = "x"\n',
  );
  const outline = await listBlocks(file);
  expect(outline.map((entry) => entry.id)).toEqual(["intro"]);
});
