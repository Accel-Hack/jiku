// Compare the installed binaries over CLI and MCP, without importing repository modules.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const [native, entry] = process.argv.slice(2).map(file => resolve(file));
const sample = side => readFileSync(join(dirname(entry), "..", "examples", "review", side, "shipping.md"), "utf8");
const samplePayment = side => readFileSync(join(dirname(entry), "..", "examples", "review", side, "payment.md"), "utf8");
const old = sample("approved");
const next = sample("proposed");
const dir = mkdtempSync(join(tmpdir(), "jiku-installed-diff-"));
const before = join(dir, "変更前.md");
const after = join(dir, "変更後.markdown");

function invoke(command, args, input = "") {
  const [bin, ...prefix] = command;
  const proc = spawnSync(bin, [...prefix, ...args], { cwd: dir, input, encoding: "utf8", timeout: 15000 });
  assert.equal(proc.status, 0, proc.error?.message ?? proc.stderr);
  return JSON.parse(proc.stdout);
}

function check(report, changed, runtime) {
  assert.equal(report.review.impact, changed ? "impact" : "unchanged");
  assert.equal(report.review.complete, true);
  assert.ok(report.review.unchecked.includes("implementation"));
  if (changed) assert.ok(report.review.findings.some(f => f.example.includes("total=55 · free → $5")));
  if (runtime === "native") {
    assert.equal(report.has_changes, changed);
    assert.equal(report.decision_tables.length, changed ? 1 : 0);
    if (changed) {
      const finding = report.review.findings.find(f => f.example.includes("total=55"));
      assert.equal(finding.line, 6);
      assert.equal(finding.file, after);
      assert.equal(finding.side, "after");
      const [table] = report.decision_tables;
      assert.equal(table.block_id, "shipping");
      assert.equal(table.comparable, true);
      assert.ok(table.changed_domain_inputs.some(([tier, total]) => tier === "free" && total === "55"));
    }
  } else {
    assert.equal(report.hasChanges, changed);
    assert.equal(report.review.impact, changed ? "impact" : "unchanged");
    assert.equal(report.review.complete, true);
    if (changed) {
      const witness = report.review.findings.find(f => f.example.includes("total=55"));
      assert.equal(witness.reason, "outcome_changed");
      assert.match(witness.example, /free → \$5/);
      assert.equal(witness.file, after);
      assert.equal(witness.line, 6);
    }
  }
}

try {
  writeFileSync(before, old);
  for (const [source, changed] of [[old, false], [old + "\nUpdated prose.\n", false], [next, true]]) {
    writeFileSync(after, source);
    for (const [runtime, command] of [["native", [native]], ["npm", [process.execPath, entry]]]) {
      const cli = invoke(command, ["diff", before, after, "--format", "json"]);
      check(cli, changed, runtime);
      const request = { jsonrpc: "2.0", id: 1, method: "tools/call", params: {
        name: "jiku_diff", arguments: { before_path: before, after_path: after },
      } };
      const reply = invoke(command, ["mcp"], JSON.stringify(request) + "\n");
      assert.equal(reply.result.isError, false);
      const data = reply.result.structuredContent;
      assert.equal(data.complete, true);
      assert.equal(data.before.valid && data.after.valid, true);
      check(data.diff, changed, runtime);
      assert.deepEqual(data.diff, cli);
    }
  }
  for (const command of [[native], [process.execPath, entry]]) {
    const [bin, ...prefix] = command;
    const project = join(dir, bin === native ? "native-init" : "npm-init");
    const init = () => spawnSync(bin, [...prefix, "init", project, "--review", "--locale", "ja"], { cwd: dir, encoding: "utf8" });
    assert.equal(init().status, 0);
    assert.equal(JSON.parse(readFileSync(join(project, "jiku.json"), "utf8")).reviewPolicy.failOnConditionChange, true);
    assert.match(readFileSync(join(project, ".github/workflows/jiku-review.yml"), "utf8"), /jiku-diff@v2/);
    assert.deepEqual(JSON.parse(readFileSync(join(project, ".mcp.json"), "utf8")).mcpServers.jiku.args, ["mcp"]);
    const spec = join(project, "specs/SPEC-001.jiku");
    assert.match(readFileSync(spec, "utf8"), /サンプル仕様/);
    writeFileSync(spec, "preserved");
    assert.equal(init().status, 0);
    assert.equal(readFileSync(spec, "utf8"), "preserved");
    for (const locale of ["ja", "en"]) {
      const demo = spawnSync(bin, [...prefix, "demo", "--locale", locale], { cwd: dir, encoding: "utf8" });
      assert.equal(demo.status, 0, demo.stderr);
      assert.ok(demo.stdout.includes(locale === "ja" ? "判定" : "Review"));
      if (locale === "ja") assert.ok(demo.stdout.includes("承認済みの禁止条件が削除"));
      assert.ok(demo.stdout.includes("total=55 · free → $5"));
      assert.ok(demo.stdout.includes("no_unpaid_ship · confirm → ship"));
    }
    const args = { change_reason: "Enable deferred payment", before: samplePayment("approved"), after: samplePayment("proposed") };
    const response = invoke(command, ["mcp"], JSON.stringify({
      jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "jiku_diff", arguments: args },
    }) + "\n").result.structuredContent;
    assert.equal(response.diff.review.impact, "breaking");
    assert.ok(response.approvals.includes("invariant_removed"));
    assert.equal(response.authorReason, args.change_reason);
    const action = response.actions.find(a => a.reason === "baseline_invariant_violated");
    assert.equal(action.requiresApproval, true);
    assert.ok(action.suggestion.includes("guard"));
    assert.deepEqual(action.trace.map(step => step.event), ["confirm", "ship"]);
  }
  console.log("Verified unchanged, prose-only and shipping changes via installed native and npm CLI/MCP.");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
