import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { scenario } from "./browser.mjs";

for (const locale of ["ja", "en"]) {
  const ja = locale === "ja";
  const home = ja ? "/" : "/en/";
  scenario("compare-" + locale, ja ? 390 : 1280, async (page, origin) => {
    await page.goto(origin + home + "playground/");
    await page.locator("#pg-compare").press("Enter");
    const left = page.getByRole("textbox", { name: ja ? "変更前" : "Before" });
    const right = page.getByRole("textbox", { name: ja ? "変更後" : "After" });
    const verdict = page.locator("#pg-verdict");
    const impact = async value => assert.equal(await verdict.getAttribute("data-impact"), value);
    await impact("impact");
    assert.match(await page.locator(".comparison ol").innerText(), /total=55/);
    const download = page.locator("#pg-download");
    const pending = page.waitForEvent("download");
    await download.click();
    const file = await pending;
    assert.equal(file.suggestedFilename(), "review.test.mjs");
    const code = await readFile(await file.path(), "utf8");
    assert.ok(code.includes("JIKU_ADAPTER") && code.includes("55") && code.includes("free"));
    await right.fill(await left.inputValue());
    assert.ok(await download.isDisabled());
    await impact("unchanged");
    await left.fill("");
    await impact("incomplete");
    assert.ok(await download.isDisabled());
    await left.fill("[spec");
    await impact("incomplete");
    assert.match(await page.locator(".comparison ol").innerText(), /invalid_source/);
    const source = `[spec TEAM] "Team"
version = 1

[[permission_matrix #access]] "Orders"
[role #buyer] "Buyer"
[action] "<img src=x>"
permissions.buyer = allow
`;
    await left.fill(source);
    await right.fill(source.replace("allow", "deny"));
    await impact("breaking");
    assert.match(await page.locator(".comparison ol").innerText(), /permission_revoked.*\n.*<img src=x>/s);
    assert.equal(await page.locator(".comparison img").count(), 0);
    await right.fill(source.replace("TEAM", "TEAM2"));
    await impact("incomplete");
    assert.match(await verdict.innerText(), /spec_key/);
    await page.locator("#pg-single").click();
    assert.equal(await left.isVisible(), false);
    await page.locator("#pg-compare").click();
    assert.equal(await left.inputValue(), source);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  });
}

for (const home of ["/", "/en/"]) {
  scenario(home === "/" ? "demos-ja" : "demos-en", 390, async (page, origin) => {
    for (const [id, witness, reason] of [
      ["permissions", "allow → deny", "permission_revoked"],
      ["payment", "confirm → ship", "invariant_violated"],
      ["api", "GET /orders → GET /v2/orders", "api_contract_removed"],
    ]) {
      await page.goto(origin + home);
      const button = page.locator('[data-demo="' + id + '"]');
      await button.press("Enter");
      assert.equal(await button.getAttribute("aria-pressed"), "true");
      assert.equal(await page.locator("[data-example]:visible").count(), 1);
      const panel = page.locator("#demo-" + id);
      assert.ok((await panel.innerText()).includes(witness));
      const toggle = panel.getByRole("checkbox");
      await toggle.uncheck();
      assert.ok(await panel.locator("[data-original]").isVisible());
      assert.ok(!await panel.locator("[data-applied]").isVisible());
      await toggle.check();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await panel.getByRole("link").click();
      await page.waitForURL(origin + home + "playground/?compare=" + id);
      assert.equal(await page.locator("#pg-verdict").getAttribute("data-impact"), "breaking");
      assert.ok((await page.locator(".comparison ol").innerText()).includes(reason));
      await page.locator("#pg-after").fill(await page.locator("#pg-before").inputValue());
      assert.equal(await page.locator("#pg-verdict").getAttribute("data-impact"), "unchanged");
    }
  });
}

for (const [locale, width] of [["ja", 390], ["en", 1280]]) {
  scenario("repair-" + locale, width, async (page, origin) => {
    const home = origin + (locale === "ja" ? "/" : "/en/");
    await page.goto(home);
    await page.locator('[data-demo="guard"]').click();
    const demo = page.locator("#demo-guard");
    const stage = demo.locator("[data-stage]:visible");
    const step = demo.locator(".repair-next");
    assert.match(await stage.innerText(), /confirm → ship/);
    await step.press("Enter");
    assert.equal(await stage.getAttribute("data-stage"), "1");
    assert.equal(await stage.getAttribute("data-impact"), "breaking");
    await step.press("Enter");
    assert.equal(await stage.getAttribute("data-impact"), "impact");
    await step.press("Enter");
    assert.equal(await stage.getAttribute("data-stage"), "0");
    await demo.getByRole("link").click();
    await page.waitForURL(home + "playground/?compare=guard");
    const output = page.locator(".comparison ol");
    const verdict = page.locator("#pg-verdict");
    const repair = page.locator("#pg-repair");
    assert.match(await output.innerText(), /baseline_invariant_violated/);
    await repair.click();
    assert.doesNotMatch(await output.innerText(), /baseline_invariant_violated/);
    assert.match(await output.innerText(), /invariant_violated/);
    await repair.click();
    assert.equal(await verdict.getAttribute("data-impact"), "impact");
    assert.doesNotMatch(await output.innerText(), /invariant_violated/);
    const after = page.locator("#pg-after");
    assert.match(await after.inputValue(), /confirmed, shipped/);
    await after.fill((await after.inputValue()) + "\nMy notes");
    assert.equal(await repair.isDisabled(), true);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  });
}
