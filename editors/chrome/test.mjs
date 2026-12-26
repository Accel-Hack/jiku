import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright-core";

const dist = resolve(".work/release/jiku-chrome");
const manifest = JSON.parse(await readFile(join(dist, "manifest.json"), "utf8"));
const [content] = manifest.content_scripts;
const store = resolve("editors/chrome/store");

test("Chrome Web Store listing files match the upload fields", async () => {
  async function png(name, width, height, transparent = false) {
    const bytes = await readFile(name);
    assert.equal(bytes.toString("hex", 0, 8), "89504e470d0a1a0a", name);
    assert.equal(bytes.toString("ascii", 12, 16), "IHDR", name);
    assert.equal(bytes.readUInt32BE(16), width, name);
    assert.equal(bytes.readUInt32BE(20), height, name);
    if (transparent) return;
    // The listing uses truecolor PNGs at 8 bits per RGB channel.
    assert.equal(bytes[24], 8, name);
    assert.equal(bytes[25], 2, name);
    for (let i = 8; i < bytes.length; i += 12 + bytes.readUInt32BE(i)) {
      assert.notEqual(bytes.toString("ascii", i + 4, i + 8), "tRNS", name);
    }
  }
  await png(join(dist, manifest.icons["128"]), 128, 128, true);
  await png(join(store, "promo-440x280.png"), 440, 280);
  const screenshots = await readdir(join(store, "screenshots"));
  assert.ok(screenshots.length >= 1 && screenshots.length <= 5);
  for (const name of screenshots) await png(join(store, "screenshots", name), 1280, 800);
  for (const lang of ["en", "ja"]) {
    const text = await readFile(join(store, "description-" + lang + ".txt"), "utf8");
    assert.ok(text.trim().length > 0 && text.length <= 16000);
  }
  assert.equal(await readFile(join(store, "README.md"), "utf8"), await readFile(join(store, "README.en.md"), "utf8"));
});

const viewer = `
  <div id="repos-sticky-header">
    <ul aria-label="File view" data-component="SegmentedControl">
      <li data-selected=""><button aria-pressed="true" data-telemetry-action="code_view.blob.select_code"><span><span data-text="Code">Code</span></span></button></li>
      <li><button aria-pressed="false">Blame</button></li>
    </ul>
    <span data-testid="blob-size"></span>
  </div>
  <div data-telemetry-action="code_view.blob.region">
    <section><div class="react-code-file-contents"></div></section>
  </div>`;

// Stand in for Chrome's message channel, running the packaged worker and WASM
// in a separate thread even where managed browsers disallow sideloading.
async function setup(page) {
  const worker = await readFile(join(dist, manifest.background.service_worker), "utf8");
  await page.route("**/*", async route => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().isNavigationRequest()) {
      return route.fulfill({ contentType: "text/html", body: '<!doctype html><html lang="en"><main></main></html>' });
    }
    if (path === "/worker.js") {
      return route.fulfill({ contentType: "text/javascript", body: `
        self.chrome = { runtime: {
          getURL: name => new URL(name, location.href).href,
          onMessage: { addListener: listener => {
            self.onmessage = event => listener(event.data, {}, result => event.ports[0].postMessage(result));
          }}
        }};
        ${worker}` });
    }
    if (path === "/jiku_wasm.wasm") {
      return route.fulfill({ path: join(dist, "jiku_wasm.wasm"), contentType: "application/wasm" });
    }
    throw new Error("Unexpected network request " + path);
  });
  await page.goto("https://github.com/example/jiku/tree/main/examples");
  await page.evaluate(() => {
    const worker = new Worker("/worker.js", { type: "module" });
    window.chrome.runtime = {
      sendMessage: data => new Promise(resolve => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = event => resolve(event.data);
        worker.postMessage(data, [port2]);
      }),
    };
  });
  await page.addStyleTag({ path: join(dist, content.css[0]) });
  await page.addScriptTag({ path: join(dist, content.js[0]) });
}

