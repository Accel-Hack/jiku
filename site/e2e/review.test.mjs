import assert from "node:assert/strict";
import { scenario } from "./browser.mjs";

async function fitsViewport(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(overflow <= 0, `horizontal overflow: ${overflow}px`);
}

for (const locale of ["ja", "en"]) {
  const ja = locale === "ja";
  const home = ja ? "/" : "/en/";
  const free = ja ? "無料" : "Free";
  for (const width of [390, 1280]) {
    scenario(`shipping-${locale}-${width}`, width, async (page, origin) => {
      await page.goto(origin + home);
      await fitsViewport(page);
      if (width === 390) {
        const menu = page.locator("#mobile-menu-toggle");
        await menu.press("Enter");
        assert.equal(await menu.getAttribute("aria-expanded"), "true");
        await page.keyboard.press("Escape");
        assert.equal(await menu.getAttribute("aria-expanded"), "false");
        assert.ok(await menu.evaluate(el => el === document.activeElement));
      }

      const tier = page.getByRole("combobox", { name: ja ? "会員区分" : "Membership" });
      const total = page.getByRole("slider", { name: ja ? "注文額" : "Order total" });
      const check = async (amount, before, after) => {
        assert.equal(await total.getAttribute("aria-valuetext"), "$" + amount);
        assert.equal(await page.locator("#old-fee").innerText(), before);
        assert.equal(await page.locator("#new-fee").innerText(), after);
      };
      await check(55, free, "$5");
      await tier.selectOption({ index: 1 });
      await check(55, free, free);
      await tier.selectOption({ index: 0 });
      await total.press("Home");
      for (let value = 40; value <= 70; value++) {
        if (value > 40) await total.press("ArrowRight");
        await check(value, value < 50 ? "$5" : free, value < 60 ? "$5" : free);
      }

      await page.locator(".shipping-body a").click();
      await page.waitForURL(origin + home + "playground/?preset=shipping-review");
      const impact = page.locator("[data-review-impact]");
      assert.match(await impact.innerText(), /55.*\$5/);
      await fitsViewport(page);
      const editor = page.getByRole("textbox", { name: ja ? "Jiku ソースエディタ" : "Jiku source editor" });
      const proposed = await editor.inputValue();
      await editor.fill(proposed.replaceAll("60", "50"));
      assert.match(await impact.innerText(), ja ? /送料の変更はありません/ : /No fee changes/);
      await editor.fill(proposed.replace("#shipping", "#other"));
      assert.match(await impact.innerText(), ja ? /比較不能/ : /Cannot compare/);
      await editor.fill("[spec");
      await page.locator(".pg-errors").waitFor();
      assert.equal(await impact.count(), 0);
      await editor.fill(proposed);
      await page.locator("#_pg-format-btn").click();
      assert.match(await impact.innerText(), /55.*\$5/);
      assert.ok((await editor.inputValue()).startsWith("# Shipping policy"));

      await page.locator('[data-tab="edit"]').click();
      assert.equal(await page.locator('[data-tab="edit"]').getAttribute("aria-pressed"), "true");
      const specEd = page.locator("#_pg-output jiku-spec-editor");
      await specEd.waitFor();
      await fitsViewport(page);
      const outcomeInput = specEd.locator('input[data-op="dt-outcome"][data-row="2"][data-col="0"]');
      await outcomeInput.fill("$7");
      assert.match(await editor.inputValue(), /"\$7"/);
      await page.locator('[data-tab="visual"]').click();
      assert.match(await impact.innerText(), /\$7/);
      await editor.fill(proposed);

      // Direct ?tab=edit load must keep live subscriptions intact (no reparenting disconnect bug)
      await page.goto(origin + home + "playground/?preset=shipping-review&tab=edit");
      await specEd.waitFor();
      await specEd.locator('input[data-op="dt-outcome"][data-row="2"][data-col="0"]').fill("$8");
      assert.match(await editor.inputValue(), /"\$8"/);
      const rmBtn = specEd.locator('[data-action="dt-rm-rule"][data-row="1"]');
      await rmBtn.scrollIntoViewIfNeeded();
      await rmBtn.click();
      assert.equal(await specEd.locator("tr[data-rule-row]").count(), 2);
      assert.doesNotMatch(await editor.inputValue(), /\| "free" \| >= 60/);
      await editor.fill(proposed);

      await page.locator('[data-tab="oracle"]').click();
      assert.equal(await page.locator('[data-tab="oracle"]').getAttribute("aria-pressed"), "true");
      assert.equal(await page.locator('[data-tab="visual"]').getAttribute("aria-pressed"), "false");
      const oracle = JSON.parse(await page.locator("#_pg-output code").innerText());
      assert.ok(oracle.decisionTables.length);
      await page.locator("#_pg-preset").selectOption("api-and-db");
      await page.locator('[data-tab="contracts"]').click();
      const contracts = await page.locator("#_pg-output").innerText();
      assert.match(contracts, /openapi: .*3\.1/i);
      assert.match(contracts, /CREATE TABLE/i);
      await page.locator('[data-tab="visual"]').click();
      await page.locator("#_pg-preset").selectOption("lint-demo");
      await page.locator(".pg-warnings").waitFor();
      assert.equal(await impact.count(), 0);
    });
  }
}

for (const [locale, width] of [["ja", 390], ["en", 1280]]) {
  scenario("expense-pr-" + locale, width, async (page, origin) => {
    const home = origin + (locale === "ja" ? "/" : "/en/");
    await page.goto(home + "#pr-review");
    const root = page.locator("#pr-review");
    const current = root.locator("[data-pr-result]:visible");
    const run = root.locator("[data-pr-run]");
    const grant = root.locator('input[value="1"]');
    const condition = root.locator('input[value="2"]');
    assert.equal(await current.locator("li").count(), 2);
    assert.ok(await run.isDisabled());
    await grant.check();
    await run.press("Enter");
    assert.equal(await current.locator("li").count(), 1);
    assert.doesNotMatch(await current.innerText(), /applicant = allow/);
    await condition.check();
    await run.click();
    assert.ok(await current.locator('[data-ready="true"]').isVisible());
    assert.equal(await current.locator("ins").count(), 1);
    await grant.uncheck();
    await run.click();
    assert.equal(await current.getAttribute("data-pr-result"), "2");
    await root.locator("[data-pr-reset]").click();
    assert.equal(await current.locator("li").count(), 2);
    assert.ok(!(await condition.isChecked()));
    await fitsViewport(page);
    await root.locator("a").click();
    await page.waitForURL(home + "docs/ci-integration/");
  });
}
