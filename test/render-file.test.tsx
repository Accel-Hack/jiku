import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { renderFile } from "@jiku-lang/jiku/render";

const SHOWCASE_JIKU = resolve(
  import.meta.dir,
  "../examples/jiku-showcase.jiku",
);

test("renderFile renders examples/jiku-showcase.jiku into standalone HTML with Jiku block source", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jiku-render-jiku-"));
  try {
    const outHtml = join(dir, "JIKU-SHOWCASE.html");
    await renderFile(SHOWCASE_JIKU, outHtml, { showSource: true });
    const html = readFileSync(outHtml, "utf8");

    expect(html).toContain("受注・決済ドメイン仕様書（Jiku 見本）");
    expect(html).toContain("注文と決済の多軸状態遷移");
    expect(html).toContain("購入画面遷移");
    expect(html).toContain("基幹物理 ER 図");
    expect(html).toContain("夜間売上集計・異常系 DLQ ジョブフロー");
    expect(html).toContain("機能とデータの CRUD 表");
    // --show-source embeds canonical Jiku block source rather than YAML
    expect(html).toContain("[[crud_matrix #order_crud]]");
    expect(html).toContain("access.orders = CRU");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rejects a custom shell without the HTML document boundary", async () => {
  const dir = mkdtempSync(join(tmpdir(), "jiku-render-"));
  try {
    await expect(renderFile(SHOWCASE_JIKU, join(dir, "page.html"), {
      HtmlShell: ({ children }) => <main>{children}</main>,
    })).rejects.toThrow("HtmlShell");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("supports customizable diagram tone prefix via renderFile option and display.tone_prefix", async () => {
  const { writeFileSync } = await import("node:fs");
  const { formatSpecJiku, parseSpecJiku } = await import(
    "@jiku-lang/jiku/spec-blocks"
  );
  const dir = mkdtempSync(join(tmpdir(), "jiku-render-tone-"));
  try {
    const input = join(dir, "TONE.jiku");
    const source = `[spec TONE] "Tone Prefix"
version = 1

[[diagram #inherited]] "Inherited"
source = """mermaid
flowchart LR
  A --> B
  class A acme-warning
"""

[[diagram #overridden]] "Overridden"
display.tone_prefix = custom_ui
source = """mermaid
flowchart LR
  A --> B
  class A custom_ui-info
"""

[[diagram #reset_default]] "Reset to default"
display.tone_prefix = jiku
source = """mermaid
flowchart LR
  A --> B
  class A jiku-success
"""
`;
    const parsed = parseSpecJiku(source);
    expect(formatSpecJiku(parsed)).toBe(source);

    writeFileSync(input, source, "utf8");
    const outHtml = join(dir, "TONE.html");
    await renderFile(input, outHtml, { diagramTonePrefix: "acme" });
    const html = readFileSync(outHtml, "utf8");
    expect(html).toContain('data-tone-prefix="acme"');
    expect(html).toContain('data-tone-prefix="custom_ui"');
    expect(html).toContain('data-tone-prefix="jiku"');
    expect(html.match(/data-tone-prefix="/g)).toHaveLength(3);

    // Default render without diagramTonePrefix omits data-tone-prefix on diagrams without display.tone_prefix
    const defaultHtml = join(dir, "DEFAULT.html");
    await renderFile(input, defaultHtml);
    const defaultMarkup = readFileSync(defaultHtml, "utf8");
    expect(defaultMarkup.match(/data-tone-prefix="/g)).toHaveLength(2);
    expect(defaultMarkup).not.toContain('data-tone-prefix="acme"');
    expect(defaultMarkup).toContain('data-tone-prefix="custom_ui"');
    expect(defaultMarkup).toContain('data-tone-prefix="jiku"');

    // Invalid prefixes are rejected by both renderFile and parseSpecJiku
    await expect(
      renderFile(input, join(dir, "BAD.html"), { diagramTonePrefix: "1bad" }),
    ).rejects.toThrow("diagramTonePrefix");
    await expect(
      renderFile(input, join(dir, "BAD2.html"), {
        diagramTonePrefix: "a".repeat(33),
      }),
    ).rejects.toThrow("diagramTonePrefix");
    expect(() =>
      parseSpecJiku(source.replace("custom_ui", "123-invalid")),
    ).toThrow();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("diagrams.js generates tone themeCSS with default jiku, CSS custom property, and explicit prefix override", async () => {
  await import("@jiku-lang/jiku/renderer/diagrams.js");
  const theme = (
    globalThis as unknown as {
      __jikuDiagramTheme: {
        readDiagramPalette: (
          styles: { fontFamily: string; getPropertyValue: (name: string) => string },
          tonePrefix?: string,
        ) => { tonePrefix: string };
        buildDiagramThemeCss: (palette: unknown, tonePrefix?: string) => string;
      };
    }
  ).__jikuDiagramTheme;

  const makeStyles = (vars: Record<string, string>) => ({
    fontFamily: "sans-serif",
    getPropertyValue: (name: string) => vars[name] ?? "",
  });

  const defaultPalette = theme.readDiagramPalette(makeStyles({}));
  expect(defaultPalette.tonePrefix).toBe("jiku");
  expect(theme.buildDiagramThemeCss(defaultPalette)).toContain(".jiku-warning");

  const cssPalette = theme.readDiagramPalette(
    makeStyles({ "--diagram-tone-prefix": '"brand-x"' }),
  );
  expect(cssPalette.tonePrefix).toBe("brand-x");
  expect(theme.buildDiagramThemeCss(cssPalette)).toContain(".brand-x-warning");

  const explicitPalette = theme.readDiagramPalette(
    makeStyles({ "--diagram-tone-prefix": "brand-x" }),
    "jiku",
  );
  expect(explicitPalette.tonePrefix).toBe("jiku");
  expect(theme.buildDiagramThemeCss(explicitPalette)).toContain(".jiku-info");

  const invalidPalette = theme.readDiagramPalette(
    makeStyles({ "--diagram-tone-prefix": "bad;color:red" }),
  );
  expect(invalidPalette.tonePrefix).toBe("jiku");
});
