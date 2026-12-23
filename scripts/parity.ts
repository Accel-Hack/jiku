import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { JikuMcpServer } from "../src/tools/mcp";
import { diffJikuWasm, formatJikuWasm, validateJikuWasm } from "../src/wasm";

const ts = new JikuMcpServer();
const binary = process.env.JIKU_NATIVE ?? "native/target/debug/jiku";
function compare(name: string, args: Record<string, string>) {
  const request = { jsonrpc: "2.0" as const, id: 1, method: "tools/call", params: { name, arguments: args } };
  const run = spawnSync(binary, ["mcp"], {
    encoding: "utf8", input: JSON.stringify(request) + "\n", timeout: 10000,
  });
  assert.equal(run.status, 0, run.error?.message ?? run.stderr);
  const native = JSON.parse(run.stdout);
  const host = ts.handleMessage(request);
  const content = [native, host].map(reply => {
    assert.equal(reply.result.isError, false);
    if (name === "jiku_diff") {
      const data = reply.result.structuredContent;
      assert.deepEqual(JSON.parse(JSON.stringify(data.diff)), JSON.parse(reply.result.content[0].text));
      assert.ok(data.unchecked.includes("markdown_prose"));
      assert.ok(data.unchecked.includes("implementation"));
      assert.equal(data.before.valid, true);
      assert.equal(data.after.valid, args.after !== "[spec");
      const gap = args.after === "[spec" ? "invalid_source"
        : args.after?.includes('"region"') ? "condition_count_changed" : undefined;
      assert.equal(data.complete, !gap);
      if (gap) assert.ok(data.unchecked.includes(gap));
    }
    return reply.result.content[0].text;
  });
  return { native: content[0], host: content[1] };
}

const source = `[spec SHOP] "送料"
version = 1

[[decision_table #shipping]] "送料"
hit_policy = unique
| "total" => "fee" |
| --- => --- |
| < 50 => "paid" |
| >= 50 => "free" |
`;
const finite = source.replace('hit_policy = unique', 'hit_policy = unique\ncondition_domains.total = ["49", "50", "55", "59", "60"]');
for (const doc of [source, finite, "[spec", source.replace(">= 50", ">= 40")]) {
  const wasm = validateJikuWasm(doc, true, "en");
  const results = compare("jiku_lint", { source: doc });
  assert.equal(wasm.valid, doc !== "[spec");
  const codes = (rows: { code: string }[]) => rows.map(row => row.code);
  const rules = (rows: { rule: string }[]) => rows.map(row => row.rule).sort();
  for (const [runtime, text] of Object.entries(results)) {
    const report = JSON.parse(text);
    assert.equal(report.valid, wasm.valid);
    // The TS host additionally diagnoses a missing page header after parsing.
    const expected = codes(wasm.diagnostics);
    if (doc === "[spec" && runtime === "host") expected.push("JIKU_MISSING_HEADER");
    assert.deepEqual(codes(report.diagnostics), expected);
    assert.deepEqual(rules(report.warnings), rules(wasm.warnings));
  }
}
const format = compare("jiku_format", { source: source.replace("version = 1", "version=1") });
assert.equal(format.native, format.host);
assert.equal(format.host, formatJikuWasm(source).formatted);

for (const before of [source, finite]) {
  const after = before.replaceAll(" 50 =>", " 60 =>");
  const { native, host } = compare("jiku_diff", { before, after });
  const wasm = diffJikuWasm(before, after);
  assert.deepEqual(JSON.parse(native), wasm);
  const table = JSON.parse(host).pages[0].behavior.decisionTables[0];
  assert.equal(table.comparable, true);
  const inputs = table.changedOutcomes.map((r: { inputs: string[] }) => r.inputs);
  assert.ok(inputs.some(([value]: string[]) => value === "55"));
  assert.deepEqual(JSON.parse(native).decision_tables[0].changed_domain_inputs, inputs);
}

const reshaped = source.replace('"total" =>', '"region" | "total" =>')
  .replace('--- =>', '--- | --- =>').replaceAll('| <', '| "*" | <').replaceAll('| >', '| "*" | >');
const { native, host } = compare("jiku_diff", { before: source, after: reshaped });
assert.deepEqual(JSON.parse(native), diffJikuWasm(source, reshaped));
for (const result of [JSON.parse(native).decision_tables[0], JSON.parse(host).pages[0].behavior.decisionTables[0]]) {
  assert.equal(result.comparable, false);
  assert.equal(result.reason, "condition_count_changed");
}
const verifyClean = compare("jiku_verify", { source: finite });
assert.equal(JSON.parse(verifyClean.native).verdict, "verified");
assert.equal(JSON.parse(verifyClean.host).verdict, "verified");
assert.equal(JSON.parse(verifyClean.native).complete, true);
assert.equal(JSON.parse(verifyClean.host).complete, true);
const verifyConflict = compare("jiku_verify", { source: source.replace(">= 50", ">= 40") });
assert.equal(JSON.parse(verifyConflict.native).verdict, "failed");
assert.equal(JSON.parse(verifyConflict.host).verdict, "failed");
assert.equal(JSON.parse(verifyConflict.native).repairs.length, JSON.parse(verifyConflict.host).repairs.length);

// Verify bit-for-bit SHA-256 certificate parity between Native Rust CLI and TS/WASM
{
  const { readFileSync } = await import("node:fs");
  const { verifySpecCertificate, verifyCertificateIntegrity } = await import("../src/specs/formal");
  const target = "examples/verify-quickstart.jiku";
  const cliRun = spawnSync(binary, ["verify", "--format", "json", target], {
    encoding: "utf8",
    timeout: 10000,
  });
  assert.equal(cliRun.status, 0, cliRun.error?.message ?? cliRun.stderr);
  const nativeCert = JSON.parse(cliRun.stdout);
  const wasmCert = verifySpecCertificate(readFileSync(target, "utf8"), { filename: target });
  assert.deepEqual(nativeCert, wasmCert);
  assert.equal(nativeCert.verdict, "verified");
  assert.equal(verifyCertificateIntegrity(nativeCert), true);
}

console.log("Rust, WASM and TypeScript agree on validation, verification, certificates, formatting and shipping changes.");

compare("jiku_diff", { before: source, after: "[spec" });
