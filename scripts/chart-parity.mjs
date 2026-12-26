// Exercise the shipped Node entry points as a consumer would. The native CLI
// is the reference. Also assert expected outcomes so shared errors cannot pass.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatJikuInput, validateJikuInput } from "../dist/specs/jiku/index.js";
import { lintSources } from "../dist/tools/lint.js";
import { renderCharts } from "../dist/visual/index.js";
import { formatJikuWasm, renderSvgWasm } from "../dist/wasm.js";

const binary = process.env.JIKU_NATIVE ?? "native/target/debug/jiku";
const dir = mkdtempSync(join(tmpdir(), "jiku-chart-parity-"));
const head = '[spec EX] "Page"\nversion = 1\n\n';
const table = '[[x-data #t]] "Table"\ncolumns = ["Item", "V"]\nrows = [["A", 5], ["B", 2]]\n';
const chart = '\n[[x-chart #c]] "Graph"\ntype = bar\nsource = &#t\nseries = ["V"]\n';
const sample = head + table + chart;
const rates = '[[decision_table #t]] "Rates"\n| "Item" | "V" => "Fee" |\n| --- | --- => --- |\n| "A" | "5" => "10" |\n';
const decision = head + rates + chart;
let count = 0;
function native(status, ...args) {
  const run = spawnSync(binary, args, { encoding: "utf8", timeout: 10000, maxBuffer: 12 << 20 });
  assert.equal(run.status, status, args.join(" ") + "\n" + (run.error?.message ?? run.stderr));
  return run.stdout;
}
function check(name, source, { filename = "test.jiku", invalid = false, plotError = false } = {}) {
  const file = join(dir, filename);
  const target = join(dir, String(++count));
  const original = target + "-original";
  const options = { filePath: file };
  const codes = list => list.map(d => d.severity + "/" + d.code).sort();
  writeFileSync(file, source);
  const rust = JSON.parse(native(invalid ? 1 : 0, "lint", "--format", "json", file));
  const npm = lintSources([{ file, source }]);
  assert.deepEqual(codes(npm.diagnostics), codes(rust.diagnostics), name + " lint");
  const parsed = validateJikuInput(source, options);
  assert.equal(parsed.valid, !invalid, name + " validity");
  if (invalid) {
    native(1, "fmt", file);
    assert.equal(readFileSync(file, "utf8"), source);
    assert.throws(() => formatJikuInput(source, options));
    native(1, "svg", file, "-o", target);
    assert.ok(!existsSync(target));
    return;
  }
  // A formatter may hide a bug in how native handles the original source.
  native(plotError ? 1 : 0, "svg", file, "-o", original);
  if (plotError) assert.ok(!existsSync(original), name + " partial export before fmt");
  native(0, "fmt", file);
  const canonical = readFileSync(file, "utf8");
  assert.equal(formatJikuInput(source, options), canonical, name + " formatting");
  assert.equal(formatJikuInput(canonical, options), canonical, name + " second pass");
  native(0, "fmt", "--check", file);
  const charts = renderCharts(parsed.document);
  const expectedIds = parsed.document.blocks.filter(b => b.type === "x-chart").map(b => b.id);
  assert.ok(expectedIds.length > 0, name);
  assert.deepEqual([...charts.keys()], expectedIds, name + " chart IDs and order");
  assert.deepEqual(renderCharts(validateJikuInput(canonical, options).document), charts, name + " after fmt");
  const direct = new Map();
  if (filename.endsWith(".jiku")) {
    assert.equal(formatJikuWasm(source).formatted, canonical, name + " wasm fmt");
    for (const item of renderSvgWasm(source)) direct.set(item.block_id, item.svg);
  }
  native(plotError ? 1 : 0, "svg", file, "-o", target);
  if (plotError) assert.ok(!existsSync(target), name + " partial export");
  for (const [id, result] of charts) {
    assert.equal(Boolean(result.error), plotError, name + " #" + id);
    if (filename.endsWith(".jiku")) assert.equal(result.svg, direct.get(id), name + " direct WASM");
    if (!plotError) {
      for (const folder of [original, target]) {
        const svg = readFileSync(join(folder, id + ".svg"), "utf8");
        assert.equal(result.svg, svg, name + " native SVG #" + id + (folder === original ? " before" : " after") + " fmt");
      }
    }
  }
}

