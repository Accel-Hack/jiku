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

scenario("table-charts", 1280, async (page, origin) => {
  await page.goto(origin + "/playground/?preset=charts");
  const charts = page.locator("#pg-output .pg-card svg:has(desc)");
  await charts.nth(2).waitFor();
  const editor = page.locator("#pg-editor");
  const source = await editor.inputValue();
  assert.match(await charts.last().textContent(), /38\.8%/);
  await editor.fill(source.replace('"480"', '"440"'));
  assert.match(await charts.last().textContent(), /39\.3%/);
  await editor.fill(source.replace("&DELIVERY#rates", "&DELIVERY#absent"));
  await page.locator(".pg-errors").filter({ hasText: "#absent" }).waitFor();
  assert.equal(await charts.count(), 2);
});
