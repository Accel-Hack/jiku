import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSite } from "../src/build";
import { EXAMPLE_ENTRIES } from "../src/examples-catalog";
import { DOC_ITEMS } from "../src/i18n";

describe("jiku-site static build", () => {
  test("builds all bilingual pages, docs, examples, playground bundle, and CF static asset files", async () => {
    const outDir = await mkdtemp(join(tmpdir(), "jiku-site-test-"));
    try {
      const result = await buildSite(outDir);
      expect(result.exampleCount).toBe(EXAMPLE_ENTRIES.length);
      expect(result.pageCount).toBe(
        (4 + DOC_ITEMS.ja.length) * 2 + 1,
      );

      // Core routes exist
      for (const rel of [
        "index.html",
        "en/index.html",
        "playground/index.html",
        "en/playground/index.html",
        "examples/index.html",
        "en/examples/index.html",
        "docs/index.html",
        "en/docs/index.html",
        "404.html",
        "_headers",
        "_redirects",
        "robots.txt",
        "sitemap.xml",
        "assets/jiku-logo.svg",
        "assets/jiku-icon.svg",
      ]) {
        expect(existsSync(join(outDir, rel))).toBe(true);
      }

      // Every spec document exists in both JA & EN
      for (const item of DOC_ITEMS.ja) {
        expect(existsSync(join(outDir, "docs", item.slug, "index.html"))).toBe(true);
      }
      for (const item of DOC_ITEMS.en) {
        expect(existsSync(join(outDir, "en", "docs", item.slug, "index.html"))).toBe(true);
      }

      // Every example is rendered to HTML and raw .jiku source is published
      for (const ex of EXAMPLE_ENTRIES) {
        expect(existsSync(join(outDir, "examples", `${ex.id}.html`))).toBe(true);
        expect(existsSync(join(outDir, "examples-source", `${ex.id}.jiku`))).toBe(true);
      }

      // Homepage contains real Jiku-rendered preview, 40 block manifest items, canonical URL, and valid asset links
      const homeHtml = await readFile(join(outDir, "index.html"), "utf8");
      expect(homeHtml).toContain('rel="canonical" href="https://jiku-lang.com/"');
      expect(homeHtml).toContain("spec-document jiku-embed-surface");
      expect(homeHtml).toContain("state_transitions");
      expect(homeHtml).toContain("embedded_diagram");
      expect(homeHtml).toContain("screen_layout");

      const sitemapXml = await readFile(join(outDir, "sitemap.xml"), "utf8");
      expect(sitemapXml).toContain("<loc>https://jiku-lang.com/</loc>");
      expect(sitemapXml).toContain("<loc>https://jiku-lang.com/en/</loc>");

      const assetMatches = [...homeHtml.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g)];
      expect(assetMatches.length).toBeGreaterThan(3);
      for (const m of assetMatches) {
        expect(existsSync(join(outDir, m[1]!.slice(1)))).toBe(true);
      }

      // Playground page references bundled playground JS
      const pgHtml = await readFile(join(outDir, "playground/index.html"), "utf8");
      const pgScript = /src="(\/assets\/v\/playground\.[^"]+\.js)"/.exec(pgHtml);
      expect(pgScript).not.toBeNull();
      expect(existsSync(join(outDir, pgScript![1]!.slice(1)))).toBe(true);

      // Docs rewrite relative internal .md links to clean site URLs
      const grammarHtml = await readFile(join(outDir, "docs/grammar/index.html"), "utf8");
      expect(grammarHtml).not.toMatch(/href="(?!https?:\/\/)[^"]*\.md(?:#[^"]*)?"/);
    } finally {
      await rm(outDir, { recursive: true, force: true });
    }
  }, 60_000);

  test("lint-demo playground preset triggers decision_table_conflict and state_deadlock in both locales", async () => {
    const { validateSpecJiku } = await import("@jiku-lang/jiku/spec-blocks");
    const { collectSpecLintWarnings } = await import("@jiku-lang/jiku/lint");
    const { PLAYGROUND_PRESETS } = await import("../src/playground-presets");
    const lintDemo = PLAYGROUND_PRESETS.find((p) => p.id === "lint-demo");
    expect(lintDemo).toBeDefined();
    for (const locale of ["ja", "en"] as const) {
      const res = validateSpecJiku(lintDemo!.source[locale], { allowTbd: true });
      expect(res.valid).toBe(true);
      expect(res.document).toBeDefined();
      const rules = new Set(collectSpecLintWarnings(res.document!).map((w) => w.rule));
      expect(rules.has("decision_table_conflict")).toBe(true);
      expect(rules.has("state_deadlock")).toBe(true);
    }
  });
});
