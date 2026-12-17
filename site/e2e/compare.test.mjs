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
    await right.fill(await left.inputValue());
    await impact("unchanged");
    await left.fill("");
    await impact("incomplete");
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
