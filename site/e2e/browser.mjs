import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { after, before, test } from "node:test";
import { chromium, firefox, webkit } from "playwright-core";

const origin = "http://localhost";
const dist = resolve("site/dist");
const engine = process.env.JIKU_BROWSER ?? "chromium";
const driver = { chromium, firefox, webkit }[engine];
assert.ok(driver, `Unknown browser ${engine}`);
const artifacts = resolve(".work/browser", engine);
let browser;
before(async () => {
  browser = await driver.launch(engine !== "chromium" ? {} : process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : { channel: "chrome" });
});
after(async () => browser?.close());

export function scenario(name, width, run) {
  test(name, { timeout: 60000 }, async () => {
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const failures = [];
    page.on("pageerror", error => failures.push(error.message));
    // Serve the exact build output. External fonts and analytics stay offline.
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      const path = decodeURIComponent(url.pathname);
      const file = resolve(dist, "." + path, path.endsWith("/") ? "index.html" : "");
      try {
        assert.ok(file.startsWith(dist + sep));
        await route.fulfill({ path: file });
      } catch (error) {
        failures.push(`${path} — ${error.message}`);
        await route.abort();
      }
    });
    await context.tracing.start({ screenshots: true, snapshots: true });
    try {
      await run(page, origin);
      assert.deepEqual(failures, []);
    } catch (error) {
      await mkdir(artifacts, { recursive: true });
      await page.screenshot({ path: join(artifacts, name + ".png") });
      await context.tracing.stop({ path: join(artifacts, name + ".zip") });
      console.error(failures);
      throw error;
    } finally {
      await context.close();
    }
  });
}
