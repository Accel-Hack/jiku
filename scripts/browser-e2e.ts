/**
 * Browser end-to-end check of the rendered examples.
 *
 * Renders every example page to static HTML, opens it in headless Chrome at a
 * desktop and a phone width through the DevTools protocol (no extra
 * dependency), and checks what unit tests cannot see: script errors, CSP
 * violations, horizontal overflow, blocks that are missing or collapsed, and
 * images that fail to load. Screenshots go to .work/e2e/ for review.
 *
 *   bun scripts/browser-e2e.ts                 # every example
 *   CHROME_PATH=/path/to/chrome bun scripts/browser-e2e.ts examples/review.jiku
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { writeSpecDiffHtml } from "../src/diff-report";
import { writePlaygroundFile } from "../src/playground";
import { renderFile } from "../src/render";
import { buildSpecSite } from "../src/site";
import { diffSpecSources } from "../src/tools/diff";

export type Viewport = { name: string; width: number; height: number; mobile: boolean };

export const viewports: readonly Viewport[] = [
  { name: "pc", width: 1280, height: 900, mobile: false },
  { name: "mobile", width: 390, height: 844, mobile: true },
];

/** What the page reports about itself after loading. */
export type PageState = {
  overflow: number;
  missingBlocks: string[];
  collapsedBlocks: string[];
  imagesWithoutAlt: number;
  brokenImages: string[];
  missingDrawings: string[];
};

/** Findings for one page at one viewport; an empty list means it passed. */
export function pageProblems(state: PageState, errors: readonly string[]): string[] {
  const problems = [...errors];
  // One pixel of slack absorbs sub-pixel rounding of the scroll width.
  if (state.overflow > 1) problems.push(`page scrolls horizontally by ${state.overflow}px`);
  if (state.missingBlocks.length) problems.push(`blocks not rendered: ${state.missingBlocks.join(", ")}`);
  if (state.collapsedBlocks.length) problems.push(`blocks with no height: ${state.collapsedBlocks.join(", ")}`);
  if (state.imagesWithoutAlt) problems.push(`${state.imagesWithoutAlt} images without alt text`);
  if (state.brokenImages.length) problems.push(`images that failed to load: ${state.brokenImages.join(", ")}`);
  if (state.missingDrawings.length) problems.push(`embedded SVG missing or empty: ${state.missingDrawings.join(", ")}`);
  return problems;
}

const root = resolve(import.meta.dir, "..");

function findChrome(): string {
  const candidates = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    ...["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome"].map((name) =>
      Bun.which(name),
    ),
  ];
  const found = candidates.find((path): path is string => !!path && Bun.file(path).size > 0);
  if (!found) throw new Error("Chrome not found. Set CHROME_PATH.");
  return found;
}

type Message = { id?: number; method?: string; params?: any; result?: any; error?: { message: string }; sessionId?: string };

/** A minimal DevTools protocol client over the browser WebSocket. */
class Cdp {
  private next = 1;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  private listeners = new Set<(message: Message) => void>();
  private constructor(private socket: WebSocket) {
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data)) as Message;
      if (message.id !== undefined) {
        const waiter = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) waiter?.reject(new Error(message.error.message));
        else waiter?.resolve(message.result);
      } else for (const listener of this.listeners) listener(message);
    });
  }

  static async connect(url: string): Promise<Cdp> {
    const socket = new WebSocket(url);
    await new Promise((ok, fail) => {
      socket.addEventListener("open", ok, { once: true });
      socket.addEventListener("error", () => fail(new Error(`cannot connect to ${url}`)), { once: true });
    });
    return new Cdp(socket);
  }

  send(method: string, params: object = {}, sessionId?: string): Promise<any> {
    const id = this.next++;
    this.socket.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }

  on(listener: (message: Message) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  close() {
    this.socket.close();
  }
}

