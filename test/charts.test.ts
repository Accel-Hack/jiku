import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { collectSpecReferences } from "@jiku-lang/jiku/references";
import { collectSpecLintWarnings } from "@jiku-lang/jiku/lint";
import { mergeSpecDocuments } from "@jiku-lang/jiku/merge";
import { formatSpecJiku, parseSpecJiku, validateSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { renderCharts } from "@jiku-lang/jiku/visual";
import { renderSvgWasm } from "@jiku-lang/jiku/wasm";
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
  expect(collectSpecReferences(doc)).toEqual([]);
  expect(collectSpecLintWarnings(doc)).toEqual([]);
  expect(parseSpecJiku(formatSpecJiku(doc))).toEqual(doc);
  expect(renderCharts(doc).get("plot")?.error).toContain("this page");
  const resultMerge = mergeSpecDocuments(parseSpecJiku(source), doc, parseSpecJiku(source.replace("bar", "pie")));
  expect(resultMerge.conflicts).toEqual([{ kind: "block", blockId: "plot" }]);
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
  const onlyChart = diff(example.replace("type = bar", "type = line"));
  expect(onlyChart.diagrams.prices).toContain("<polyline");
  const removed = diff(example.split("[[x-chart")[0]!);
  expect(removed.diagrams.share).toContain("38.8%");
});
