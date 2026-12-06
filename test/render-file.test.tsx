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
    expect(html).toContain("crud orders : CRU");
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
