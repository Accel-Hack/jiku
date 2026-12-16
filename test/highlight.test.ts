import { describe, expect, test } from "bun:test";
import {
  JIKU_HIGHLIGHT_CSS,
  collectJikuHighlightSpans,
  highlightJikuAutoHtml,
  highlightJikuInlineHtml,
  highlightMarkdownJikuInlineHtml,
  renderHighlightedCodeLines,
} from "@jiku-lang/jiku/highlight";

describe("@jiku-lang/jiku/highlight", () => {
  test("collectJikuHighlightSpans classifies headers, ids, keys, strings, operators, numbers, booleans, refs, tbd, and comments", () => {
    const src = [
      "// header comment",
      '[spec ORDER] "Order Spec"',
      "version = 1",
      '[[state_transitions #lifecycle]] "Lifecycle"',
      "draft -> confirmed : \"confirm\"",
      "enabled = true",
      "ref = &ORDER#lifecycle",
      "pending = ?",
    ].join("\n");

    const spans = collectJikuHighlightSpans(src);
    const byClass = new Map<string, string[]>();
    for (const sp of spans) {
      const list = byClass.get(sp.cls) ?? [];
      list.push(src.slice(sp.start, sp.end));
      byClass.set(sp.cls, list);
    }

    expect(byClass.get("jk-comment")).toEqual(["// header comment"]);
    expect(byClass.get("jk-hdr")).toEqual(["spec", "state_transitions"]);
    expect(byClass.get("jk-id")).toEqual(["#lifecycle"]);
    expect(byClass.get("jk-key")).toContain("version");
    expect(byClass.get("jk-num")).toEqual(["1"]);
    expect(byClass.get("jk-op")).toEqual(["->"]);
    expect(byClass.get("jk-bool")).toEqual(["true"]);
    expect(byClass.get("jk-ref")).toEqual(["&ORDER#lifecycle"]);
    expect(byClass.get("jk-tbd")).toEqual(["?"]);
    expect(byClass.get("jk-str")).toContain('"Order Spec"');
  });

  test("highlightJikuInlineHtml escapes HTML and preserves exact line count", () => {
    const src = '[spec A] "<script>&"\nversion = 1\n';
    const html = highlightJikuInlineHtml(src);
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;&amp;");
    expect(html.split("\n").length).toBe(src.split("\n").length);
  });

  test("highlightMarkdownJikuInlineHtml highlights fenced jiku blocks while preserving Markdown alignment", () => {
    const md = [
      "# Spec Title",
      "",
      "Prose line with <angle>.",
      "",
      "```jiku",
      '[[decision_table #fee]] "Fee"',
      '| "tier" => "fee" |',
      "```",
    ].join("\n");

    const html = highlightMarkdownJikuInlineHtml(md);
    expect(html).toContain('<span class="jk-md-heading"># Spec Title</span>');
    expect(html).toContain('<span class="jk-md-prose">Prose line with &lt;angle&gt;.</span>');
    expect(html).toContain('<span class="jk-fence">```jiku</span>');
    expect(html).toContain('<span class="jk-hdr">decision_table</span>');
    expect(html).toContain('<span class="jk-id">#fee</span>');
    expect(html).toContain('<span class="jk-op">=&gt;</span>');
    expect(html.split("\n").length).toBe(md.split("\n").length);
  });

  test("highlightJikuAutoHtml auto-detects Markdown vs standalone Jiku", () => {
    const md = "# Doc\n```jiku\n[[decision_table #a]]\n```\n";
    expect(highlightJikuAutoHtml(md)).toContain("jk-fence");
    const jiku = '[spec A] "A"\nversion = 1\n';
    expect(highlightJikuAutoHtml(jiku)).toContain("jk-hdr");
    expect(highlightJikuAutoHtml(jiku)).not.toContain("jk-md-prose");
  });

  test("renderHighlightedCodeLines supports line numbers, addedLines, and warnLines", () => {
    const src = '[spec A] "A"\nversion = 1\n';
    const html = renderHighlightedCodeLines({
      source: src,
      addedLines: new Set([2]),
      warnLines: new Set([1]),
    });
    expect(html).toContain('class="jk-line is-warn"');
    expect(html).toContain('class="jk-line is-added"');
    expect(html).toContain('<span class="jk-ln" aria-hidden="true">!</span>');
    expect(html).toContain('<span class="jk-ln" aria-hidden="true">+</span>');
    expect(JIKU_HIGHLIGHT_CSS).toContain(".jk-hdr");
  });
});