export async function launchChrome(profile: string) {
  const chrome = spawn(
    findChrome(),
    [
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-gpu",
      "--hide-scrollbars",
      // The pages are generated by this script. CI containers and nested
      // sandboxes cannot start Chrome's own sandbox.
      "--no-sandbox",
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  const url = await new Promise<string>((ok, fail) => {
    let buffered = "";
    const timer = setTimeout(() => fail(new Error("Chrome did not start")), 30_000);
    chrome.stderr.on("data", (chunk: Buffer) => {
      buffered += chunk.toString();
      const match = /DevTools listening on (ws:\/\/\S+)/.exec(buffered);
      if (match) {
        clearTimeout(timer);
        ok(match[1]!);
      }
    });
    chrome.on("exit", () => fail(new Error(`Chrome exited: ${buffered}`)));
  });
  return { chrome, cdp: await Cdp.connect(url) };
}

function pageStateScript(blockIds: readonly string[]): string {
  return `(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const ids = ${JSON.stringify(blockIds)};
    const sections = [...document.querySelectorAll("section[data-block-type]")];
    return {
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      missingBlocks: ids.filter((id) => !document.getElementById(id)),
      collapsedBlocks: sections.filter((s) => s.getBoundingClientRect().height < 8).map((s) => s.id),
      missingDrawings: sections.filter(s => s.dataset.blockType === "embedded_diagram").filter(s => {
        const svg = s.querySelector("figure[data-embedded-mode] svg[role=img]");
        return !svg || !svg.getAttribute("aria-label") || svg.getBBox().width <= 0 || svg.getBBox().height <= 0;
      }).map(s => s.id),
      imagesWithoutAlt: [...document.images].filter((i) => !i.hasAttribute("alt")).length,
      brokenImages: [...document.images].filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.alt || i.src.slice(0, 60)),
    };
  })()`;
}

export async function checkPage(cdp: Cdp, file: string, blockIds: readonly string[], viewport: Viewport, shots: string) {
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  const errors: string[] = [];
  let loaded!: () => void;
  const load = new Promise<void>((ok) => (loaded = ok));
  const off = cdp.on((message) => {
    if (message.sessionId !== sessionId) return;
    if (message.method === "Page.loadEventFired") loaded();
    if (message.method === "Runtime.exceptionThrown")
      errors.push(`script error: ${message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text}`);
    if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error")
      errors.push(`console.error: ${message.params.args.map((a: any) => a.value ?? a.description).join(" ")}`);
    if (message.method === "Log.entryAdded" && message.params.entry.level === "error")
      errors.push(`${message.params.entry.source}: ${message.params.entry.text}`);
  });
  try {
    for (const domain of ["Page", "Runtime", "Log"]) await cdp.send(`${domain}.enable`, {}, sessionId);
    await cdp.send(
      "Emulation.setDeviceMetricsOverride",
      { width: viewport.width, height: viewport.height, deviceScaleFactor: viewport.mobile ? 2 : 1, mobile: viewport.mobile },
      sessionId,
    );
    await cdp.send("Page.navigate", { url: pathToFileURL(file).href }, sessionId);
    await Promise.race([load, Bun.sleep(30_000).then(() => Promise.reject(new Error("page did not load")))]);
    const { result, exceptionDetails } = await cdp.send(
      "Runtime.evaluate",
      { expression: pageStateScript(blockIds), awaitPromise: true, returnByValue: true },
      sessionId,
    );
    if (exceptionDetails) throw new Error(exceptionDetails.text);
    const shot = await cdp.send("Page.captureScreenshot", { format: "png" }, sessionId);
    writeFileSync(join(shots, `${basename(file, ".html")}-${viewport.name}.png`), Buffer.from(shot.data, "base64"));
    return pageProblems(result.value as PageState, errors);
  } finally {
    off();
    await cdp.send("Target.closeTarget", { targetId });
  }
}

function examplePages(args: string[]): string[] {
  if (args.length) return args.map((arg) => resolve(arg));
  return [
    ...new Bun.Glob("examples/*.jiku").scanSync(root),
    ...new Bun.Glob("examples/spec-catalog/*.jiku").scanSync(root),
  ]
    .sort()
    .map((file) => join(root, file));
}

async function main() {
  const out = join(root, ".work", "e2e");
  const shots = join(out, "screenshots");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(shots, { recursive: true });
  const pages: { html: string; ids: string[] }[] = [];
  for (const input of examplePages(process.argv.slice(2))) {
    const name = input.includes("spec-catalog") ? `catalog-${basename(input, ".jiku")}` : basename(input, ".jiku");
    const html = join(out, `${name}.html`);
    await renderFile(input, html);
    pages.push({ html, ids: parseSpecJiku(readFileSync(input, "utf8")).blocks.map((b) => b.id) });
  }
  const profile = mkdtempSync(join(out, "profile-"));
  const { chrome, cdp } = await launchChrome(profile);
  let failures = 0;
  try {
    const fixture = await Bun.build({
      entrypoints: [join(root, "test/renderer/annotation-browser.ts")],
      target: "browser",
    });
    if (!fixture.success) throw new Error(fixture.logs.join("\n"));
    const moduleUrl = "data:text/javascript;base64," + Buffer.from(await fixture.outputs[0]!.text()).toString("base64");
    const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
    try {
      const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
      const { exceptionDetails } = await cdp.send("Runtime.evaluate", {
        expression: `import(${JSON.stringify(moduleUrl)}).then(m => m.verifyAnnotationTargets())`,
        awaitPromise: true,
      }, sessionId);
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    } finally {
      await cdp.send("Target.closeTarget", { targetId });
    }
    const wave3Fixture = await Bun.build({
      entrypoints: [join(root, "test/renderer/wave3-runtime-browser.ts")],
      target: "browser",
    });
    if (!wave3Fixture.success) throw new Error(wave3Fixture.logs.join("\n"));
    const wave3Url =
      "data:text/javascript;base64," +
      Buffer.from(await wave3Fixture.outputs[0]!.text()).toString("base64");
    const { targetId: wave3TargetId } = await cdp.send("Target.createTarget", {
      url: "about:blank",
    });
    try {
      const { sessionId } = await cdp.send("Target.attachToTarget", {
        targetId: wave3TargetId,
        flatten: true,
      });
      const { exceptionDetails } = await cdp.send(
        "Runtime.evaluate",
        {
          expression: `import(${JSON.stringify(wave3Url)}).then(m => m.verifyWave3Runtime())`,
          awaitPromise: true,
        },
        sessionId,
      );
      if (exceptionDetails)
        throw new Error(
          exceptionDetails.exception?.description ?? exceptionDetails.text,
        );
      console.log("ok   wave3-runtime-browser");
    } finally {
      await cdp.send("Target.closeTarget", { targetId: wave3TargetId });
    }
    const showcasePage = pages.find((p) => basename(p.html) === "jiku-showcase.html");
    if (showcasePage) {
      const { targetId: simTargetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
      try {
        const { sessionId } = await cdp.send("Target.attachToTarget", { targetId: simTargetId, flatten: true });
        let loaded!: () => void;
        const load = new Promise<void>((ok) => (loaded = ok));
        const off = cdp.on((m) => {
          if (m.sessionId === sessionId && m.method === "Page.loadEventFired") loaded();
        });
        try {
          for (const domain of ["Page", "Runtime"]) await cdp.send(`${domain}.enable`, {}, sessionId);
          await cdp.send("Page.navigate", { url: pathToFileURL(showcasePage.html).href }, sessionId);
          await Promise.race([load, Bun.sleep(30_000).then(() => Promise.reject(new Error("showcase did not load")))]);
          const { exceptionDetails } = await cdp.send("Runtime.evaluate", {
            expression: `(async () => {
              await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
              const section = document.getElementById("order_states");
              if (!section) throw new Error("missing #order_states");
              const simBtn = section.querySelector('[data-state-view-btn="simulator"]');
              if (!simBtn) throw new Error("missing simulator view button");
              simBtn.click();
              const panel = section.querySelector("[data-state-sim-panel]");
              if (!panel || panel.hidden) throw new Error("state simulator panel did not open");
              const findFire = (ev) => [...section.querySelectorAll("[data-state-fire]")].find((b) => b.textContent?.includes(ev));
              const blockedList = section.querySelector(".state-sim-blocked-list");
              if (findFire("注文確定") || !blockedList?.textContent?.includes("注文確定")) throw new Error("注文確定 should be blocked before fraud_checked is ON");
              const flagBtn = section.querySelector("[data-state-flag-toggle]");
              if (!flagBtn) throw new Error("missing flag toggle button");
              flagBtn.click();
              const confirmAfter = findFire("注文確定");
              if (!confirmAfter) throw new Error("注文確定 should unlock after enabling fraud_checked");
              confirmAfter.click();
              const history = section.querySelector("[data-state-history]");
              if (!history || history.hidden || !history.textContent?.includes("confirmed")) throw new Error("state transition history did not record confirmed");
              section.querySelector("[data-state-reset]")?.click();
              const axesBar = section.querySelector("[data-state-axes-bar]");
              if (!axesBar?.textContent?.includes("draft")) throw new Error("state simulator reset did not restore draft");
              section.querySelector("[data-state-view-btn='table']")?.click();
              await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
              const metas = [...section.querySelectorAll(".state-meta")];
              if (metas.length === 0) throw new Error("state table view missing .state-meta");
              for (const meta of metas) {
                const next = meta.nextElementSibling;
                if (!next) continue;
                const gap = next.getBoundingClientRect().top - meta.getBoundingClientRect().bottom;
                if (gap < 8) throw new Error("state-meta touches following table: gap=" + gap);
              }
            })()`,
            awaitPromise: true,
          }, sessionId);
          if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
          console.log("ok   state-simulator-e2e");
        } finally {
          off();
        }
      } finally {
        await cdp.send("Target.closeTarget", { targetId: simTargetId });
      }
    }
    const uiPage = pages.find((p) => basename(p.html) === "catalog-UI-001.html");
    if (uiPage) {
      const { targetId: dtTargetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
      try {
        const { sessionId } = await cdp.send("Target.attachToTarget", { targetId: dtTargetId, flatten: true });
        let loaded!: () => void;
        const load = new Promise<void>((ok) => (loaded = ok));
        const off = cdp.on((m) => {
          if (m.sessionId === sessionId && m.method === "Page.loadEventFired") loaded();
        });
        try {
          for (const domain of ["Page", "Runtime"]) await cdp.send(`${domain}.enable`, {}, sessionId);
          await cdp.send("Page.navigate", { url: pathToFileURL(uiPage.html).href }, sessionId);
          await Promise.race([load, Bun.sleep(30_000).then(() => Promise.reject(new Error("UI-001 did not load")))]);
          const { exceptionDetails } = await cdp.send("Runtime.evaluate", {
            expression: `(async () => {
              await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
              const section = document.getElementById("actions");
              if (!section) throw new Error("missing #actions decision_table");
              const toolbar = section.querySelector("[data-dt-toolbar]");
              if (!toolbar || toolbar.hidden) throw new Error("decision table simulator toolbar did not appear");
              const gapBtn = section.querySelector("[data-dt-load-gap]");
              if (!gapBtn) throw new Error("expected gap loader button on UI-001#actions");
              gapBtn.click();
              const verdict = section.querySelector("[data-dt-verdict]");
              if (!verdict || !verdict.textContent?.includes("一致するルールがありません")) throw new Error("gap selection did not report uncovered verdict");
              section.querySelector("[data-dt-reset]")?.click();
              const cond0 = [...section.querySelectorAll('button[data-dt-cond="0"]')].find((b) => b.dataset.dtVal);
              const cond1 = [...section.querySelectorAll('button[data-dt-cond="1"]')].find((b) => b.dataset.dtVal);
              if (!cond0 || !cond1) throw new Error("missing decision table condition buttons");
              cond0.click();
              cond1.click();
              if (!verdict.textContent?.trim()) throw new Error("decision table evaluation produced empty verdict");
            })()`,
            awaitPromise: true,
          }, sessionId);
          if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
          console.log("ok   decision-table-simulator-e2e");
        } finally {
          off();
        }
      } finally {
        await cdp.send("Target.closeTarget", { targetId: dtTargetId });
      }
    }
    // Verify multi-value decision table cells, condition_domains, and declared state invariants in Chrome
    const pr1FixturePath = join(out, "PR1-E2E.jiku");
    const pr1HtmlPath = join(out, "PR1-E2E.html");
    writeFileSync(
      pr1FixturePath,
      `[spec PR1-E2E] "宣言的ロジック拡張 E2E"
version = 1

[[decision_table #shipping]] "送料判定"
hit_policy = unique
condition_domains."会員" = ["ゴールド", "シルバー", "一般"]
condition_domains."金額" = ["5000円以上", "5000円未満"]
| "会員" | "金額" => "送料" |
| --- | --- => --- |
| ["ゴールド", "シルバー"] | "*" => "無料" |
| "一般" | "5000円以上" => "無料" |
| "一般" | "5000円未満" => "550円" |

[[state_transitions #order]] "注文と決済"
mode = multi

[axis #order] "注文"
initial = draft
terminal = [completed]
draft -> completed : "完了" { requires.axes.payment = [paid] }

[axis #payment] "決済"
initial = unpaid
terminal = [paid]
unpaid -> paid : "決済"

[invariant #no-unpaid-complete] "未決済のまま注文完了になってはならない"
forbid.axes.order = [completed]
forbid.axes.payment = [unpaid]
`,
    );
    await renderFile(pr1FixturePath, pr1HtmlPath);
    {
      const { targetId: pr1TargetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
      try {
        const { sessionId } = await cdp.send("Target.attachToTarget", { targetId: pr1TargetId, flatten: true });
        let loaded!: () => void;
        const load = new Promise<void>((ok) => (loaded = ok));
        const off = cdp.on((m) => {
          if (m.sessionId === sessionId && m.method === "Page.loadEventFired") loaded();
        });
        try {
          for (const domain of ["Page", "Runtime"]) await cdp.send(`${domain}.enable`, {}, sessionId);
          await cdp.send("Page.navigate", { url: pathToFileURL(pr1HtmlPath).href }, sessionId);
          await Promise.race([load, Bun.sleep(30_000).then(() => Promise.reject(new Error("PR1-E2E did not load")))]);
          const { exceptionDetails } = await cdp.send("Runtime.evaluate", {
            expression: `(async () => {
              await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
              const dtSection = document.getElementById("shipping");
              if (!dtSection) throw new Error("missing #shipping decision_table");
              const silverBtn = [...dtSection.querySelectorAll('button[data-dt-cond="0"]')].find((b) => b.dataset.dtVal === "シルバー");
              const lowBtn = [...dtSection.querySelectorAll('button[data-dt-cond="1"]')].find((b) => b.dataset.dtVal === "5000円未満");
              if (!silverBtn || !lowBtn) throw new Error("missing multi-value/domain condition buttons");
              silverBtn.click();
              lowBtn.click();
              const verdict = dtSection.querySelector("[data-dt-verdict]");
              if (!verdict || !verdict.textContent?.includes("無料")) throw new Error("multi-value cell did not match シルバー -> 無料: " + verdict?.textContent);
              const stSection = document.getElementById("order");
              if (!stSection) throw new Error("missing #order state_transitions");
              if (!stSection.textContent?.includes("no-unpaid-complete")) throw new Error("declared invariant id missing from rendered state_transitions");
              if (!stSection.textContent?.includes("未決済のまま注文完了になってはならない")) throw new Error("declared invariant description missing");
            })()`,
            awaitPromise: true,
          }, sessionId);
          if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
          console.log("ok   pr1-multivalue-and-invariants-e2e");
        } finally {
          off();
        }
      } finally {
        await cdp.send("Target.closeTarget", { targetId: pr1TargetId });
      }
    }
    // Verify multi-page static documentation site (buildSpecSite): search, navigation, CSP, PC & mobile layout
    const siteOut = join(out, "site");
    const builtSite = await buildSpecSite(join(root, "examples/spec-catalog"), siteOut, {
      title: "Catalog Site E2E",
    });
    {
      const { targetId: siteTargetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
      try {
        const { sessionId } = await cdp.send("Target.attachToTarget", { targetId: siteTargetId, flatten: true });
        const siteErrors: string[] = [];
        let loaded!: () => void;
        let load = new Promise<void>((ok) => (loaded = ok));
        const off = cdp.on((m) => {
          if (m.sessionId !== sessionId) return;
          if (m.method === "Page.loadEventFired") loaded();
          if (m.method === "Runtime.exceptionThrown")
            siteErrors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
          if (m.method === "Log.entryAdded" && m.params.entry.level === "error")
            siteErrors.push(`${m.params.entry.source}: ${m.params.entry.text}`);
        });
        try {
          for (const domain of ["Page", "Runtime", "Log"]) await cdp.send(`${domain}.enable`, {}, sessionId);
          for (const vp of viewports) {
            load = new Promise<void>((ok) => (loaded = ok));
            await cdp.send(
              "Emulation.setDeviceMetricsOverride",
              { width: vp.width, height: vp.height, deviceScaleFactor: vp.mobile ? 2 : 1, mobile: vp.mobile },
              sessionId,
            );
            await cdp.send("Page.navigate", { url: pathToFileURL(builtSite.indexHtml).href }, sessionId);
            await Promise.race([load, Bun.sleep(30_000).then(() => Promise.reject(new Error("site index did not load")))]);
            const { exceptionDetails } = await cdp.send("Runtime.evaluate", {
              expression: `(async () => {
                await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
                if (overflow > 1) throw new Error("site index overflow at ${vp.name}: " + overflow);
                const search = document.getElementById("jiku-site-search");
                if (!search) throw new Error("missing #jiku-site-search");
                search.value = "API-001";
                search.dispatchEvent(new Event("input"));
                const visible = [...document.querySelectorAll("#jiku-site-grid [data-spec-key]")].filter((el) => !el.hidden);
                if (visible.length !== 1 || visible[0].getAttribute("data-spec-key") !== "API-001") {
                  throw new Error("site search did not filter to API-001, got " + visible.length);
                }
              })()`,
              awaitPromise: true,
            }, sessionId);
            if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
          }
          // Navigate into a generated subpage and confirm back link to ../index.html exists
          load = new Promise<void>((ok) => (loaded = ok));
          await cdp.send("Page.navigate", { url: pathToFileURL(join(siteOut, "pages/API-001.html")).href }, sessionId);
          await Promise.race([load, Bun.sleep(30_000).then(() => Promise.reject(new Error("site subpage did not load")))]);
          const { exceptionDetails: subErr } = await cdp.send("Runtime.evaluate", {
            expression: `(() => {
              const back = document.querySelector('a.jiku-site-back[href="../index.html"]');
              if (!back) throw new Error("missing site back link on subpage");
            })()`,
            awaitPromise: true,
          }, sessionId);
          if (subErr) throw new Error(subErr.exception?.description ?? subErr.text);
          if (siteErrors.length > 0) throw new Error(`site E2E console/CSP errors: ${siteErrors.join("; ")}`);
          console.log("ok   static-site-e2e");
        } finally {
          off();
        }
      } finally {
        await cdp.send("Target.closeTarget", { targetId: siteTargetId });
      }
    }
    // Verify offline strict-CSP interactive playground (buildPlaygroundHtml): PC & mobile layout, live diagnostics, format, oracle, diff
    const playgroundHtmlPath = join(out, "playground.html");
    await writePlaygroundFile(playgroundHtmlPath, { title: "Jiku Playground E2E" });
    {
      const { targetId: pgTargetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
      try {
        const { sessionId } = await cdp.send("Target.attachToTarget", { targetId: pgTargetId, flatten: true });
        const pgErrors: string[] = [];
        let loaded!: () => void;
        let load = new Promise<void>((ok) => (loaded = ok));
        const off = cdp.on((m) => {
          if (m.sessionId !== sessionId) return;
          if (m.method === "Page.loadEventFired") loaded();
          if (m.method === "Runtime.exceptionThrown")
            pgErrors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
          if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error")
            pgErrors.push(`console.error: ${m.params.args.map((a: any) => a.value ?? a.description).join(" ")}`);
          if (m.method === "Log.entryAdded" && m.params.entry.level === "error")
            pgErrors.push(`${m.params.entry.source}: ${m.params.entry.text}`);
        });
        try {
          for (const domain of ["Page", "Runtime", "Log"]) await cdp.send(`${domain}.enable`, {}, sessionId);
          for (const vp of viewports) {
            load = new Promise<void>((ok) => (loaded = ok));
            await cdp.send(
              "Emulation.setDeviceMetricsOverride",
              { width: vp.width, height: vp.height, deviceScaleFactor: vp.mobile ? 2 : 1, mobile: vp.mobile },
              sessionId,
            );
            await cdp.send("Page.navigate", { url: pathToFileURL(playgroundHtmlPath).href }, sessionId);
            await Promise.race([load, Bun.sleep(30_000).then(() => Promise.reject(new Error("playground did not load")))]);
            if (pgErrors.length > 0) throw new Error(`playground E2E console/CSP errors at ${vp.name}: ${pgErrors.join("; ")}`);
            const { exceptionDetails } = await cdp.send("Runtime.evaluate", {
              expression: `(async () => {
                await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
                if (overflow > 1) throw new Error("playground overflow at ${vp.name}: " + overflow);
                const status = document.getElementById("jiku-pg-status");
                if (!status || status.getAttribute("data-valid") !== "true") {
                  throw new Error("playground initial preset not valid: " + (status?.textContent ?? "missing"));
                }
                const blocks = document.querySelectorAll("#jiku-pg-panel-preview [data-block-id]");
                if (blocks.length < 3) throw new Error("expected >= 3 preview blocks, got " + blocks.length);
              })()`,
              awaitPromise: true,
            }, sessionId);
            if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
          }
          // Interactive workflow check on PC: edit -> live diff -> oracle tab -> format -> error diagnostics
          const { exceptionDetails: flowErr } = await cdp.send("Runtime.evaluate", {
            expression: `(() => {
              const editor = document.getElementById("jiku-pg-editor");
              const formatBtn = document.getElementById("jiku-pg-format");
              const oracleTab = document.querySelector('[data-pg-tab="oracle"]');
              const diffTab = document.querySelector('[data-pg-tab="diff"]');
              const diagTab = document.querySelector('[data-pg-tab="diagnostics"]');
              // 1. Check Test Oracle JSON
              oracleTab.click();
              const oracle = JSON.parse(document.getElementById("jiku-pg-oracle-json").textContent || "{}");
              if (!oracle.decisionTables?.length || !oracle.stateMachines?.length) {
                throw new Error("playground oracle missing decisionTables/stateMachines");
              }
              // 2. Edit a rule value and verify behavioral + semantic diff
              editor.value = editor.value.replace('"550円"', '"700円"');
              editor.dispatchEvent(new Event("input"));
              diffTab.click();
              const diffText = document.getElementById("jiku-pg-diff-output").textContent || "";
              if (!diffText.includes("Behavioral Diff") || !diffText.includes("700円")) {
                throw new Error("playground diff did not reflect rule edit: " + diffText.slice(0, 120));
              }
              // 3. Test canonical format button
              editor.value = '[spec FMT]   "整形テスト"\\nversion=1\\n\\n[[markdown #m]]   "本文"\\nbody="ok"\\n';
              editor.dispatchEvent(new Event("input"));
              formatBtn.click();
              if (!editor.value.includes('[spec FMT] "整形テスト"') || !editor.value.includes('version = 1')) {
                throw new Error("playground format button did not canonicalize: " + editor.value);
              }
              // 4. Introduce syntax error and verify Diagnostics tab reports error
              editor.value = '[spec BROKEN] "壊れた仕様"\\nversion = "not-an-int"\\n';
              editor.dispatchEvent(new Event("input"));
              diagTab.click();
              const diagItems = document.querySelectorAll("#jiku-pg-panel-diagnostics [data-diag-code]");
              if (diagItems.length === 0) throw new Error("playground diagnostics did not report error");
            })()`,
            awaitPromise: true,
          }, sessionId);
          if (flowErr) throw new Error(flowErr.exception?.description ?? flowErr.text);
          if (pgErrors.length > 0) throw new Error(`playground E2E console/CSP errors: ${pgErrors.join("; ")}`);
          console.log("ok   playground-e2e");
        } finally {
          off();
        }
      } finally {
        await cdp.send("Target.closeTarget", { targetId: pgTargetId });
      }
    }
    // Verify standalone visual diff HTML report (jiku diff --format html): PC & mobile zero overflow, inline SVG diff markers, strict CSP, filter bar
    const visualDiffHtmlPath = join(out, "visual-diff.html");
    {
      const v1 = `[spec ORDER] "注文仕様"\nversion = 1\n\n[[state_transitions #wf]] "承認フロー"\nmode = single\ninitial = "下書き"\nterminal = ["承認済み"]\n"下書き" -> "申請中" : "提出"\n"申請中" -> "承認済み" : "承認"\n"申請中" -> "差し戻し" : "差し戻す"\n\n[[decision_table #fee]] "送料"\nhit_policy = unique\n| "会員" => "送料" |\n| --- => --- |\n| "無料" => "550円" |\n\n[[permission_matrix #perms]] "権限"\n[role #member] "一般"\n[action] "再提出" { resource = "claim", permissions.member = deny }\n`;
      const v2 = v1
        .replace('"550円"', '"700円"')
        .replace(
          '"申請中" -> "差し戻し" : "差し戻す"',
          '"申請中" -> "差し戻し" : "差し戻す"\n"差し戻し" -> "申請中" : "再提出"',
        )
        .replace("permissions.member = deny", "permissions.member = allow");
      const docOnlyV1 = `[spec NOTES] "メモ"\nversion = 1\n\n[[markdown #n]] "補足"\nbody = "旧メモ"\n`;
      const docOnlyV2 = docOnlyV1.replace("旧メモ", "新メモ");
      const before = [
        { file: "ORDER.jiku", source: v1 },
        { file: "NOTES.jiku", source: docOnlyV1 },
      ];
      const after = [
        { file: "ORDER.jiku", source: v2 },
        { file: "NOTES.jiku", source: docOnlyV2 },
      ];
      const diffRes = diffSpecSources(before, after);
      await writeSpecDiffHtml(visualDiffHtmlPath, diffRes, before, after, {
        title: "Jiku Visual Diff E2E",
        subtitle: "v1 -> v2",
      });
      const { targetId: vdTargetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
      try {
        const { sessionId } = await cdp.send("Target.attachToTarget", { targetId: vdTargetId, flatten: true });
        const vdErrors: string[] = [];
        let loaded!: () => void;
        let load = new Promise<void>((ok) => (loaded = ok));
        const off = cdp.on((m) => {
          if (m.sessionId !== sessionId) return;
          if (m.method === "Page.loadEventFired") loaded();
          if (m.method === "Runtime.exceptionThrown")
            vdErrors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
          if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error")
            vdErrors.push(`console.error: ${m.params.args.map((a: any) => a.value ?? a.description).join(" ")}`);
          if (m.method === "Log.entryAdded" && m.params.entry.level === "error")
            vdErrors.push(`${m.params.entry.source}: ${m.params.entry.text}`);
        });
        try {
          for (const domain of ["Page", "Runtime", "Log"]) await cdp.send(`${domain}.enable`, {}, sessionId);
          for (const vp of viewports) {
            load = new Promise<void>((ok) => (loaded = ok));
            await cdp.send(
              "Emulation.setDeviceMetricsOverride",
              { width: vp.width, height: vp.height, deviceScaleFactor: vp.mobile ? 2 : 1, mobile: vp.mobile },
              sessionId,
            );
            await cdp.send("Page.navigate", { url: pathToFileURL(visualDiffHtmlPath).href }, sessionId);
            await Promise.race([load, Bun.sleep(30_000).then(() => Promise.reject(new Error("visual diff did not load")))]);
            if (vdErrors.length > 0) throw new Error(`visual diff E2E console/CSP errors at ${vp.name}: ${vdErrors.join("; ")}`);
            const { exceptionDetails } = await cdp.send("Runtime.evaluate", {
              expression: `(async () => {
                await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
                if (overflow > 1) throw new Error("visual diff overflow at ${vp.name}: " + overflow);
                const svg = document.querySelector('.spec-vdiff-svg-wrap svg');
                if (!svg) throw new Error("visual diff inline SVG missing");
                const rect = svg.getBoundingClientRect();
                if (rect.width < 100 || rect.height < 60) throw new Error("visual diff SVG collapsed: " + rect.width + "x" + rect.height);
                if (!svg.querySelector('[data-diff-status="added"]')) throw new Error("visual diff SVG missing added marker");
                if (!svg.querySelector('[data-diff-status="deadlock-resolved"]')) throw new Error("visual diff SVG missing deadlock-resolved marker");
                if (!document.querySelector('[data-diff-cell="changed"]')) throw new Error("visual diff permission cell highlight missing");
                // Test CSP-hashed interactive filter bar: filter to behavioral-only pages
                const behBtn = document.querySelector('[data-vdiff-filter="behavior"]');
                const allBtn = document.querySelector('[data-vdiff-filter="all"]');
                behBtn.click();
                const notesPage = document.querySelector('[data-vdiff-page="NOTES"]');
                const orderPage = document.querySelector('[data-vdiff-page="ORDER"]');
                if (!notesPage.hidden || orderPage.hidden) throw new Error("visual diff behavior filter did not hide non-behavioral page");
                allBtn.click();
                if (notesPage.hidden || orderPage.hidden) throw new Error("visual diff all filter did not restore pages");
              })()`,
              awaitPromise: true,
            }, sessionId);
            if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
          }
          if (vdErrors.length > 0) throw new Error(`visual diff E2E errors: ${vdErrors.join("; ")}`);
          console.log("ok   visual-diff-html-e2e");
        } finally {
          off();
        }
      } finally {
        await cdp.send("Target.closeTarget", { targetId: vdTargetId });
      }
    }
    for (const page of pages) {
      for (const viewport of viewports) {
        const problems = await checkPage(cdp, page.html, page.ids, viewport, shots);
        const label = `${basename(page.html, ".html")} @ ${viewport.name} ${viewport.width}px`;
        if (problems.length) {
          failures += 1;
          console.log(`FAIL ${label}`);
          for (const problem of problems) console.log(`  - ${problem}`);
        } else console.log(`ok   ${label}`);
      }
    }
  } finally {
    cdp.close();
    chrome.kill();
  }
  console.log(`${pages.length * viewports.length - failures}/${pages.length * viewports.length} page views passed; screenshots in ${shots}`);
  if (failures) process.exit(1);
}

if (import.meta.main) await main();
