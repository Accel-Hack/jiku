import assert from "node:assert/strict";
import { scenario } from "./browser.mjs";

scenario("wasm-startup", 1280, async (page, origin) => {
  const wasm = page.waitForResponse(response => response.url().endsWith(".wasm"));
  await page.goto(origin + "/playground/");
  assert.ok((await wasm).ok());
  await page.locator("#_pg-editor").waitFor();
  await page.locator("#_pg-output .pg-card").first().waitFor();
  assert.equal(await page.locator(".pg-errors").count(), 0);
});

scenario("table-charts", 1280, async (page, origin) => {
  await page.goto(origin + "/playground/?preset=charts");
  const charts = page.locator("#_pg-output .pg-card svg:has(desc)");
  await charts.nth(2).waitFor();
  const editor = page.locator("#_pg-editor");
  const source = await editor.inputValue();
  await editor.fill(source.replace('"spec://DELIVERY#rates"', "&#rates"));
  await page.locator("#_pg-format-btn").click();
  assert.equal(await editor.inputValue(), source);
  assert.match(await charts.last().textContent(), /38\.8%/);
  await editor.fill(source.replace('"480"', '"440"'));
  assert.match(await charts.last().textContent(), /39\.3%/);
  await editor.fill(source.replace("DELIVERY#rates", "DELIVERY#absent"));
  await page.locator(".pg-errors").filter({ hasText: "#absent" }).waitFor();
  assert.equal(await charts.count(), 2);
  assert.equal(await page.locator("#_pg-output #prices pre").count(), 1);
  await editor.fill(source.replace('type = "bar"', 'type = "bar"\nlabel = ? "choose a column"'));
  await page.locator(".pg-errors").filter({ hasText: "JIKU_UNRESOLVED_TBD" }).waitFor();
  assert.equal(await charts.count(), 0);
  const unresolved = await editor.inputValue();
  await page.locator("#_pg-format-btn").click();
  assert.equal(await editor.inputValue(), unresolved);
});

scenario("chart-language-and-anchors", 1280, async (page, origin) => {
  await page.goto(origin + "/en/playground/?preset=charts");
  const editor = page.locator("#_pg-editor");
  const chart = page.locator("#_pg-output #share svg");
  await chart.waitFor();
  assert.equal(await chart.evaluate(el => el.closest("[lang]").lang), "ja");
  assert.match(await page.locator(".pg-warnings li").first().textContent(), /Extension block/);
  const original = await editor.inputValue();
  await editor.fill(original.replace("#prices", "#pg-editor"));
  await page.locator("#_pg-output #pg-editor svg").waitFor();
  assert.equal(await page.locator("#pg-editor").count(), 1);
  assert.equal(await page.evaluate(() => document.getElementById("pg-editor").className), "pg-card");
});
