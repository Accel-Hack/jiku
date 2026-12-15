import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderFile } from "@jiku-lang/jiku/render";

// Checks the MUST requirements of governance.md section 6 (Renderer profile)
// against the reference renderer.
const SOURCE = `[spec R-001] "表示要件"
version = 1
lang = "ja-JP"

[[markdown #intro]] "はじめに"
body = """markdown
[外部](https://example.com) と [別ページ](spec://OTHER-1#missing)
"""

[[html #mock]] "モック"
source = """html
<button onclick="alert(1)">押す</button>
"""

[[decision_table #rules]] "判定"
hit_policy = first
| "条件" => "結果" |
| --- => --- |
| "b" => "後" |
| "a" => "先" |

[[links #refs]] "参照"

[link] "未解決の参照"
href = &NOPE-1#gone
`;

let dir = "";
let html = "";

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "jiku-renderer-profile-"));
  const input = join(dir, "R-001.jiku");
  writeFileSync(input, SOURCE);
  await renderFile(input, join(dir, "R-001.html"), {});
  html = readFileSync(join(dir, "R-001.html"), "utf8");
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("R-1: a draft with unresolved TBD is rejected instead of silently dropping values", async () => {
  const input = join(dir, "TBD.jiku");
  writeFileSync(input, `[spec T-001] "未決"\nversion = 1\n\n[[markdown #a]] "A"\nbody = ? "あとで"\n`);
  await expect(renderFile(input, join(dir, "TBD.html"), {})).rejects.toThrow("blocks.0.body");
});

test("R-2/R-4: every block is rendered in order with an anchor equal to its id", () => {
  const ids = [...html.matchAll(/<section id="([^"]+)"[^>]*data-block-type/g)].map((m) => m[1]);
  expect(ids).toEqual(["intro", "mock", "rules", "refs"]);
});

test("R-3: decision table rows keep source order", () => {
  expect(html.indexOf("後")).toBeLessThan(html.indexOf("先"));
});

test("R-4: acceptance case references target the case row, including with a split view", async () => {
  const input = join(dir, "CASES.jiku");
  writeFileSync(input, `[spec CASES] "Cases"
[[acceptance_criteria #accept]] "Boundary"
[scenario] "Expiry"
given = "An invitation"
when = "48 hours pass"
then = "It expires"
[case #at-limit]
input.elapsed = 48
expected = "Expired"

[[markdown #links]] "Links"
body = "[At the limit](spec://CASES#accept.at-limit)"

[[split_view #review]] "Review"
left = accept
right = links
`);
  const output = join(dir, "cases.html");
  await renderFile(input, output);
  const markup = readFileSync(output, "utf8");
  expect(markup).toContain('href="#accept.at-limit"');
  expect(markup.match(/<tr id="accept\.at-limit"/g)).toHaveLength(1);
  expect(markup).toContain('<tr id="item:review:L:accept.at-limit"');
});

test("R-6: unresolved spec references keep a readable label and the original URI", () => {
  expect(html).toMatch(/<a data-spec-ref="spec:\/\/NOPE-1#gone"[^>]*>未解決の参照</);
  expect(html).toMatch(/<a data-spec-ref="spec:\/\/OTHER-1#missing"[^>]*>別ページ</);
});

test("R-7: external links opened in a new tab carry noopener noreferrer", () => {
  const link = html.match(/<a[^>]*href="https:\/\/example\.com"[^>]*>/)?.[0] ?? "";
  expect(link).toContain('rel="noopener noreferrer"');
});

test("R-9: HTML mocks run in a sandbox without scripts or same-origin access", () => {
  const iframe = html.match(/<iframe[^>]*title="モック"[^>]*>/)?.[0] ?? "";
  const sandbox = iframe.match(/sandbox="([^"]*)"/)?.[1];
  expect(sandbox).toBeDefined();
  expect(sandbox).not.toContain("allow-scripts");
  expect(sandbox).not.toContain("allow-same-origin");
  expect(iframe).toContain("Content-Security-Policy");
});

test("R-15: the page language is set on the element that holds the page content", () => {
  expect(html).toMatch(/<div class="spec-document" lang="ja-JP">/);
});

test("StateTransitions and DecisionTable render 0-token verification strips, counterexample traces, and conflict buttons", async () => {
  const input = join(dir, "VERIFY-UI.jiku");
  writeFileSync(
    input,
    `[spec VERIFY-UI] "検証表示テスト"
version = 1

[[state_transitions #wf]] "デッドロックあり"
mode = single
initial = "下書き"
terminal = ["完了"]
"下書き" -> "審査中" : "提出"
"審査中" -> "完了" : "承認"
"審査中" -> "差し戻し" : "差戻し"

[[decision_table #conflict_dt]] "衝突あり"
hit_policy = unique
| "A" | "B" => "結果" |
| --- | --- => --- |
| "1" | "*" => "X" |
| "*" | "2" => "Y" |
`,
  );
  const out = join(dir, "verify-ui.html");
  await renderFile(input, out);
  const markup = readFileSync(out, "utf8");
  expect(markup).toContain("state-verify-has-issues");
  expect(markup).toContain("data-state-replay-idx=\"0\"");
  expect(markup).toContain("反例をステップ再生");
  expect(markup).toContain("下書き —(提出)→ 審査中 → 審査中 —(差戻し)→ 差し戻し");
  expect(markup).toContain("data-state-replay-bar");
  expect(markup).toContain("data-dt-load-conflict");
  expect(markup).toContain("ルール衝突 1 件を確認");
});

