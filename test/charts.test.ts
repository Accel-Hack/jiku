import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { collectSpecReferences } from "@jiku-lang/jiku/references";
import { collectSpecLintWarnings } from "@jiku-lang/jiku/lint";
import { mergeSpecDocuments } from "@jiku-lang/jiku/merge";
import { formatJikuInput, formatSpecJiku, parseSpecJiku, validateSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { renderCharts } from "@jiku-lang/jiku/visual";
import { formatJikuWasm, renderSvgWasm, validateJikuWasm } from "@jiku-lang/jiku/wasm";
import { lintSources } from "@jiku-lang/jiku/tools/lint";
import { buildWorkspaceIndex } from "../src/tools/lsp-intelligence";
import { JikuMcpServer } from "../src/tools/mcp";
import { compare } from "../editors/chrome/report";

const example = readFileSync(new URL("../examples/charts.jiku", import.meta.url), "utf8");
const source = `[spec DEMO] "Charts"
version = 1

[[x-chart #plot]] "Output"
type = bar
source = &DEMO#data
series = ["Count"]

[[x-sample #data]] "Input"
columns = ["Month", "Count", "Net"]
rows = [["Mar", 3, -2.5], ["Apr", 0, 4]]
`;

function plot(input: string) {
  return renderCharts(parseSpecJiku(input)).get("plot")!;
}

test("x-chart stays an opaque extension in the language, references, lint, formatting and merge", () => {
  const broken = source.replace("&DEMO#data", "&OTHER#missing");
  const result = validateSpecJiku(broken);
  expect(result.valid).toBe(true);
  expect(result.diagnostics.map(d => d.code)).toEqual(["JIKU_EXTENSION_BLOCK", "JIKU_EXTENSION_BLOCK"]);
  const doc = result.document!;
  expect(result.references).toEqual([]);
  expect(collectSpecReferences(doc)).toEqual([]);
  expect(collectSpecLintWarnings(doc)).toEqual([]);
  expect(parseSpecJiku(formatSpecJiku(doc))).toEqual(doc);
  expect(renderCharts(doc).get("plot")?.error).toContain("this page");
  const resultMerge = mergeSpecDocuments(parseSpecJiku(source), doc, parseSpecJiku(source.replace("bar", "pie")));
  expect(resultMerge.conflicts).toEqual([{ kind: "block", blockId: "plot" }]);
});

test("formatters agree on canonical extension strings, comments and local references", () => {
  expect(formatJikuInput(example)).toBe(example);
  const literal = example.replaceAll('"spec://DELIVERY#rates"', "&#rates").replace('"bar"', "bar");
  expect(formatJikuInput(literal)).toBe(example);
  expect(formatJikuWasm(literal).formatted).toBe(example);
  expect(renderSvgWasm(literal)).toEqual(renderSvgWasm(example));
  expect(renderCharts(parseSpecJiku(literal))).toEqual(renderCharts(parseSpecJiku(example)));
  const annotated = literal.replace("type = bar", "type = bar // keep this note");
  const once = formatJikuInput(annotated);
  expect(once.match(/keep this note/g)).toHaveLength(1);
  expect(formatJikuWasm(annotated).formatted).toBe(once);
  expect(formatJikuInput(once)).toBe(once);
  const md = ["# Notes", "", "```jiku", literal.trimEnd(), "```", "After", ""].join("\n");
  const formatted = formatJikuInput(md, { filePath: "charges.md" });
  expect(formatted).toBe(md.replace(literal, example));
  expect(formatJikuInput(formatted, { filePath: "charges.md" })).toBe(formatted);
});

test("lint and editor references ignore extension values before and after fmt", () => {
  const raw = source.replace("&DEMO#data", "&DEMO#absent") +
    '\n[note #item] "Note"\ntarget = { refs = [&OTHER#absent] }\n';
  for (const text of [raw, formatJikuInput(raw)]) {
    const page = validateSpecJiku(text);
    expect(page.references).toEqual([]);
    const lint = lintSources([{ file: "demo.jiku", source: text }]);
    expect(lint.errors).toEqual([]);
    expect(lint.diagnostics.map(d => [d.severity, d.code, d.span?.start.line])).toEqual([
      ["warning", "JIKU_EXTENSION_BLOCK", 4], ["warning", "JIKU_EXTENSION_BLOCK", 9],
    ]);
    const workspace = buildWorkspaceIndex([{ uri: "file:///demo.jiku", path: "demo.jiku", text }]);
    expect(workspace.allReferences).toEqual([]);
    expect(plot(text).error).toContain("absent");
  }
});

test("preserve unknown settings and typed sections instead of silently dropping them", () => {
  for (const extra of ['colour = "purple"', '[note #n] "Note"\ntext = "show me"']) {
    const text = source.replace('series = ["Count"]', 'series = ["Count"]\n' + extra);
    expect(validateSpecJiku(text).valid).toBe(true);
    expect(validateJikuWasm(text).valid).toBe(true);
    expect(plot(text).error).toContain("Unsupported chart settings");
    expect(renderSvgWasm(text)).toEqual([]);
  }
  const invalid = source.replace("type = bar", "type = bar\n| 1 |");
  expect(validateSpecJiku(invalid).valid).toBe(false);
  expect(validateJikuWasm(invalid).diagnostics.some(d => d.code === "JIKU_UNEXPECTED_STATEMENT")).toBe(true);
  expect(formatJikuWasm(invalid).ok).toBe(false);
});

test("unresolved labels and missing charts never produce a successful partial MCP export", () => {
  const server = new JikuMcpServer();
  for (const text of [example.replace('type = "bar"', 'type = "bar"\nlabel = ? "pick one"'),
    example.replace("DELIVERY#rates", "DELIVERY#absent")]) {
    const reply = server.handleMessage({
      jsonrpc: "2.0", id: 4, method: "tools/call",
      params: { name: "jiku_render_svg", arguments: { source: text } },
    }) as { result: { isError: boolean } };
    expect(reply.result.isError).toBe(true);
    expect(renderSvgWasm(text).some(s => s.block_id === "prices")).toBe(false);
  }
});

test("one decision table drives three charts in the visual API and direct Rust/WASM SVG export", () => {
  const doc = parseSpecJiku(example);
  const snapshot = structuredClone(doc);
  const charts = renderCharts(doc);
  const exports = renderSvgWasm(example);
  expect(exports.map(item => item.block_id)).toEqual(["rates", "prices", "days", "share"]);
  for (const item of exports.slice(1)) {
    expect(charts.get(item.block_id)?.svg).toEqual(item.svg);
    expect(item.svg).toContain("spec://DELIVERY#rates");
  }
  expect(charts.get("prices")?.svg).toContain("1,750");
  expect(charts.get("days")?.svg).toContain("<polyline");
  expect(charts.get("share")?.svg).toContain("38.8%");
  expect(doc).toEqual(snapshot);
  const changed = renderCharts(parseSpecJiku(example.replace('"480"', '"440"').replace('"1" |', '"2" |')));
  for (const [key, chart] of charts) expect(changed.get(key)?.svg).not.toEqual(chart.svg);
});

test("forward references, label choice, negative decimals, zero, single wedge and dark mode", () => {
  const bar = plot(source.replace('["Count"]', '["Net", "Count"]')).svg!;
  expect(bar).toContain("Mar: Net -2.5, Count 3");
  expect(bar.indexOf("Mar")).toBeLessThan(bar.indexOf("Apr"));
  expect(plot(source.replace("bar", "pie")).svg).toContain("100.0%");
  const line = source.replace("bar", 'line\nlabel = "Month"').replace("3, -2.5", "0, -2.5");
  const dark = renderCharts(parseSpecJiku(line), { theme: "dark" }).get("plot")!.svg!;
  expect(dark).toContain("<polyline");
  expect(dark).not.toMatch(/NaN|Infinity/);
  expect(dark).not.toEqual(plot(line).svg);
});

test("reject invalid references, shapes, missing cells and meaningless pies without producing partial plots", () => {
  for (const invalid of [
    source.replace("bar", "doughnut"),
    source.replace("&DEMO#data", "&DEMO#plot"),
    source.replace("&DEMO#data", "&DEMO#absent"),
    source.replace("&DEMO#data", '"https://example.org"'),
    source.replace('["Count"]', "[]"),
    source.replace('["Count"]', '["Count", "Count"]'),
    source.replace('["Count"]', '["Missing"]'),
    source.replace('"Net"', '"Count"'),
    source.replace('3, -2.5', '3'),
    ...['"NaN"', '"Infinity"', '"1e-1000"', '""', '"2 USD"', 'false'].map(v => source.replace("3, -2.5", v + ", -2.5")),
    source.replace("bar", "pie").replace('["Count"]', '["Count", "Net"]'),
    source.replace("bar", "pie").replace('["Count"]', '["Net"]'),
    source.replace("bar", "pie").replace("3, -2.5", "0, -2.5"),
  ]) {
    const chart = plot(invalid);
    expect(chart.svg).toBeUndefined();
    expect(chart.error).toBeTruthy();
  }
});

test("untrusted titles, series and labels are text, never active SVG content", () => {
  const hostile = source.replace("Output", "<script>alert(1)</script>")
    .replace("Mar", "<foreignObject>").replaceAll("Count", "<image>&");
  const svg = plot(hostile).svg!;
  expect(svg).toContain("&lt;script&gt;");
  expect(svg).toContain("&lt;image&gt;&amp;");
  expect(svg).not.toMatch(/<script|<image|<foreignObject|href=/);
});

test("report adapters keep source order, omit totals and retain units", () => {
  const input = source.split("[[x-sample")[0]!.replace("Count", "件数");
  for (const [type, rows] of [
    ["divisions", '"西" = [9]\n"東" = [5]\n"対象期間" = ["01", "02"]'],
    ["engineers", '"担当別" = { "西" = [9], "東" = [5] }'],
  ]) {
    const svg = plot(input + `[[x-ah.${type} #data]] "区分"
"単位" = "件"
"列" = ["件数"]
${rows}
"合計" = [14]
`).svg!;
    expect(svg).toContain("西: 件数 9. 東: 件数 5");
    expect(svg).toContain("spec://DEMO#data · 件");
    expect(svg).not.toContain("合計");
  }
});

test("Chrome PR uses full revisions and shows dependent charts without counting semantic edits", () => {
  const diff = (after: string) => compare({ file: "chart.jiku", before: example, after }, { theme: "light", locale: "ja" });
  const data = diff(example.replace('"480"', '"440"'));
  expect(Object.keys(data.report!.changes)).toEqual(["rates"]);
  expect(data.diagrams.prices).toContain("440");
  const onlyChart = diff(example.replace('type = "bar"', 'type = "line"'));
  expect(onlyChart.diagrams.prices).toContain("<polyline");
  const removed = diff(example.split("[[x-chart")[0]!);
  expect(removed.diagrams.share).toContain("38.8%");
});

test("show rendering-only PR changes without adding semantic edits", () => {
  const before = source.replace("&DEMO#data", '"spec://DEMO#data"');
  const compareFile = (a: string, b: string) =>
    compare({ file: "report.jiku", before: a, after: b }, { theme: "light", locale: "ja" });
  const broken = compareFile(before, before.replace("spec DEMO", "spec NEXT"));
  expect(broken.messages.join(" ")).toContain("#plot");
  expect(broken.document?.blocks.map(b => b.id)).toEqual(["plot"]);
  expect(Object.keys(broken.report!.changes)).toEqual([]);
  const fixed = compareFile(before.replace("spec DEMO", "spec NEXT"), before);
  expect(fixed.diagrams.plot).toContain("Mar: Count 3");
  const divisions = source.split("[[x-sample")[0]!.replace("bar", "line") +
    '[[x-ah.divisions #data]] "Report"\n"列" = ["Count"]\nEast = [1]\nWest = [2]\n';
  const swapped = compareFile(divisions, divisions.replace("East = [1]\nWest = [2]", "West = [2]\nEast = [1]"));
  expect(swapped.diagrams.plot).toContain("West: Count 2. East: Count 1.");
  expect(Object.keys(swapped.report!.changes)).toEqual([]);
  expect(compareFile(divisions, divisions).document?.blocks).toEqual([]);
});

test("integer-like labels retain author order in reports, even after formatting", () => {
  for (const [kind, rows] of [
    ["divisions", '"10" = [4]\n"2" = [5]'],
    ["engineers", '"担当別" = { "10" = [4], "2" = [5] }'],
  ]) {
    const text = source.split("[[x-sample")[0]! +
      '[[x-ah.' + kind + ' #data]] "Report"\n"列" = ["Count"]\n' + rows + '\n"合計" = [9]\n';
    expect(formatJikuInput(text)).toEqual(formatJikuWasm(text).formatted!);
    for (const page of [text, formatJikuInput(text)]) {
      const svg = plot(page).svg;
      expect(svg).toContain("10: Count 4. 2: Count 5.");
      expect(renderSvgWasm(page)[0]?.svg).toEqual(svg!);
    }
  }
});

test("pie arcs and SVG text remain drawable for extreme shares and XML controls", () => {
  const huge = source.replace("bar", "pie").replace("3, -2.5", "100000000, -2.5").replace("0, 4", "1, 4");
  expect(plot(huge).svg).toMatch(/<path [^>]+A117 117 [^>]+A117 117/);
  for (const value of ["0001", "000c", "fffe", "ffff"]) {
    const input = source.replace("Mar", "M\\u" + value + "ar");
    const svg = plot(input).svg!;
    expect(svg).toContain("M�ar");
    expect(svg).not.toContain(String.fromCharCode(parseInt(value, 16)));
  }
});

test("render caps and selection boundaries are inclusive", () => {
  const table = (count: number) => source.replace('[["Mar", 3, -2.5], ["Apr", 0, 4]]',
    JSON.stringify(Array.from({length: count}, (_, i) => ["row" + i, i, 1])));
  expect(plot(table(100)).svg).toContain("row99: Count 99");
  for (const count of [0, 101]) expect(plot(table(count)).error).toContain("1–100");
  expect(plot(source.replace("Mar", "a".repeat(512))).svg).toBeTruthy();
  expect(plot(source.replace("Mar", "a".repeat(513))).error).toBeTruthy();
  for (const n of [8, 9]) {
    const names = Array.from({length: n}, (_, index) => "c" + index);
    const page = source.replace('["Count"]', JSON.stringify(names))
      .replace('["Month", "Count", "Net"]', JSON.stringify(["Month", ...names]))
      .replace('[["Mar", 3, -2.5], ["Apr", 0, 4]]', JSON.stringify([["Mar", ...names.map(() => 1)]]));
    expect(Boolean(plot(page).svg)).toBe(n === 8);
  }
});
