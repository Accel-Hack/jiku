import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { diffSpecPaths, diffSpecSources, pairSpecRevisions } from "@jiku-lang/jiku/tools/diff";
import { renderVisualDiffHtml } from "@jiku-lang/jiku/visual";
import { JikuMcpServer } from "../src/tools/mcp";

const read = (side: string) =>
  readFileSync(new URL(`../examples/review/${side}/shipping.md`, import.meta.url), "utf8");
const old = read("approved");
const next = read("proposed");

test("an explicit pair keeps both paths and the witness, even with different Markdown filenames", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jiku-pair-"));
  try {
    const left = join(dir, "v1");
    const right = join(dir, "v2");
    mkdirSync(left);
    mkdirSync(right);
    const before = join(left, "変更前.md");
    const after = join(right, "変更後.markdown");
    writeFileSync(before, old);
    writeFileSync(after, old);
    expect((await diffSpecPaths(before, after)).review.impact).toBe("unchanged");
    // A directory with a single file is still a project, not a revision pair.
    const project = await diffSpecPaths(left, right);
    expect(project.pages.map(p => p.action).sort()).toEqual(["added", "removed"]);
    writeFileSync(after, next);
    const result = await diffSpecPaths(before, after);
    expect(result.pages).toMatchObject([{ action: "modified", beforeFile: before, afterFile: after }]);
    expect(result.review.impact).toBe("impact");
    expect(result.review.findings.find(f => f.example.includes("total=55"))).toMatchObject({
      file: after, side: "after", line: 6,
    });
    const pair = pairSpecRevisions({ file: before, source: old }, { file: after, source: next });
    const html = renderVisualDiffHtml(pair.before, pair.after);
    expect(html).toContain("total=55");
    expect(html).not.toContain("block_removed");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("direct comparison respects explicit Markdown frontmatter and fenced headers", () => {
  const frontmatter = (key: string) => `---\nspec_key: ${key}\n---\n${old}`;
  const header = (key: string) => old.replace("[[decision_table", `[spec ${key}] "Shop"\nversion = 1\n\n[[decision_table`);
  const compare = (a: string, b: string) => {
    const pair = pairSpecRevisions({ file: "before.md", source: a }, { file: "after.md", source: b });
    return diffSpecSources(pair.before, pair.after);
  };
  for (const keyed of [frontmatter, header]) {
    expect(compare(keyed("A"), keyed("A")).review.impact).toBe("unchanged");
    for (const [a, b] of [[keyed("A"), keyed("B")], [keyed("A"), old], [old, keyed("B")]] as const) {
      expect(compare(a, b).pages.map(p => p.action).sort()).toEqual(["added", "removed"]);
    }
  }
});

test("MCP filename hints cannot turn an unchanged rule into a removal", () => {
  const server = new JikuMcpServer();
  for (const after of [old, next]) {
    const reply = server.handleMessage({
      jsonrpc: "2.0", id: 1, method: "tools/call",
      params: { name: "jiku_diff", arguments: {
        before: old, after, before_filename: "before.md", after_filename: "after.md",
      } },
    }) as { result: { structuredContent: { complete: boolean; diff: ReturnType<typeof diffSpecSources> } } };
    const { complete, diff } = reply.result.structuredContent;
    expect(complete).toBe(true);
    expect(diff.review.impact).toBe(after === old ? "unchanged" : "impact");
    expect(diff.hasChanges).toBe(after !== old);
  }
});
