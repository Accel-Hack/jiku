import { describe, expect, test } from "bun:test";
import { diffJikuAst, parseJikuCore } from "@jiku-lang/jiku/core";
import { type BlockOf, parseScreenLayoutAreas } from "@jiku-lang/jiku/document";
import {
  computeScreenLayoutFieldNumbering,
  resolveDocumentFieldNumbering,
} from "@jiku-lang/jiku/field-numbering";
import { collectSpecLintWarnings } from "@jiku-lang/jiku/lint";
import { renderSpecMarkdown } from "@jiku-lang/jiku/markdown";
import { mergeSpecDocuments } from "@jiku-lang/jiku/merge";
import { DocumentView } from "@jiku-lang/jiku/renderer";
import {
  formatSpecJiku,
  parseSpecJiku,
  validateSpecJiku,
} from "@jiku-lang/jiku/spec-blocks";
import { blockAnchors } from "@jiku-lang/jiku/spec-link";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const resources = {
  imageSource: (asset: string) => `assets/${asset}`,
  linkTarget: (href: string) => href,
};

describe("parseScreenLayoutAreas", () => {
  test("parses valid rectangular grids with empty '.' cells", () => {
    const parsed = parseScreenLayoutAreas([
      "header header header",
      "main main aside",
      "main main .",
      "footer footer footer",
    ]);
    expect(parsed).not.toBeNull();
    expect(parsed!.colCount).toBe(3);
    expect([...parsed!.regionIds].sort()).toEqual([
      "aside",
      "footer",
      "header",
      "main",
    ]);
    expect(parsed!.rects.get("main")).toEqual({
      rowStart: 2,
      rowEnd: 4,
      colStart: 1,
      colEnd: 3,
    });
  });

  test("rejects empty, ragged, all-dot, invalid-token, and non-rectangular grids", () => {
    expect(parseScreenLayoutAreas([])).toBeNull();
    expect(parseScreenLayoutAreas(["   "])).toBeNull();
    expect(parseScreenLayoutAreas([". ."])).toBeNull();
    expect(parseScreenLayoutAreas(["a b", "a"])).toBeNull();
    expect(parseScreenLayoutAreas(["1bad"])).toBeNull();
    // L-shaped region
    expect(parseScreenLayoutAreas(["a a", "a b"])).toBeNull();
    // Disconnected duplicate region
    expect(parseScreenLayoutAreas(["a b a"])).toBeNull();
    // > 12 columns
    expect(
      parseScreenLayoutAreas([Array.from({ length: 13 }, () => "a").join(" ")]),
    ).toBeNull();
  });
});

