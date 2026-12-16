import assert from "node:assert/strict";
import { scenario } from "./browser.mjs";

scenario("wasm-startup", 1280, async (page, origin) => {
  const wasm = page.waitForResponse(response => response.url().endsWith(".wasm"));
  await page.goto(origin + "/playground/");
  assert.ok((await wasm).ok());
  await page.locator("#pg-editor").waitFor();
  await page.locator("#pg-output .pg-card").first().waitFor();
  assert.equal(await page.locator(".pg-errors").count(), 0);
});
