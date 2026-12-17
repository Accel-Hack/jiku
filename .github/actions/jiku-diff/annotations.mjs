// GitHub only displays annotations on lines belonging to the current revision.
// Use a changed line in the same block, never the same number in a deleted file.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
const escape = s => s.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
const prop = s => escape(s).replaceAll(",", "%2C").replaceAll(":", "%3A");
const [report, base, head] = process.argv.slice(2);
const { review } = JSON.parse(readFileSync(report, "utf8"));
const ja = process.env.LOCALE === "ja";
const labels = JSON.parse(readFileSync(new URL("../../../src/tools/reasons.ja.json", import.meta.url), "utf8"));
const files = new Map();
function locate(file, start) {
  if (!files.has(file)) {
    const git = (...args) => execFileSync("git", ["--literal-pathspecs", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 32 * 1024 * 1024 });
    const patch = git("diff", "--no-color", "--no-ext-diff", "--no-textconv", "-U0", base, head, "--", file);
    const ranges = [...patch.matchAll(/^@@ -[0-9,]+ \+(\d+)(?:,(\d+))? @@/gm)]
      .map(([, line, count]) => [Number(line), Number(count ?? 1)]);
    files.set(file, { ranges, lines: git("show", head + ":" + file).split("\n") });
  }
  const { ranges, lines } = files.get(file);
  for (const [line, count] of ranges) {
    if (!count || line + count <= start) continue;
    const target = Math.max(start, line);
    for (let n = start + 1; n <= target; n++) {
      if (/^\s*(?:\[\[|```|~~~)/.test(lines[n - 1])) return;
    }
    return target;
  }
  // A pure deletion can still leave the block header on the new revision.
  return start;
}

const rank = { breaking: 0, incomplete: 1, impact: 2 };
const seen = new Set();
for (const f of (review?.findings ?? []).sort((a, b) => rank[a.impact] - rank[b.impact])) {
  if (f.side !== "after" || !f.file || !Number.isSafeInteger(f.line) || f.line < 1) continue;
  const key = JSON.stringify([f.file, f.line, f.reason]);
  if (seen.has(key)) continue;
  const line = locate(f.file, f.line);
  if (!line) continue;
  const label = ja && labels[f.reason] || f.reason;
  const tip = ja ? (
    f.reason.startsWith("permission_") ? "許可対象と条件を確認し、意図しない権限を戻してください。"
    : f.reason.includes("invariant") ? "承認済みの禁止条件と遷移のガードを復元してください。"
    : f.reason.startsWith("api_") ? "旧契約を維持するか、新バージョンを追加してください。"
    : "承認済みの結果と照合し、境界値をテストしてください。"
  ) : f.test;
  console.log(`::warning file=${prop(f.file)},line=${line},title=Jiku · ${prop(label)}::${escape(f.example + "\n" + tip)}`);
  seen.add(key);
  if (seen.size === 10) break;
}