async function visit(page, file, text, textarea = false) {
  await page.evaluate(({ file, text, textarea, viewer }) => {
    history.pushState({}, "", "/example/repo/blob/feature/branch/" + file);
    document.querySelector("main").innerHTML = viewer;
    const source = document.querySelector(".react-code-file-contents");
    if (textarea) {
      const input = document.createElement("textarea");
      input.id = "read-only-cursor-text-area";
      input.value = text;
      source.append(input);
    } else {
      text.split("\n").forEach((line, index) => {
        const cell = document.createElement("div");
        cell.dataset.testid = "code-cell";
        cell.dataset.lineNumber = index + 1;
        cell.textContent = line;
        source.append(cell);
      });
    }
  }, { file, text, textarea, viewer });
}

test("GitHub file preview uses the packaged Jiku engine and preserves native views", { timeout: 45000 }, async t => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(content.matches, ["https://github.com/*"]);
  const browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : { channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "ja-JP", viewport: { width: 1024, height: 900 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(5000);
  await setup(page);
  const button = page.getByRole("button", { name: "Jiku", exact: true });
  const code = page.getByRole("button", { name: "Code", exact: true });
  const source = page.locator(".react-code-file-contents");
  const panel = page.locator("#jiku-preview");
  const sample = await readFile("examples/verify-quickstart.jiku", "utf8");

  await visit(page, "README.md", sample);
  assert.equal(await button.count(), 0);
  await visit(page, "注文%2Ejiku?plain=1#L3", sample);
  assert.equal(await button.count(), 1);
  assert.ok(await source.isVisible());
  assert.ok(await panel.isHidden());
  await button.press("Enter");
  await panel.locator("h2").waitFor();
  assert.equal(await panel.locator("h2").textContent(), "注文と送料の検証可能な仕様");
  assert.ok(await source.isHidden());
  assert.equal(await code.getAttribute("aria-pressed"), "false");
  assert.equal(await button.getAttribute("aria-pressed"), "true");
  assert.equal(await panel.locator("article > details").count(), 3);
  assert.equal(await panel.locator("td.outcome").first().textContent(), "無料");
  await panel.locator("img").evaluate(image => image.decode());
  assert.match(await panel.locator("article").textContent(), /550円/);
  await code.click();
  assert.ok(await source.isVisible());
  assert.ok(await panel.isHidden());
  assert.equal(await code.getAttribute("aria-pressed"), "true");

  await visit(page, "shipping.jiku", await readFile(join(store, "shipping.jiku"), "utf8"));
  await button.click();
  await panel.locator("h2").waitFor();
  assert.equal(await panel.locator("article > details").count(), 2);
  assert.equal(await panel.locator("td.outcome").last().textContent(), "$5");
  await panel.locator("img").evaluate(image => image.decode());
  await code.click();

  const charts = await readFile("examples/charts.jiku", "utf8");
  await visit(page, "charts.jiku", charts);
  await button.click();
  await panel.locator("#share img").waitFor();
  assert.deepEqual(await panel.locator("article > details").evaluateAll(nodes => nodes.map(n => n.id)),
    ["rates", "prices", "days", "share"]);
  assert.equal(await panel.locator("img").count(), 3);
  await panel.locator("img").evaluateAll(images => Promise.all(images.map(image => image.decode())));
  await panel.locator("#share").evaluate(section => { section.open = false; });
  await page.evaluate(() => { location.hash = "share"; });
  await page.waitForFunction(() => {
    const section = document.querySelector("#jiku-preview").shadowRoot.getElementById("share");
    return section.open && section.getBoundingClientRect().top < innerHeight;
  });
  await code.click();
  const numeric = `[spec SALES] "Data"
version = 1

[[x-ah.divisions #sales]] "Summary"
"列" = ["Sales"]
"10" = [100000000]
"2" = [1]

[[x-chart #share]] "Pie"
type = pie
source = &#sales
series = ["Sales"]
`;
  await visit(page, "numeric.jiku", numeric);
  await button.click();
  await panel.locator("#share img").waitFor();
  assert.deepEqual(await panel.locator("#sales tbody th").allTextContents(), ["10", "2"]);
  const pixel = await panel.locator("#share img").evaluate(async image => {
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0);
    return Array.from(ctx.getImageData(240, 200, 1, 1).data);
  });
  assert.deepEqual(pixel, [37, 99, 235, 255]);
  await code.click();
  await visit(page, "broken.jiku", charts.replace("DELIVERY#rates", "DELIVERY#missing"));
  await button.click();
  await panel.locator("aside").waitFor();
  assert.match(await panel.locator("aside").textContent(), /#missing/);
  assert.match(await panel.locator("#prices").textContent(), /spec:\/\/DELIVERY#missing/);
  assert.equal(await panel.locator("img").count(), 2);
  await code.click();

  await visit(page, "showcase.jiku", await readFile("examples/jiku-showcase.jiku", "utf8"), true);
  await button.click();
  await panel.locator("h2").waitFor();
  assert.equal(await panel.locator("article > details").count(), 8);
  assert.match(await panel.locator("article").textContent(), /POST \/orders/);
  assert.match(await panel.locator("article").textContent(), /tenant_id/);
  await page.evaluate(() => document.documentElement.dataset.colorMode = "dark");
  await page.locator('#jiku-preview[data-theme="dark"] article').waitFor();
  await page.getByRole("button", { name: "Blame" }).click();
  assert.ok(await source.isVisible());

  const report = `[spec SAMPLE] "月次サンプル"
version = 1
type = report

[[x-ah.divisions #totals]] "収支"
"対象期間" = ["2026-04", "2026-04"]
"売上と費用の棒グラフ" = "売上 ■■■■"
"列" = ["売上", "費用", "差引"]
"開発" = [12000, 15000, -3000]
"合計" = [12000, 15000, -3000]
"費用内訳の列" = ["費目", "費用"]

[division #dev] "開発"
"費用内訳" = [["設備", 15000]]

[[x-ah.engineers #people]] "売上"
"列" = ["売上", "開発"]
"担当別" = { "甲" = [12000, 12000] }
"担当の補足" = [["甲", "兼務"]]
"合計" = [12000, 12000]
"担当別の棒グラフ" = "甲 ■■■■"
"明細の列" = ["担当", "売上"]
"明細" = [["甲", 12000]]

[[x-chart #bar]] "売上と費用"
type = bar
source = &SAMPLE#totals
series = ["売上", "費用"]`;
  await visit(page, "test.jiku", report);
  await page.evaluate(() => {
    history.pushState({}, "", location.pathname.replace("/blob/", "/blame/"));
    for (const item of document.querySelectorAll("ul > li")) {
      const selected = item.textContent === "Blame";
      item.toggleAttribute("data-selected", selected);
      item.querySelector("button").setAttribute("aria-pressed", String(selected));
    }
  });
  const blame = page.getByRole("button", { name: "Blame" });
  await button.click();
  assert.equal(await blame.getAttribute("aria-pressed"), "false");
  await panel.locator(".ledger").first().waitFor();
  await panel.locator("#bar img").evaluate(image => image.decode());
  const totals = panel.getByRole("table", { name: "収支" });
  const sections = panel.locator("article > details");
  const order = section => section.locator(":scope > div > .properties, :scope > div > .scroll")
    .evaluateAll(nodes => nodes.map(node => node.className));
  assert.deepEqual(await order(sections.nth(0)), ["properties", "scroll"]);
  assert.deepEqual(await order(sections.nth(1)), ["scroll", "properties"]);
  assert.ok(await panel.getByText("売上 ■■■■").isVisible());
  assert.deepEqual(await totals.locator(":scope > thead th").allTextContents(), ["事業部", "売上", "費用", "差引"]);
  assert.deepEqual(await totals.locator(".total td").allTextContents(), ["12,000", "15,000", "-3,000"]);
  assert.equal(await totals.locator(".total .negative").count(), 1);
  assert.equal(await panel.locator(".metadata").textContent(), "2026年4月");
  assert.ok(await panel.getByText("設備").isHidden());
  await totals.getByRole("button", { name: "開発" }).click();
  assert.ok(await panel.getByText("設備").isVisible());
  assert.ok(await panel.getByText("兼務").isVisible());
  await panel.getByText("売上明細").click();
  assert.equal(await panel.getByRole("table", { name: "明細" }).locator("td.number").textContent(), "12,000");
  await blame.click();
  assert.ok(await source.isVisible());
  assert.equal(await blame.getAttribute("aria-pressed"), "true");
  assert.equal(await code.getAttribute("aria-pressed"), "false");

  await visit(page, "bad.jiku", "bad input");
  await button.click();
  await panel.locator("aside").waitFor();
  assert.match(await panel.locator("aside").textContent(), /L1:/);
  await code.click();
  assert.ok(await source.isVisible());

  // A virtualized fragment must never masquerade as a complete specification.
  await visit(page, "partial.jiku", sample);
  await page.evaluate(() => { document.querySelector('[data-testid="blob-size"]').textContent = "120 lines"; });
  await button.click();
  await panel.getByText(/全文を読み取れません/).waitFor();
  await page.evaluate(sample => {
    const main = document.querySelector("main");
    const app = document.createElement("react-app");
    app.setAttribute("initial-path", location.pathname);
    app.setAttribute("app-name", "code-view");
    const data = document.createElement("script");
    data.type = "application/json";
    data.dataset.target = "react-app.embeddedData";
    data.textContent = JSON.stringify({ payload: {
      "codeViewBlobLayoutRoute.StyledBlob": { rawLines: sample.split("\n") },
    } });
    app.append(data, ...main.childNodes);
    main.append(app);
  }, sample);
  await code.click();
  await button.click();
  await panel.locator("h2").waitFor();
  await page.evaluate(() => { location.hash = "L4"; });
  await source.waitFor();
  assert.equal(await button.count(), 1);

  const hostile = sample.replace("注文と送料の検証可能な仕様", "<img src=x onerror=alert(1)>");
  await visit(page, "title.jiku", hostile);
  await button.click();
  await panel.locator("h2").waitFor();
  assert.equal(await panel.locator("h2").textContent(), "<img src=x onerror=alert(1)>");
  assert.equal(await panel.locator("h2 img").count(), 0);
  await page.evaluate(() => history.pushState({}, "", "/example/repo/tree/main"));
  assert.equal(await button.count(), 0);
  assert.ok(await source.isVisible());
  assert.deepEqual(errors, []);
});

test("PR changes compare whole revisions, including additions and deletions", { timeout: 30000 }, async t => {
  const browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : { channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "ja-JP" });
  page.setDefaultTimeout(5000);
  await setup(page);
  const sample = await readFile("examples/verify-quickstart.jiku", "utf8");
  const base = "a".repeat(40);
  const head = "b".repeat(40);
  const requests = [];
  await page.route("https://github.com/example/repo/blob/**", async route => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname);
    requests.push(path);
    const old = path.includes(base);
    if ((old && path.endsWith("new.jiku")) || (!old && path.endsWith("old.jiku"))) {
      return route.fulfill({ status: 404, body: "" });
    }
    if (path.endsWith("unavailable.jiku")) return route.fulfill({ status: 403, body: "" });
    const text = old ? sample : sample.replaceAll("550円", "800円").replace("注文確定", "変更したイベント");
    const payload = { "codeViewBlobLayoutRoute.StyledBlob": { rawLines: text.split("\n") } };
    return route.fulfill({ contentType: "text/html", body:
      `<script type="application/json" data-target="react-app.embeddedData">{"payload":{}}</script>
       <script type="application/json" data-target="react-app.embeddedData">${JSON.stringify({ payload })}</script>` });
  });

  const data = { payload: { pullRequestsLayoutRoute: { pullRequest: { number: 8, baseSha: base, headSha: head } } } };
  await page.evaluate(({ data, base, head }) => {
    history.pushState({}, "", "/example/repo/pull/8/changes");
    document.querySelector("main").innerHTML = `
      <react-app initial-path="/example/repo/pull/8/changes">
        <script type="application/json" data-target="react-app.embeddedData">${JSON.stringify(data)}</script>
        <div data-testid="diff-file-header"><h3><a href="#diff-01" title="仕様/注文 #1.jiku">注文 #1.jiku</a></h3></div>
        <div data-testid="diff-file-header" data-path="README.md"></div>
        <div class="js-file-header" data-path="new.jiku"></div>
        <div class="js-file-header" data-path="old.jiku"></div>
        <div class="js-file-header" data-path="unavailable.jiku"></div>
      </react-app>
      <template><div src="/example/repo/pull/8/show_toc?sha1=${base}&sha2=${head}"></div></template>`;
  }, { data, base, head });
  const buttons = page.getByRole("button", { name: "Jiku 差分" });
  const previews = page.getByRole("button", { name: "Jiku で表示" });
  await buttons.first().waitFor();
  assert.equal(await buttons.count(), 4);
  assert.equal(await previews.count(), 4);
  assert.equal(requests.length, 0);
  await buttons.first().click();
  const modal = page.locator("#jiku-diff");
  await modal.locator("article").waitFor();
  assert.equal(requests.length, 2);
  assert.ok(requests.every(path => path.endsWith("/仕様/注文 #1.jiku")));
  assert.match(await modal.locator("pre.removed").first().textContent(), /550円/);
  assert.match(await modal.locator("pre.added").first().textContent(), /800円/);
  assert.match(await modal.locator("article").textContent(), /550円 → 800円/);
  await modal.locator("img").evaluate(image => image.decode());
  await page.keyboard.press("Escape");
  await modal.waitFor({ state: "detached" });

  // Signed-in Changes also uses plain text split over spans, without data-path.
  await page.evaluate(() => document.querySelector("react-app").insertAdjacentHTML("beforeend", `
    <div role="tree"><span>書類/収支.jiku</span></div>
    <label role="menuitem"><input type="checkbox">.jiku&nbsp;<span>(1)</span></label>
    <div id="plain"><button>⌄</button><span><span>書類/</span><span>収支.jiku</span></span>
      <button>Copy</button><span>+72</span><button>Viewed</button></div>
    <div data-testid="diff-file-header-container"><div data-testid="diff-file-header">
      <button>Collapse</button><span>書類/</span><span>別紙.jiku</span><button>Viewed</button>
    </div></div>
    <div><span title="書類/見切れ.jiku">書類/見…</span><button>Viewed</button></div>
    <table><tr><td>unrelated.jiku</td></tr></table>
    <div class="markdown-body">another.jiku</div>`));
  await page.locator('#plain .jiku-preview-button[data-jiku-file="書類/収支.jiku"]').waitFor();
  assert.equal(await page.locator('.jiku-diff-button[data-jiku-file="書類/別紙.jiku"]').count(), 1);
  assert.equal(await buttons.count(), 7);
  assert.equal(await previews.count(), 7);
  assert.equal(requests.length, 2);
  await page.locator("#plain .jiku-preview-button").click();
  await modal.locator("article").waitFor();
  assert.equal(requests.at(-1), "/example/repo/blob/" + head + "/書類/収支.jiku");
  assert.equal(requests.length, 3);
  assert.match(await modal.locator("strong code").first().textContent(), /変更後 · bbbbbbb/);
  assert.match(await modal.locator("article").textContent(), /800円/);
  assert.equal(await modal.locator("pre.removed").count(), 0);
  await page.keyboard.press("Escape");
  await modal.waitFor({ state: "detached" });
  await page.locator('.jiku-preview-button[data-jiku-file="old.jiku"]').click();
  await modal.locator("article").waitFor();
  assert.match(await modal.locator("strong code").first().textContent(), /削除前 · aaaaaaa/);
  assert.match(await modal.locator("article").textContent(), /550円/);
  await page.keyboard.press("Escape");
  await modal.waitFor({ state: "detached" });
  assert.equal(await buttons.count(), 7);

  // A preview can use a known head alone even if the PR omits its base.
  await page.evaluate(head => {
    const pr = { number: 8, headRefOid: head };
    document.querySelector("react-app script").textContent =
      JSON.stringify({ payload: { pullRequestsLayoutRoute: { pullRequest: pr } } });
  }, head);
  await page.locator("#plain .jiku-preview-button").click();
  await modal.locator("article").waitFor();
  assert.match(await modal.locator("article").textContent(), /800円/);
  await page.keyboard.press("Escape");
  await modal.waitFor({ state: "detached" });

  await page.evaluate(() => {
    history.pushState({}, "", "/example/repo/pull/8/files");
    document.querySelector("main").append(document.querySelector("template").content);
  });
  for (const [file, label] of [["new", "追加 3"], ["old", "削除 3"], ["unavailable", "GitHub HTTP 403"]]) {
    await page.locator(`.jiku-diff-button[data-jiku-file="${file}.jiku"]`).click();
    await modal.getByText(label, { exact: file !== "unavailable" }).waitFor();
    await modal.getByRole("button", { name: "GitHub の差分に戻る" }).click();
    await modal.waitFor({ state: "detached" });
  }
});