try {
  check("guide", readFileSync("examples/charts.jiku", "utf8"));
  for (const kind of ["bar", "line", "pie"]) {
    for (const [a, b] of [[1, 0], [1e8, 1], [0, 0], [3.25, 0.5], [-10, 2], [3, -4], [1e-12, 2e-12], [9007199254740991, 1]]) {
      const input = sample.replace("5]", a + "]").replace("2]]", b + "]]").replace("type = bar", "type = " + kind);
      check([kind, a, b].join(" "), input, { plotError: kind === "pie" && (a < 0 || b < 0 || a + b === 0) });
    }
  }
  for (const kind of ["bar", "line", "pie"]) {
    for (const n of [1, 2, 3, 8, 9, 30, 99, 100, 101]) {
      const rows = Array.from({length: n}, (_, i) => [i + 1, "商品 " + i, i % 5, (i * 7 + 1) / 10]);
      const series = kind === "pie" ? ["Revenue"] : ["Revenue", "Count"];
      const page = head + '[[x-data #t]] "Table"\nunit = "円"\ncolumns = ["ID", "Name", "Count", "Revenue"]\nrows = ' +
        JSON.stringify(rows) + '\n\n[[x-chart #c]] "図"\ntype = ' + kind +
        '\nlabel = "Name"\nsource = &EX#t\nseries = ' + JSON.stringify(series) + '\n';
      check(kind + " with " + n + " rows", page, {plotError: n > 100});
    }
  }
  check("comment transfer", sample.replace("type = bar", "type = bar // keep this comment"));
  check("escaping", sample.replace('"A"', '"夏 & <autumn> 🪴"'));
  check("chart settings", sample + '[note #text] "note"\ntext = "Read"\n', {plotError: true});
  check("empty extension", sample + '\n[[x-extra #extra]] "Extra"\n');
  check("no result heading", decision.replace('=> "Fee"', "=>"));
  check("width mismatch", sample.replace('"A", 5', '"A"'), {plotError: true});
  check("duplicate series", sample.replace('["V"]', '["V", "V"]'), {plotError: true});
  check("TBD in a list", sample.replace('"A", 5', '"A", ?'), {invalid: true});
  check("unnamed outcome", decision.replace('=> "Fee"', "=>").replace("=> ---", "=>"));
  check("forward", head + chart + "\n" + table);
  check("omitted version", decision.replace("version = 1\n",""));
  check("header properties", sample.replace('"Graph"\ntype = bar', '"Graph" { type = bar }'));
  check("dotted properties", sample.replace("columns =", "meta.z = 2\nmeta.a = 3\ncolumns ="));
  check("numeric labels", head + '[[x-ah.divisions #t]] "Table"\n"列" = ["V"]\n"10" = [5]\n"2" = [1]\n"合計" = [6]\n' + chart);
  check("object labels", head + '[[x-ah.engineers #t]] "Table"\n"列" = ["V"]\n"担当別" = { "10" = [5], "2" = [1] }\n' + chart);
  check("controls", sample.replace('"A"', '"A\\u0001"'));
  check("invisible", sample.replace('"A"', '"A\\u200b"'));
  check("unknown source", sample.replace("&#t", "&OTHER#t"), { plotError: true });
  check("unknown option", sample + "colour = red\n", { plotError: true });
  check("non-numeric", sample.replace("5]", "false]"), { plotError: true });
  check("TBD header", decision.replace('"Fee"', '? "name"'), { invalid: true });
  check("TBD series", sample.replace('series = ["V"]', "series = ?"), { invalid: true });
  check("swapped counts", decision.replace('| "5" =>', '=> "5" |'), { invalid: true });
  for (const filename of ["word.md", "Mixed-Case.md", "01_a.markdown", "a..b.md", "料金.md"]) {
    const fence = "```";
    check(filename, ["# Rates", "", fence + "jiku", table.trimEnd(), fence, "Notes", fence + "jiku",
      chart.trim(), fence, ""].join("\n"), { filename });
  }
  console.log("Native Rust and the Node distribution agree on " + count + " chart cases.");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
