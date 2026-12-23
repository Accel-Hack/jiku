// Run with Node against the installed entry point, without importing source modules.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const read = path => readFileSync(path, "utf8");
const before = read("examples/review/approved/shipping.md");
const after = read("examples/review/proposed/shipping.md");
const call = (id, name, args) => ({ id, method: "tools/call", params: { name, arguments: args } });
const requests = [
  { id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {},
    clientInfo: { name: "ci", version: "1" } } },
  { method: "notifications/initialized" },
  { id: 2, method: "tools/list" },
  call(3, "jiku_lint", { source: after, filename: "shipping.md" }),
  call(4, "jiku_verify", { source: after, filename: "shipping.md" }),
  call(5, "jiku_diff", { before, after }),
  call(6, "jiku_export", { source: after, target: "oracle" }),
  call(7, "jiku_format", { source: after.replace("hit_policy = unique", "hit_policy=unique") }),
  call(8, "jiku_render_svg", { source: after }),
  call(9, "jiku_lint", {}),
  { id: 10, method: "ping" },
];
const input = requests.map(request => JSON.stringify({ jsonrpc: "2.0", ...request }) + "\n").join("");
const run = spawnSync(process.execPath, [process.argv[2] ?? "dist/cli.js", "mcp"], {
  input, encoding: "utf8", timeout: 15000,
});
assert.equal(run.status, 0, run.error?.message ?? run.stderr);
assert.ok(run.stdout.length, "MCP must respond before EOF");
const replies = run.stdout.trim().split("\n").map(line => JSON.parse(line));
assert.deepEqual(replies.map(r => r.id), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
const [init, list, lint, verify, diff, oracle, fmt, svg, invalid, ping] = replies.map(r => r.result);
assert.equal(init.serverInfo.version, JSON.parse(read("package.json")).version);
assert.deepEqual(list.tools.map(t => t.name).sort(), requests.slice(3, 9).map(r => r.params.name).sort());
const payload = result => JSON.parse(result.content[0].text);
assert.equal(payload(lint).valid, true);
assert.equal(payload(verify).verdict, "verified");
assert.equal(verify.structuredContent.complete, true);
assert.equal(diff.structuredContent.before.valid, true);
assert.equal(diff.structuredContent.after.valid, true);
assert.equal(diff.structuredContent.complete, true);
assert.deepEqual(diff.structuredContent.diff, payload(diff));
assert.ok(diff.structuredContent.unchecked.includes("implementation"));
const changes = payload(diff).pages[0].behavior.decisionTables[0].changedOutcomes;
assert.ok(changes.some(row => row.inputs.includes("55") && row.afterOutcomes.flat().includes("$5")));
assert.equal(payload(oracle).decisionTables[0].blockId, "shipping");
assert.match(fmt.content[0].text, /hit_policy = unique/);
assert.match(payload(svg)[0].svg, /<svg /);
assert.equal(invalid.isError, true);
assert.deepEqual(ping, {});

// A single response larger than a pipe buffer must survive immediate EOF.
const prose = "長い仕様の説明。".repeat(25000);
const body = JSON.stringify({ jsonrpc: "2.0", ...call(10, "jiku_format", {
  source: prose + "\n\n" + after, filename: "large.md",
}) });
const framed = spawnSync(process.execPath, [process.argv[2] ?? "dist/cli.js", "mcp"], {
  input: `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
  timeout: 15000, encoding: "utf8", maxBuffer: 2 * 1024 * 1024,
});
assert.equal(framed.status, 0, framed.error?.message ?? framed.stderr);
const [header, reply] = framed.stdout.split("\r\n\r\n");
assert.equal(header, "Content-Length: " + Buffer.byteLength(reply));
assert.ok(JSON.parse(reply).result.content[0].text.startsWith(prose));