test("PR whole-file hunks render offline and incomplete diffs require full revisions", { timeout: 30000 }, async t => {
  const browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : { channel: "chrome" });
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "ja-JP" });
  page.setDefaultTimeout(5000);
  await setup(page);
  const traffic = [];
  await page.route("**/example/repo/**", route => {
    traffic.push(route.request().url());
    return route.fulfill({ status: 403, body: "" });
  });
  const sample = (await readFile("examples/verify-quickstart.jiku", "utf8")).trimEnd();
  await page.evaluate(sample => {
    history.pushState({}, "", "/example/repo/pull/8/changes");
    window.sent = [];
    const send = window.chrome.runtime.sendMessage;
    window.chrome.runtime.sendMessage = data => {
      window.sent.push(data);
      return send(data);
    };
    const main = document.querySelector("main");
    for (const name of ["added", "removed", "missing", "modified", "duplicate"]) {
      const old = name === "removed";
      const lines = sample.split("\n");
      const header = old ? "@@ -1," + lines.length + " +0,0 @@"
        : name === "modified" ? "@@ -2,4 +2,4 @@" : "@@ -0,0 +1," + lines.length + " @@";
      const file = document.createElement("section");
      file.id = name;
      file.innerHTML = '<div><button>⌄</button><span>仕様/' + name + '.jiku</span><button>Viewed</button></div><table></table>';
      const table = file.querySelector("table");
      table.insertRow().insertCell().textContent = header;
      lines.forEach((line, index) => {
        if (name === "missing" && index === 3) return;
        const row = table.insertRow();
        const label = row.insertCell();
        label.dataset.lineNumber = name === "duplicate" && index === 3 ? "3" : String(index + 1);
        label.textContent = label.dataset.lineNumber;
        const cell = row.insertCell();
        if (old) {
          cell.innerHTML = '<span class="blob-code-inner" data-code-marker="-"></span>';
          cell.firstChild.textContent = line;
        } else {
          cell.className = "diff-text";
          cell.innerHTML = '<span aria-hidden="true">+</span><code></code>';
          cell.lastChild.textContent = line;
        }
        if (index === 5) table.insertRow().insertCell().innerHTML = '<div class="markdown-body">review</div>';
      });
      main.append(file);
    }
  }, sample);
  const modal = page.locator("#jiku-diff");
  for (const name of ["added", "removed"]) {
    for (const mode of ["preview", "diff"]) {
      await page.locator("#" + name + " .jiku-" + mode + "-button").click();
      await modal.locator("h2").waitFor();
      await modal.getByText(/PR の差分から表示/).waitFor();
      const sent = await page.evaluate(() => window.sent.at(-1));
      const removed = name === "removed";
      if (mode === "preview") assert.equal(sent.source, sample);
      else {
        assert.equal(sent.comparison.before, removed ? sample : null);
        assert.equal(sent.comparison.after, removed ? null : sample);
        assert.match(await modal.locator("article").textContent(), removed ? /削除 3/ : /追加 3/);
      }
      await page.keyboard.press("Escape");
      await modal.waitFor({ state: "detached" });
    }
  }
  assert.deepEqual(traffic, []);
  for (const name of ["missing", "modified", "duplicate"]) {
    await page.locator("#" + name + " .jiku-preview-button").click();
    await modal.getByText(/GitHub HTTP 403/).waitFor();
    assert.equal(await modal.locator("article").count(), 0);
    await page.keyboard.press("Escape");
    await modal.waitFor({ state: "detached" });
  }
  assert.equal(traffic.length, 3);
  assert.equal(await page.evaluate(() => window.sent.length), 4);

  // A plain numbered view without a table still preserves indentation and blank lines.
  await page.evaluate(sample => {
    const rows = sample.split("\n");
    const view = document.createElement("pre");
    view.textContent = "@@ -0,0 +1," + rows.length + " @@\n" +
      rows.map((line, i) => (i + 1) + "\t+ " + line).join("\n");
    document.querySelector("#added table").replaceWith(view);
  }, sample);
  await page.locator("#added .jiku-preview-button").click();
  await modal.locator("h2").waitFor();
  assert.equal(await page.evaluate(() => window.sent.at(-1).source), sample);
  assert.equal(traffic.length, 3);
});
