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

      // Homepage contains real Jiku-rendered preview, live 0-token verification strips, 40 block manifest items, canonical URL, new ecosystem highlights, and valid asset links
      const homeHtml = await readFile(join(outDir, "index.html"), "utf8");
      expect(homeHtml).toContain('rel="canonical" href="https://jiku-lang.com/"');
      expect(homeHtml).toContain("spec-document jiku-embed-surface");
      expect(homeHtml).toContain('data-showcase-verify="after"');
      expect(homeHtml).toContain('data-showcase-verify="before"');
      expect(homeHtml).toContain("state_deadlock");
      expect(homeHtml).toContain("state_invariant_violation");
      expect(homeHtml).toContain("jiku import");
      expect(homeHtml).toContain("state_transitions");
      expect(homeHtml).toContain("embedded_diagram");
      expect(homeHtml).toContain("screen_layout");
      expect(homeHtml).toContain("jiku-core");
      expect(homeHtml).toContain("jiku diff");
      expect(homeHtml).toContain("@jiku-lang/jiku/exporters");
      expect(homeHtml).toContain("extension-validators");
      expect(homeHtml).toContain("/docs/ci-integration/");
      expect(homeHtml).toContain('data-showcase-loading="true"');
      expect(homeHtml).toContain("showcase-loading-overlay");
      expect(homeHtml).toContain('id="site-nav-loader"');
      expect(homeHtml).toContain('data-home-diagram="workflow"');
      expect(homeHtml).toContain('data-home-diagram="layers"');
      expect(homeHtml).toContain('class="compare-matrix"');
      expect(homeHtml).toContain("図表を描画中...");

      const enHomeHtml = await readFile(join(outDir, "en/index.html"), "utf8");
      expect(enHomeHtml).toContain('data-showcase-verify="after"');
      expect(enHomeHtml).toContain('data-home-diagram="workflow"');
      expect(enHomeHtml).toContain('data-home-diagram="layers"');
      expect(enHomeHtml).toContain('class="compare-matrix"');
      expect(enHomeHtml).toContain("0-Token Verified");
      expect(enHomeHtml).toContain("jiku import");
      expect(enHomeHtml).toContain("Pure Rust");
      expect(enHomeHtml).toContain("@jiku-lang/jiku/exporters");
      expect(enHomeHtml).toContain("/en/docs/ci-integration/");
      expect(enHomeHtml).toContain('data-showcase-loading="true"');
      expect(enHomeHtml).toContain("Rendering diagram...");
      expect(enHomeHtml).toContain("Loading page...");

      const siteCssMatch = /href="(\/assets\/v\/site\.[^"]+\.css)"/.exec(homeHtml);
      expect(siteCssMatch).not.toBeNull();
      const siteCss = await readFile(join(outDir, siteCssMatch![1]!.slice(1)), "utf8");
      expect(siteCss).toContain("[data-ui-loader]");
      expect(siteCss).toContain("@keyframes jiku-loader-left");
      expect(siteCss).toContain(".showcase-loading-overlay");
      expect(siteCss).toContain(".site-nav-loader");
      expect(siteCss).toContain(".doc-diagram-figure");
      expect(siteCss).toContain(".compare-matrix");
      expect(siteCss).toContain("--theme-surface-tinted");
      expect(siteCss).toContain("--theme-surface-subtle");

      // Homepage inline workflow & architecture SVGs must have all __JIKU_C_*__ color tokens resolved
      for (const html of [homeHtml, enHomeHtml]) {
        const homeDiagramMatches = [
          ...html.matchAll(/<figure class="home-diagram-card"[\s\S]*?<\/figure>/g),
        ];
        expect(homeDiagramMatches.length).toBe(2);
        for (const match of homeDiagramMatches) {
          expect(match[0]).toContain("<svg ");
          expect(match[0]).not.toContain("__JIKU_C_");
        }
      }

      const examplesHtml = await readFile(join(outDir, "examples/index.html"), "utf8");
      expect(examplesHtml).toContain('id="site-nav-loader"');
      expect(examplesHtml).toContain('data-ui-loader="inline"');

      const sitemapXml = await readFile(join(outDir, "sitemap.xml"), "utf8");
      expect(sitemapXml).toContain("<loc>https://jiku-lang.com/</loc>");
      expect(sitemapXml).toContain("<loc>https://jiku-lang.com/en/</loc>");
      expect(sitemapXml).toContain("<loc>https://jiku-lang.com/docs/ci-integration/</loc>");
      expect(sitemapXml).toContain("<loc>https://jiku-lang.com/en/docs/ci-integration/</loc>");

      const assetMatches = [...homeHtml.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g)];
      expect(assetMatches.length).toBeGreaterThan(3);
      for (const m of assetMatches) {
        expect(existsSync(join(outDir, m[1]!.slice(1)))).toBe(true);
      }

      // Playground page references bundled playground JS and renders JikuLoader
      const pgHtml = await readFile(join(outDir, "playground/index.html"), "utf8");
      const pgScript = /src="(\/assets\/v\/playground\.[^"]+\.js)"/.exec(pgHtml);
      expect(pgScript).not.toBeNull();
      expect(existsSync(join(outDir, pgScript![1]!.slice(1)))).toBe(true);
      expect(pgHtml).toContain('data-ui-loader="full"');
      expect(pgHtml).toContain("判定表");
      expect(pgHtml).toContain("状態遷移");

      const enPgHtml = await readFile(join(outDir, "en/playground/index.html"), "utf8");
      expect(enPgHtml).toContain('data-ui-loader="full"');
      expect(enPgHtml).toContain("Decision Table");
      expect(enPgHtml).toContain("State Flow");

      const previewCssMatch = /href="(\/assets\/v\/jiku-preview\.[^"]+\.css)"/.exec(pgHtml);
      expect(previewCssMatch).not.toBeNull();
      const previewCss = await readFile(join(outDir, previewCssMatch![1]!.slice(1)), "utf8");
      expect(previewCss).toContain("[data-ui-loader]");
      expect(previewCss).toContain("prefers-reduced-motion: reduce");

      // Docs rewrite relative internal .md links to clean site URLs, render Mermaid diagrams as SVGs, and emit Jiku view + .jiku source
      for (const relDoc of [
        "docs/grammar/index.html",
        "docs/ci-integration/index.html",
        "en/docs/ci-integration/index.html",
      ]) {
        const docHtml = await readFile(join(outDir, relDoc), "utf8");
        expect(docHtml).not.toMatch(/href="(?!https?:\/\/)[^"]*\.md(?:#[^"]*)?"/);
        expect(docHtml).toContain('data-doc-view-panel="markdown"');
        expect(docHtml).toContain('data-doc-view-panel="jiku"');
        expect(docHtml).toContain('data-doc-view-panel="source"');
        expect(docHtml).toContain('data-toggle-sidebar=""');
        expect(docHtml).toContain('data-toggle-toc=""');
      }

      for (const mermaidDoc of [
        "docs/layers/index.html",
        "docs/ci-integration/index.html",
        "en/docs/ci-integration/index.html",
        "docs/architecture/index.html",
        "docs/rationale/index.html",
        "docs/lowering/index.html",
        "docs/references/index.html",
        "docs/tooling/index.html",
      ]) {
        const docHtml = await readFile(join(outDir, mermaidDoc), "utf8");
        expect(docHtml).toContain('data-doc-mermaid="svg"');
        const mermaidFigures = [
          ...docHtml.matchAll(/<figure class="doc-diagram-figure"[\s\S]*?<\/figure>/g),
        ];
        expect(mermaidFigures.length).toBeGreaterThanOrEqual(1);
        for (const match of mermaidFigures) {
          expect(match[0]).toContain("<svg ");
          expect(match[0]).not.toContain("__JIKU_C_");
        }
      }

      for (const item of DOC_ITEMS.ja) {
        expect(existsSync(join(outDir, "docs-source", "ja", `${item.slug}.jiku`))).toBe(true);
      }
      for (const item of DOC_ITEMS.en) {
        expect(existsSync(join(outDir, "docs-source", "en", `${item.slug}.jiku`))).toBe(true);
      }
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

  test("invariants-domains preset triggers state_invariant_violation, decision_table_gap, and api_example_invalid in both locales", async () => {
    const { validateSpecJiku } = await import("@jiku-lang/jiku/spec-blocks");
    const { collectSpecLintWarnings } = await import("@jiku-lang/jiku/lint");
    const { PLAYGROUND_PRESETS } = await import("../src/playground-presets");
    const preset = PLAYGROUND_PRESETS.find((p) => p.id === "invariants-domains");
    expect(preset).toBeDefined();
    for (const locale of ["ja", "en"] as const) {
      const res = validateSpecJiku(preset!.source[locale], { allowTbd: true });
      expect(res.valid).toBe(true);
      expect(res.document).toBeDefined();
      const rules = new Set(collectSpecLintWarnings(res.document!).map((w) => w.rule));
      expect(rules.has("state_invariant_violation")).toBe(true);
      expect(rules.has("decision_table_gap")).toBe(true);
      expect(rules.has("api_example_invalid")).toBe(true);
    }
  });

  test("api-and-db preset exports OpenAPI 3.1.0 and SQL DDL cleanly, and Test Oracle extracts from workflow specs", async () => {
    const { validateSpecJiku } = await import("@jiku-lang/jiku/spec-blocks");
    const { collectSpecLintWarnings } = await import("@jiku-lang/jiku/lint");
    const { exportSpecToOpenApi, exportSpecToSqlDdl } = await import("@jiku-lang/jiku/exporters");
    const { extractSpecTestOracle } = await import("@jiku-lang/jiku/logic");
    const { PLAYGROUND_PRESETS } = await import("../src/playground-presets");

    const bridge = PLAYGROUND_PRESETS.find((p) => p.id === "api-and-db");
    expect(bridge).toBeDefined();
    for (const locale of ["ja", "en"] as const) {
      const res = validateSpecJiku(bridge!.source[locale], { allowTbd: true });
      expect(res.valid).toBe(true);
      expect(res.document).toBeDefined();
      expect(collectSpecLintWarnings(res.document!)).toEqual([]);

      const yamlOut = exportSpecToOpenApi(res.document!, { format: "yaml" });
      expect(yamlOut.operationCount).toBe(2);
      expect(yamlOut.text).toContain("openapi: 3.1.0");
      expect(yamlOut.text).toContain("/v1/orders");

      const jsonOut = exportSpecToOpenApi(res.document!, { format: "json" });
      expect(jsonOut.operationCount).toBe(2);
      expect(jsonOut.text).toContain('"openapi": "3.1.0"');

      for (const dialect of ["postgres", "mysql", "sqlite"] as const) {
        const ddl = exportSpecToSqlDdl(res.document!, { dialect });
        expect(ddl.tableCount).toBe(2);
        expect(ddl.sql).toContain("CREATE TABLE");
      }
    }

    const workflow = PLAYGROUND_PRESETS.find((p) => p.id === "expense-workflow");
    expect(workflow).toBeDefined();
    const wfDoc = validateSpecJiku(workflow!.source.en, { allowTbd: true }).document!;
    const oracle = extractSpecTestOracle(wfDoc);
    expect(oracle.decisionTables.length).toBeGreaterThanOrEqual(1);
    expect(oracle.stateMachines.length).toBeGreaterThanOrEqual(1);
    expect(oracle.stateMachines[0]!.coveringTraces.length).toBeGreaterThanOrEqual(1);
  });
});
