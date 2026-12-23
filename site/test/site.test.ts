import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSite } from "../src/build";
import { EXAMPLE_ENTRIES } from "../src/examples-catalog";
import { DOC_ITEMS } from "../src/i18n";

describe("jiku-site zero-React static build", () => {
  test("builds all bilingual pages, docs with Mermaid SVGs, examples, playground bundle, and static asset files", async () => {
    const outDir = await mkdtemp(join(tmpdir(), "jiku-site-test-"));
    try {
      const result = await buildSite(outDir);
      expect(result.exampleCount).toBe(EXAMPLE_ENTRIES.length);
      expect(result.pageCount).toBe((4 + DOC_ITEMS.ja.length) * 2 + 1);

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

      for (const item of DOC_ITEMS.ja) {
        expect(existsSync(join(outDir, "docs", item.slug, "index.html"))).toBe(true);
      }
      for (const item of DOC_ITEMS.en) {
        expect(existsSync(join(outDir, "en", "docs", item.slug, "index.html"))).toBe(true);
      }

      for (const ex of EXAMPLE_ENTRIES) {
        expect(existsSync(join(outDir, "examples", `${ex.id}.html`))).toBe(true);
        const ext = ex.sourcePath.endsWith(".md") ? ".md" : ".jiku";
        expect(existsSync(join(outDir, "examples-source", `${ex.id}${ext}`))).toBe(true);
      }

      const homeHtml = await readFile(join(outDir, "index.html"), "utf8");
      expect(homeHtml).toContain('rel="canonical" href="https://jiku-lang.com/"');
      const enHome = await readFile(join(outDir, "en/index.html"), "utf8");
      expect(homeHtml).toContain("AI時代の仕様検証言語");
      expect(homeHtml).toContain("AIが書き、機械が検証し、人が決める。");
      expect(enHome).toContain("AI writes. Machines verify. Humans decide.");
      for (const html of [homeHtml, enHome]) {
        for (const pillar of ["AI-Native", "Verifiable", "Reviewable", "Executable"]) {
          expect(html).toContain(pillar);
        }
        expect(html).toContain("/playground/?preset=shipping-review");
        expect(html).toContain("npm install -D @jiku-lang/jiku");
        expect(html).toContain("npx jiku --version");
        expect(html).not.toContain("/tmp/jiku.tgz");
        const prices = JSON.parse(/data-shipping="([^"]+)"/.exec(html)![1]!.replaceAll("&quot;", '"'));
        const free = html === enHome ? "Free" : "無料";
        expect(prices[0][9]).toEqual(["$5", "$5"]);
        expect(prices[0][10]).toEqual([free, "$5"]);
        expect(prices[0][19]).toEqual([free, "$5"]);
        expect(prices[0][20]).toEqual([free, free]);
        expect(prices[1][15]).toEqual([free, free]);
      }
      expect(homeHtml).toContain('src="/assets/jiku-logo.svg"');
      expect(homeHtml).toContain('id="mobile-menu-toggle"');
      expect(homeHtml).toContain('id="mobile-nav-drawer"');
      // Header GitHub link must be an icon-only SVG link (no plain text regression)
      const ghHeaderMatch = homeHtml.match(
        /<a class="gh-link"[^>]*>([\s\S]*?)<\/a>/,
      );
      expect(ghHeaderMatch).not.toBeNull();
      expect(ghHeaderMatch![0]).toContain('aria-label="Jiku on GitHub"');
      expect(ghHeaderMatch![1]!.trim()).toMatch(/^<svg\b[\s\S]*<\/svg>$/);
      expect(homeHtml).toContain("state_transitions");
      expect(homeHtml).toContain("decision_table");
      expect(homeHtml).toContain("data_model");
      expect(homeHtml).toContain('data-showcase-root');
      expect(homeHtml).toContain('data-showcase-tab="decision-conflict"');
      expect(homeHtml).toContain('data-showcase-tab="state-invariants"');
      expect(homeHtml).toContain('data-showcase-tab="formal-verification"');
      expect(homeHtml).toContain('data-showcase-tab="markdown-embed"');
      expect(homeHtml).toContain('data-variant-btn="before"');
      expect(homeHtml).toContain('data-variant-btn="after"');
      expect(homeHtml).toContain('data-qs-tab="native"');
      expect(homeHtml).toContain('data-qs-tab="action"');
      expect(homeHtml).toContain('data-qs-tab="mcp"');
      expect(homeHtml).toContain('class="jk-code"');
      expect(homeHtml).toContain('Behavioral Diff');
      expect(homeHtml).toContain('data-home-diagram="workflow"');
      expect(homeHtml).toContain('data-home-diagram="layers"');
      expect(homeHtml).toContain("<svg ");
      for (const html of [homeHtml, enHome]) {
        expect(html).toContain('data-showcase-tab="formal-verification"');
        expect(html).toContain('data-qs-tab="mcp"');
        expect(html).toContain('data-qs-tab="studio"');
        expect(html).toContain('data-qs-tab="embed"');
        expect(html).toContain('jiku studio .');
        expect(html).toContain('data-home-visual-editor');
        expect(html).toContain('/docs/embedding-editor/');
        expect(html).toContain('tab=edit');
        expect(html).toContain('verify-certificate: &quot;true&quot;');
        expect(html).toContain('/docs/semantics/');
        expect(html).toContain('/playground/?preset=formal-verification');
        expect(html).toContain('sha256:');
        expect(html).toContain('data-subsumed="true"');
        expect(html).toContain('data-violation="true"');
      }

      // Every diagram/visual SVG emitted on home, docs, and examples must be responsive (max-width:100%;height:auto)
      for (const pageFile of [
        "index.html",
        "en/index.html",
        "examples/verify-quickstart.html",
        "examples/jiku-showcase.html",
        "docs/layers/index.html",
        "docs/architecture/index.html",
      ]) {
        const html = await readFile(join(outDir, pageFile), "utf8");
        const diagramSvgs = [...html.matchAll(/<svg\b[^>]*role="img"[^>]*>/g)].map((m) => m[0]);
        expect(diagramSvgs.length).toBeGreaterThan(0);
        for (const tag of diagramSvgs) {
          expect(tag).toContain("max-width:100%");
          expect(tag).toContain("height:auto");
        }
      }

      const pgHtml = await readFile(join(outDir, "playground/index.html"), "utf8");
      const pgScript = /src="(\/assets\/v\/playground\.[^"]+\.js)"/.exec(pgHtml);
      expect(pgScript).not.toBeNull();
      expect(existsSync(join(outDir, pgScript![1]!.slice(1)))).toBe(true);

      for (const mermaidDoc of [
        "docs/layers/index.html",
        "docs/semantics/index.html",
        "en/docs/semantics/index.html",
        "docs/embedding-editor/index.html",
        "en/docs/embedding-editor/index.html",
        "docs/ci-integration/index.html",
        "en/docs/ci-integration/index.html",
        "docs/architecture/index.html",
      ]) {
        const docHtml = await readFile(join(outDir, mermaidDoc), "utf8");
        expect(docHtml).not.toMatch(/href="(?!https?:\/\/)[^"]*\.md(?:#[^"]*)?"/);
        expect(docHtml).toContain('data-doc-mermaid="svg"');
        expect(docHtml).toContain('class="doc-toc"');
        expect(docHtml).toContain("<svg ");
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
      const warnings = collectSpecLintWarnings(res.document!, { locale });
      const rules = new Set(warnings.map((w) => w.rule));
      expect(rules.has("decision_table_conflict")).toBe(true);
      expect(rules.has("state_deadlock")).toBe(true);
      if (locale === "en") {
        for (const w of warnings) {
          expect(/[\u3040-\u30ff\u4e00-\u9faf]/.test(w.message)).toBe(false);
        }
      }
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
      const warnings = collectSpecLintWarnings(res.document!, { locale });
      const rules = new Set(warnings.map((w) => w.rule));
      expect(rules.has("state_invariant_violation")).toBe(true);
      expect(rules.has("decision_table_gap")).toBe(true);
      expect(rules.has("api_example_invalid")).toBe(true);
      if (locale === "en") {
        for (const w of warnings) {
          expect(/[\u3040-\u30ff\u4e00-\u9faf]/.test(w.message)).toBe(false);
        }
      }
    }
  });

  test("api-and-db preset exports OpenAPI 3.1.0 and SQL DDL cleanly", async () => {
    const { validateSpecJiku } = await import("@jiku-lang/jiku/spec-blocks");
    const { collectSpecLintWarnings } = await import("@jiku-lang/jiku/lint");
    const { exportSpecToOpenApi, exportSpecToSqlDdl } = await import("@jiku-lang/jiku/exporters");
    const { PLAYGROUND_PRESETS } = await import("../src/playground-presets");

    const bridge = PLAYGROUND_PRESETS.find((p) => p.id === "api-and-db");
    expect(bridge).toBeDefined();
    for (const locale of ["ja", "en"] as const) {
      const res = validateSpecJiku(bridge!.source[locale], { allowTbd: true });
      expect(res.valid).toBe(true);
      expect(res.document).toBeDefined();
      expect(collectSpecLintWarnings(res.document!)).toEqual([]);

      const yamlOut = exportSpecToOpenApi(res.document!, { format: "yaml" });
      expect(yamlOut.text).toContain("openapi: 3.1.0");
      expect(yamlOut.text).toContain("/orders");

      const sqlOut = exportSpecToSqlDdl(res.document!, { dialect: "postgres" });
      expect(sqlOut.sql).toContain("CREATE TABLE");
      expect(sqlOut.sql).toContain("orders");
    }
  });

  test("markdown-embed preset extracts and verifies embedded jiku blocks with zero warnings in both locales", async () => {
    const { validateJikuInput } = await import("@jiku-lang/jiku/spec-blocks");
    const { collectSpecLintWarnings } = await import("@jiku-lang/jiku/lint");
    const { PLAYGROUND_PRESETS } = await import("../src/playground-presets");

    const mdPreset = PLAYGROUND_PRESETS.find((p) => p.id === "markdown-embed");
    expect(mdPreset).toBeDefined();
    for (const locale of ["ja", "en"] as const) {
      const res = validateJikuInput(mdPreset!.source[locale], {
        allowTbd: true,
        filePath: "order-spec.md",
      });
      expect(res.valid).toBe(true);
      expect(res.document?.blocks.length).toBe(2);
      expect(collectSpecLintWarnings(res.document!)).toEqual([]);
    }
  });

  test("formal-verification preset produces SHA-256 certificate, subsumed rule, and verified CEGIS repair in both locales", async () => {
    const { validateSpecJiku } = await import("@jiku-lang/jiku/spec-blocks");
    const { collectSpecLintWarnings } = await import("@jiku-lang/jiku/lint");
    const { suggestSpecRepairs, verifySpecCertificate } = await import("@jiku-lang/jiku/logic");
    const { PLAYGROUND_PRESETS } = await import("../src/playground-presets");

    const preset = PLAYGROUND_PRESETS.find((p) => p.id === "formal-verification");
    expect(preset).toBeDefined();
    for (const locale of ["ja", "en"] as const) {
      const src = preset!.source[locale];
      const res = validateSpecJiku(src, { allowTbd: true });
      expect(res.valid).toBe(true);
      expect(res.document).toBeDefined();
      const warnings = collectSpecLintWarnings(res.document!, { locale });
      const rules = new Set(warnings.map((w) => w.rule));
      expect(rules.has("state_invariant_violation")).toBe(true);
      expect(rules.has("decision_table_subsumed_rule")).toBe(true);

      const cert = verifySpecCertificate(src, { allowTbd: true });
      expect(cert.verdict).toBe("failed");
      expect(cert.certificate_sha256).toMatch(/^[0-9a-f]{64}$/);

      const repairs = suggestSpecRepairs(res.document!);
      expect(repairs.verifiedCount).toBeGreaterThanOrEqual(1);
      expect(repairs.repairs.some((r) => r.verified && r.action === "add_transition_guard")).toBe(true);
    }
  });
});