describe("screen_layout schema, lowering, formatting, and numbering", () => {
  test("supports flat numbering, duplicate field_id sharing the same badge, and idempotent formatting", () => {
    const src = readFileSync(
      resolve(import.meta.dir, "../examples/screen-layout.jiku"),
      "utf8",
    );
    const doc = parseSpecJiku(src);
    expect(collectSpecLintWarnings(doc)).toEqual([]);

    const formatted = formatSpecJiku(doc);
    const reparsed = validateSpecJiku(formatted, { allowTbd: false });
    expect(reparsed.valid).toBe(true);
    expect(reparsed.document).toEqual(doc);
    expect(formatSpecJiku(reparsed.document!)).toBe(formatted);

    // AST diff against canonical re-parse is empty.
    const a = parseJikuCore(formatted);
    const b = parseJikuCore(formatSpecJiku(reparsed.document!));
    expect(diffJikuAst(a.ast, b.ast).blockChanges).toEqual([]);

    const numbering = resolveDocumentFieldNumbering(doc.blocks);
    const expensePlan = numbering.byBinderId.get("expense-layout")!;
    // amount appears in both form (#5) and summary (reuses #5).
    expect(expensePlan.labels.get("page_title")).toBe("1");
    expect(expensePlan.labels.get("status")).toBe("2");
    expect(expensePlan.labels.get("expense_date")).toBe("3");
    expect(expensePlan.labels.get("category")).toBe("4");
    expect(expensePlan.labels.get("amount")).toBe("5");
    expect(expensePlan.labels.get("receipt_flag")).toBe("6");
    expect(expensePlan.labels.get("reason")).toBe("7");
    expect(expensePlan.labels.get("approver")).toBe("8");
    expect(expensePlan.labels.get("save_draft")).toBe("9");
    expect(expensePlan.labels.get("submit")).toBe("10");

    // by_region numbering on list-layout
    const listPlan = numbering.byBinderId.get("list-layout")!;
    expect([...listPlan.labels.entries()]).toEqual([
      ["keyword", "1-1"],
      ["filter_status", "1-2"],
      ["col_date", "2-1"],
      ["col_title", "2-2"],
      ["col_amount", "2-3"],
      ["col_state", "2-4"],
    ]);

    // Region anchors are exposed for spec:// references.
    const layoutBlock = doc.blocks.find((blk) => blk.id === "expense-layout")!;
    expect(blockAnchors(layoutBlock)).toEqual([
      "expense-layout",
      "expense-layout.header",
      "expense-layout.form",
      "expense-layout.summary",
      "expense-layout.actions",
    ]);

    // Markdown output includes areas grid and derived labels.
    const md = renderSpecMarkdown(doc);
    expect(md).toContain("header header header");
    expect(md).toContain("[5] 金額 (`amount`)");
    expect(md).toContain("[2-1] 申請日 (`col_date`)");
    expect(md).toContain("span=2");
  });

  test("resolves implicit split_view binding when fields is omitted", () => {
    const doc = parseSpecJiku(`[spec SL-IMPLICIT] "暗黙バインド"
version = 1

[[field_definitions #f]] "項目"
[field #title] "件名" { type = "string", required = true, example = "サンプル" }
[field #submit] "送信" { type = "button", required = true }

[[screen_layout #wire]] "画面"
display.numbering = by_region
areas = ["main", "actions"]

[region #main] "入力" { kind = form }
items = [title]

[region #actions] "操作" { kind = actions, align = end }
items = [title, submit]

[[split_view #sv]] "照合"
left = wire
right = f
display.link_by = field_id
`);
    const layout = doc.blocks[1] as BlockOf<"screen_layout">;
    const fd = doc.blocks[0] as BlockOf<"field_definitions">;
    const plan = computeScreenLayoutFieldNumbering(layout, fd, false);
    // Duplicate placement of title in region 2 reuses 1-1; submit gets 2-1.
    expect([...plan.labels.entries()]).toEqual([
      ["title", "1-1"],
      ["submit", "2-1"],
    ]);
    expect(collectSpecLintWarnings(doc)).toEqual([]);

    const markup = renderToStaticMarkup(
      createElement(DocumentView, { spec: doc, resources }),
    );
    expect(markup).toContain("<jiku-screen-layout");
    expect(markup).toContain('data-numbering="by_region"');
    expect(markup).toContain('data-annot-num="1-1" data-field-id="title"');
    expect(markup).toContain('href="#item:sv:R:f.title"');
  });

  test("renders inline DOM/SVG controls without iframe and shows undefined field placeholder", () => {
    const doc = parseSpecJiku(`[spec SL-RENDER] "描画"
version = 1

[[field_definitions #f]] "項目"
[field #ok] "メール" { type = "email", required = true, example = "a@example.test" }
[field #unused] "未使用" { type = "string", required = false }

[[screen_layout #wire]] "画面"
fields = f
areas = ["main"]

[region #main] "入力" { kind = form, cols = 2 }
items = [ok, ghost]
`);
    expect(
      collectSpecLintWarnings(doc).map((w) => [w.rule, w.targetId]),
    ).toEqual([
      ["undefined_field_id", "ghost"],
      ["unplaced_field_id", "unused"],
    ]);

    const markup = renderToStaticMarkup(
      createElement(DocumentView, { spec: doc, resources }),
    );
    expect(markup).not.toContain("<iframe");
    expect(markup).toContain("a@example.test");
    expect(markup).toContain("is-undefined-field");
    expect(markup).toContain("ghost");
  });

  test("merges concurrent edits to distinct regions and items cleanly via 3-way merge", () => {
    const makeDoc = (mainItems: string, footerNote: string) =>
      parseSpecJiku(`[spec SL-M] "マージ"
version = 1

[[field_definitions #f]] "項目"
[field #a] "A" { type = "string", required = true }
[field #b] "B" { type = "string", required = false }
[field #c] "C" { type = "string", required = false }

[[screen_layout #wire]] "画面"
fields = f
areas = ["main", "footer"]

[region #main] "本体" { kind = form, cols = 2 }
items = [${mainItems}]

[region #footer] "フッター" { kind = footer }
items = [{ field = c, note = "${footerNote}" }]
`);
    const base = makeDoc("a", "v1");
    const proposal = makeDoc("a, b", "v1");
    const current = makeDoc("a", "v2");
    const merged = mergeSpecDocuments(base, proposal, current);
    expect(merged.conflicts).toEqual([]);
    const wire = merged.result.blocks[1] as BlockOf<"screen_layout">;
    const main = wire.regions[0]!;
    const footer = wire.regions[1]!;
    expect(main.kind).toBe("form");
    expect(footer.kind).toBe("footer");
    if (main.kind !== "custom" && footer.kind !== "custom") {
      expect(main.items.map((i) => i.field)).toEqual(["a", "b"]);
      expect(footer.items[0]!.note).toBe("v2");
    }
  });

  test("rejects mismatched area/region IDs and duplicate region IDs", () => {
    const extraRegion = validateSpecJiku(`[spec E1] "E"
version = 1
[[field_definitions #f]] "F"
[field #a] "A" { type = "string", required = true }
[[screen_layout #w]] "W"
fields = f
areas = ["main"]
[region #main] "M" { kind = form }
items = [a]
[region #orphan] "O" { kind = footer }
items = [a]
`);
    expect(extraRegion.valid).toBe(false);

    const missingRegion = validateSpecJiku(`[spec E2] "E"
version = 1
[[field_definitions #f]] "F"
[field #a] "A" { type = "string", required = true }
[[screen_layout #w]] "W"
fields = f
areas = ["main side"]
[region #main] "M" { kind = form }
items = [a]
`);
    expect(missingRegion.valid).toBe(false);

    const unknownSection = validateSpecJiku(`[spec E3] "E"
version = 1
[[field_definitions #f]] "F"
[field #a] "A" { type = "string", required = true }
[[screen_layout #w]] "W"
fields = f
areas = ["main"]
[section #main] "M" { kind = form }
items = [a]
`);
    expect(unknownSection.valid).toBe(false);
    expect(unknownSection.diagnostics.map((d) => d.code)).toContain(
      "JIKU_UNKNOWN_SECTION",
    );
  });

  test("renders regions as div[role=region] without nested section[id] elements", () => {
    const doc = parseSpecJiku(`[spec SL-SEC] "セクション構造"
version = 1
[[field_definitions #f]] "F"
[field #a] "A" { type = "string", required = true }
[field #b] "B" { type = "string", required = false }
[[screen_layout #wire]] "W"
fields = f
areas = ["top", "body", "slot"]
[region #top] "上部" { kind = header }
items = [a]
[region #body] "本体" { kind = form }
items = [b]
[region #slot] "自由枠" { kind = custom }
source = "<div data-field-id=\\"a\\">x</div>"
`);
    const markup = renderToStaticMarkup(
      createElement(DocumentView, { spec: doc, resources }),
    );
    const sectionIds = [...markup.matchAll(/<section\b[^>]*\bid="([^"]+)"/g)].map(
      (m) => m[1],
    );
    expect(sectionIds).toEqual(["f", "wire"]);
    expect(markup).toContain('<div id="wire.top" role="region"');
    expect(markup).toContain('<div id="wire.body" role="region"');
    expect(markup).toContain('<div id="wire.slot" role="region"');
  });

  test("numbers flat and by_region in visual (rowStart, colStart) areas order regardless of region declaration order", () => {
    const makeDoc = (numbering: "flat" | "by_region") =>
      parseSpecJiku(`[spec SL-VIS] "視覚順採番"
version = 1
[[field_definitions #f]] "F"
[field #m] "メイン項目" { type = "string", required = true }
[field #s] "サイド項目" { type = "string", required = true }
[[screen_layout #wire]] "W"
display.numbering = ${numbering}
fields = f
areas = ["side main"]
[region #main] "メイン" { kind = form }
items = [m]
[region #side] "サイド" { kind = sidebar }
items = [s]
`);
    const byRegionDoc = makeDoc("by_region");
    const byRegionPlan = resolveDocumentFieldNumbering(
      byRegionDoc.blocks,
    ).byBinderId.get("wire")!;
    expect(byRegionPlan.regionNumbers?.get("side")).toBe(1);
    expect(byRegionPlan.regionNumbers?.get("main")).toBe(2);
    expect([...byRegionPlan.labels.entries()]).toEqual([
      ["s", "1-1"],
      ["m", "2-1"],
    ]);

    const md = renderSpecMarkdown(byRegionDoc);
    expect(md.indexOf("1. サイド")).toBeGreaterThan(-1);
    expect(md.indexOf("2. メイン")).toBeGreaterThan(md.indexOf("1. サイド"));

    const markup = renderToStaticMarkup(
      createElement(DocumentView, { spec: byRegionDoc, resources }),
    );
    expect(markup.indexOf('data-region-id="side"')).toBeLessThan(
      markup.indexOf('data-region-id="main"'),
    );

    const flatDoc = makeDoc("flat");
    const flatPlan = resolveDocumentFieldNumbering(
      flatDoc.blocks,
    ).byBinderId.get("wire")!;
    expect([...flatPlan.labels.entries()]).toEqual([
      ["s", "1"],
      ["m", "2"],
    ]);
  });

  test("rejects CSS reserved grid/global keywords as area IDs", () => {
    for (const kw of [
      "auto",
      "AUTO",
      "span",
      "inherit",
      "initial",
      "unset",
      "revert",
      "revert-layer",
      "default",
      "none",
    ]) {
      expect(parseScreenLayoutAreas([kw])).toBeNull();
    }
  });

  test("enforces single notation by rejecting direct regions property and bare { field = id } objects", () => {
    const directRegions = validateSpecJiku(`[spec SN-1] "SN"
version = 1
[[field_definitions #f]] "F"
[field #a] "A" { type = "string", required = true }
[[screen_layout #w]] "W"
fields = f
areas = ["main"]
regions = [{ id = main, title = "M", kind = form, items = [a] }]
`);
    expect(directRegions.valid).toBe(false);
    expect(directRegions.diagnostics.map((d) => d.code)).toContain(
      "JIKU_SCREEN_LAYOUT_REGIONS_PROPERTY",
    );

    const bareObject = validateSpecJiku(`[spec SN-2] "SN"
version = 1
[[field_definitions #f]] "F"
[field #a] "A" { type = "string", required = true }
[[screen_layout #w]] "W"
fields = f
areas = ["main"]
[region #main] "M" { kind = form }
items = [{ field = a }]
`);
    expect(bareObject.valid).toBe(false);
    expect(bareObject.diagnostics.map((d) => d.code)).toContain(
      "JIKU_INVALID_TYPE",
    );
  });

  test("supports kind = custom HTML slot with unified by_region numbering in example", () => {
    const source = readFileSync(
      resolve(import.meta.dir, "../examples/screen-layout.jiku"),
      "utf8",
    );
    const doc = parseSpecJiku(source);
    const numbering = resolveDocumentFieldNumbering(doc.blocks);
    const plan = numbering.byBinderId.get("reserve-layout");
    expect(plan).toBeDefined();
    expect(plan!.undefinedFieldIds).toEqual([]);
    expect(plan!.unplacedFieldIds).toEqual([]);
    expect(plan!.labels.get("room_name")).toBe("1-1");
    expect(plan!.labels.get("reserve_date")).toBe("2-1");
    expect(plan!.labels.get("time_slot")).toBe("2-2");
    expect(plan!.labels.get("reserve_submit")).toBe("3-1");

    const layout = doc.blocks.find(
      (b): b is BlockOf<"screen_layout"> =>
        b.type === "screen_layout" && b.id === "reserve-layout",
    )!;
    expect(blockAnchors(layout)).toEqual([
      "reserve-layout",
      "reserve-layout.sidebar",
      "reserve-layout.calendar",
      "reserve-layout.actions",
    ]);

    const markup = renderToStaticMarkup(
      createElement(DocumentView, { spec: doc, resources }),
    );
    expect(markup).toContain("is-kind-custom");
    expect(markup).toContain("screen-layout-custom-iframe");
    expect(markup).toContain('sandbox=""');
    expect(markup).toContain("height:160px");
    expect(markup).toContain("jiku-field-badge");
    expect(markup).toContain("html-mock-fields is-slot");
    expect(markup).toContain('data-annot-num="2-1"');
    expect(markup).toContain('href="#reserve-fields.time_slot"');

    const md = renderSpecMarkdown(doc);
    expect(md).toContain("2-1");
    expect(md).toContain("160px");
    expect(md).toContain("```html");
    expect(md).toContain('data-field-id="reserve_date"');

    const formatted = formatSpecJiku(doc);
    expect(formatted).toContain("display.height = 160");
    expect(parseSpecJiku(formatted)).toEqual(doc);
    expect(formatSpecJiku(parseSpecJiku(formatted))).toBe(formatted);
    const astDiff = diffJikuAst(
      parseJikuCore(source).ast!,
      parseJikuCore(formatted).ast!,
    );
    expect(astDiff.blockChanges).toEqual([]);
  });

  test("shares first-assigned number for duplicate field_id across standard and custom regions and renders undefined chip", () => {
    const doc = parseSpecJiku(`[spec SL-C1] "重複と未定義"
version = 1

[[field_definitions #f]] "項目"
[field #a] "項目A" { type = "string", required = true }
[field #b] "項目B" { type = "string", required = false }
[field #unused] "未使用" { type = "string", required = false }

[[screen_layout #wire]] "画面"
fields = f
areas = ["main slot"]

[region #main] "標準" { kind = form }
items = [a]

[region #slot] "自由枠" { kind = custom }
source = """html
<div data-field-id="a">再掲</div>
<input data-field-id="b">
<span data-field-id="ghost">不明</span>
"""
`);
    const fields = doc.blocks[0] as BlockOf<"field_definitions">;
    const wire = doc.blocks[1] as BlockOf<"screen_layout">;
    const plan = computeScreenLayoutFieldNumbering(wire, fields, true);
    expect(plan.labels.get("a")).toBe("1");
    expect(plan.labels.get("b")).toBe("2");
    expect(plan.undefinedFieldIds).toEqual(["ghost"]);
    expect(plan.unplacedFieldIds).toEqual(["unused"]);

    const warnings = collectSpecLintWarnings(doc);
    expect(
      warnings.map((w) => [w.rule, w.blockId, w.targetId]),
    ).toEqual([
      ["undefined_field_id", "wire", "ghost"],
      ["unplaced_field_id", "wire", "unused"],
    ]);

    const markup = renderToStaticMarkup(
      createElement(DocumentView, { spec: doc, resources }),
    );
    expect(markup).toContain("html-mock-field-chip is-undefined-field");
    expect(markup).toContain('data-field-id="ghost"');
    expect(markup).toContain("未定義");
  });

  test("merges concurrent edits across standard and custom regions via 3-way merge", () => {
    const makeDoc = (items: string, htmlBody: string, height: number) =>
      parseSpecJiku(`[spec SL-CM] "マージ"
version = 1

[[field_definitions #f]] "項目"
[field #a] "A" { type = "string", required = true }
[field #b] "B" { type = "string", required = false }
[field #c] "C" { type = "string", required = false }

[[screen_layout #wire]] "画面"
fields = f
areas = ["side slot"]

[region #side] "条件" { kind = sidebar }
items = [${items}]

[region #slot] "自由枠" { kind = custom }
display.height = ${height}
source = """html
${htmlBody}
"""
`);
    const base = makeDoc("a", '<div data-field-id="c">v1</div>', 120);
    const proposal = makeDoc("a, b", '<div data-field-id="c">v1</div>', 120);
    const current = makeDoc("a", '<div data-field-id="c">v2</div>', 200);
    const merged = mergeSpecDocuments(base, proposal, current);
    expect(merged.conflicts).toEqual([]);
    const wire = merged.result.blocks[1] as BlockOf<"screen_layout">;
    const side = wire.regions[0]!;
    const slot = wire.regions[1]!;
    expect(side.kind).toBe("sidebar");
    expect(slot.kind).toBe("custom");
    if (side.kind !== "custom") {
      expect(side.items.map((i) => i.field)).toEqual(["a", "b"]);
    }
    if (slot.kind === "custom") {
      expect(slot.display?.height).toBe(200);
      expect(slot.source).toContain("v2");
    }
  });

  test("reports precise variant error paths for invalid custom and standard regions", () => {
    const cases: Array<{ regionBody: string; expectedPath: string }> = [
      {
        regionBody: `[region #s] "S" { kind = custom }\nsource = "<meta http-equiv=\\"refresh\\"><div data-field-id=\\"a\\">A</div>"`,
        expectedPath: "blocks.1.regions.0.source",
      },
      {
        regionBody: `[region #s] "S" { kind = custom }\nsource = "<base href=\\"https://example.test/\\"><div data-field-id=\\"a\\">A</div>"`,
        expectedPath: "blocks.1.regions.0.source",
      },
      {
        regionBody: `[region #s] "S" { kind = custom }`,
        expectedPath: "blocks.1.regions.0.source",
      },
      {
        regionBody: `[region #s] "S" { kind = custom }\nsource = "<div data-field-id=\\"a\\">A</div>"\nitems = [a]`,
        expectedPath: "blocks.1.regions.0.items",
      },
      {
        regionBody: `[region #s] "S" { kind = custom, cols = 2 }\nsource = "<div data-field-id=\\"a\\">A</div>"`,
        expectedPath: "blocks.1.regions.0.cols",
      },
      {
        regionBody: `[region #s] "S" { kind = custom, align = center }\nsource = "<div data-field-id=\\"a\\">A</div>"`,
        expectedPath: "blocks.1.regions.0.align",
      },
      {
        regionBody: `[region #s] "S" { kind = custom, height = 160 }\nsource = "<div>bare</div>"`,
        expectedPath: "blocks.1.regions.0.height",
      },
      {
        regionBody: `[region #s] "S" { kind = form }\nitems = [a]\nsource = "<div>no</div>"`,
        expectedPath: "blocks.1.regions.0.source",
      },
      {
        regionBody: `[region #s] "S" { kind = form }`,
        expectedPath: "blocks.1.regions.0.items",
      },
      {
        regionBody: `[region #s] "S" { kind = foo }\nitems = [a]`,
        expectedPath: "blocks.1.regions.0.kind",
      },
      {
        regionBody: `[region #s] "S" { kind = custom }\ndisplay.height = 39\nsource = "<div>short</div>"`,
        expectedPath: "blocks.1.regions.0.display.height",
      },
      {
        regionBody: `[region #s] "S" { kind = custom }\ndisplay.height = 2001\nsource = "<div>tall</div>"`,
        expectedPath: "blocks.1.regions.0.display.height",
      },
      {
        regionBody: `[region #s] "S" { kind = custom }\ndisplay.height = 100.5\nsource = "<div>float</div>"`,
        expectedPath: "blocks.1.regions.0.display.height",
      },
    ];
    for (const { regionBody, expectedPath } of cases) {
      const res = validateSpecJiku(`[spec EC] "EC"
version = 1
[[field_definitions #f]] "F"
[field #a] "A" { type = "string", required = true }
[[screen_layout #w]] "W"
fields = f
areas = ["s"]
${regionBody}
`);
      expect(res.valid).toBe(false);
      const schemaErrors = res.diagnostics.filter(
        (d) => d.code === "JIKU_SCHEMA_INVALID",
      );
      expect(schemaErrors.map((d) => d.path)).toContain(expectedPath);
    }
  });

  test("upgrades quote/markdown fences for delimiter collisions and preserves SVG inside custom slots", () => {
    const htmlWithDelimiters = [
      '<svg><g data-field-id="a"><circle r="5"/></g></svg>',
      '"""',
      "```",
    ].join("\n");
    const doc = parseSpecJiku(`[spec SL-EDGE] "境界"
version = 1
[[field_definitions #f]] "F"
[field #a] "A" { type = "string", required = true }
[[screen_layout #w]] "W"
fields = f
areas = ["slot"]
[region #slot] "自由枠" { kind = custom }
source = """"html
${htmlWithDelimiters}
""""
`);
    const formatted = formatSpecJiku(doc);
    expect(formatted).toContain('""""html');
    expect(parseSpecJiku(formatted)).toEqual(doc);

    const md = renderSpecMarkdown(doc);
    expect(md).toContain("````html");

    const markup = renderToStaticMarkup(
      createElement(DocumentView, { spec: doc, resources }),
    );
    const match = markup.match(/srcDoc="([^"]*)"|srcdoc="([^"]*)"/i);
    const decoded = (match?.[1] ?? match?.[2] ?? "")
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&");
    expect(decoded).toContain(
      '</span><svg><g data-field-id="a"><circle r="5"/></g></svg>',
    );
  });
});
