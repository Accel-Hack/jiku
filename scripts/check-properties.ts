import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import { evaluateDecisionTable, diffDecisionTableBehavior } from "@jiku-lang/jiku/logic";
import { formatSpecJiku, parseSpecJiku, validateJikuInput } from "@jiku-lang/jiku/spec-blocks";

const seed = Number(process.env.JIKU_TEST_SEED ?? 0x4a494b55);
assert.ok(Number.isSafeInteger(seed));
let state = seed;
function random(n: number) {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return Math.floor((state / 2 ** 32) * n);
}
console.log(`JIKU_TEST_SEED=${seed}`);
const table = (id: number, limit: number) => `
[[decision_table #limit${id}]] "適用条件 ${id}"
hit_policy = unique
| "value" => "result" |
| --- => --- |
| < ${limit} => "allow" |
| >= ${limit} => "deny" |
`;
const header = '[spec CHECK] "検証"\nversion = 1\n';
const chars = Array.from('[]"|#<>.= *?\n\r\t会社🧪0123');
for (let i = 0; i < 128; i++) {
  const limit = (random(20001) - 10000) / 4;
  const src = header + table(i, limit);
  const doc = parseSpecJiku(src);
  const canonical = formatSpecJiku(doc);
  assert.deepEqual(parseSpecJiku(canonical), doc);
  assert.equal(formatSpecJiku(parseSpecJiku(canonical)), canonical);
  const block = doc.blocks[0];
  assert.ok(block?.type === "decision_table");
  const unchanged = diffDecisionTableBehavior(block, block);
  assert.ok(unchanged.comparable && !unchanged.changedOutcomes.length);
  for (const x of [limit - 0.25, limit, limit + 0.25, random(4000) - 2000]) {
    assert.deepEqual(evaluateDecisionTable(block, [String(x)]).outcomes, [[x < limit ? "allow" : "deny"]]);
  }
  const pos = random(src.length);
  const noise = Array.from({ length: 1 + random(40) }, () => chars[random(chars.length)]).join("");
  const damaged = src.slice(0, pos) + noise + src.slice(pos + random(10));
  const validate = () => validateJikuInput(damaged, { filePath: "fuzz.jiku" });
  const result = validate();
  assert.deepEqual(result.diagnostics, validate().diagnostics);
  assert.ok(result.valid ? result.document : result.diagnostics.length);
}

// Run outside the mutation loop. Bound regressions while allowing slower CI hosts.
const large = header + Array.from({ length: 500 }, (_, i) => table(i, i)).join("");
const start = performance.now();
const doc = parseSpecJiku(large);
assert.equal(parseSpecJiku(formatSpecJiku(doc)).blocks.length, 500);
const elapsed = Math.ceil(performance.now() - start);
const rss = Math.ceil(process.memoryUsage().rss / 1024 ** 2);
const report = `Seed ${seed} · 128 generated tables · 128 mutated inputs · 500-block round trip ${elapsed} ms · RSS ${rss} MiB`;
console.log(report);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report + "\n");
assert.ok(elapsed < 10000 && rss < 768, report);
