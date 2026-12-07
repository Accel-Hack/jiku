// Rebuild the README images with Bun and Chrome: bun scripts/readme-preview.ts
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { renderFile } from "../src/render";
import { launchChrome } from "./browser-e2e";

const root = resolve(import.meta.dir, "..");
const width = 440;

// Keep the document cover and rendered table. The controls work in the HTML example.
const previewStyles = `
  body { margin: 0; background: transparent; }
  .spec-document { width: ${width}px; overflow: hidden; border-radius: 14px; background: white; }
  .spec-document .cover-content { padding: 14px 22px 16px; }
  .spec-document .document-cover h1 { font-size: 25px; line-height: 1.25; margin: 3px 0 0; }
  .spec-document .cover-meta { font-size: 11px; }
  .spec-document .cover-art { display: block; }
  .spec-document .scroll { padding: 11px 12px 13px; box-shadow: inset 0 0 0 1px #d6dfd7; border-radius: 0 0 14px 14px; }
  .spec-document table { width: 100%; table-layout: fixed; font-size: 16px; }
  .spec-document th:nth-child(1) { width: 20%; }
  .spec-document th:nth-child(2) { width: 35%; }
  .spec-document :is(th, td) { padding: 9px 8px; line-height: 1.4; white-space: normal; text-wrap: balance; word-break: auto-phrase; }
`;

const temp = await mkdtemp(join(tmpdir(), "jiku-readme-"));
try {
  const { chrome, cdp } = await launchChrome(join(temp, "profile"));
  try {
    for (const suffix of ["", ".en"]) {
      const html = join(temp, `invite${suffix}.html`);
      await renderFile(join(root, `examples/invite${suffix}.jiku`), html, { extraStyles: previewStyles });
      const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
      const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
      const send = (method: string, params = {}) => cdp.send(method, params, sessionId);
      await send("Page.enable");
      await send("Emulation.setDeviceMetricsOverride", { width, height: 720, deviceScaleFactor: 2, mobile: false });
      await send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
      const loaded = new Promise<void>(done => {
        const off = cdp.on(message => {
          if (message.sessionId === sessionId && message.method === "Page.loadEventFired") {
            off();
            done();
          }
        });
      });
      await send("Page.navigate", { url: pathToFileURL(html).href });
      await loaded;
      const { result, exceptionDetails } = await send("Runtime.evaluate", {
        expression: `(async () => {
          const doc = document.querySelector(".spec-document");
          const cover = doc.querySelector(".document-cover");
          const table = doc.querySelector("#join table");
          if (!cover || !table) throw new Error("Invitation preview is missing its cover or table");
          doc.replaceChildren(cover, table.closest(".scroll"));
          await document.fonts.ready;
          const box = doc.getBoundingClientRect();
          return { x: box.x, y: box.y, width: box.width, height: Math.ceil(box.height), scale: 1 };
        })()`,
        awaitPromise: true, returnByValue: true,
      });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      const { data } = await send("Page.captureScreenshot", { format: "png", clip: result.value });
      await writeFile(join(root, `assets/invitation-table${suffix}.png`), Buffer.from(data, "base64"));
      await cdp.send("Target.closeTarget", { targetId });
    }
  } finally {
    cdp.close();
    if (chrome.exitCode === null && chrome.signalCode === null) {
      const closed = once(chrome, "close");
      chrome.kill();
      await closed;
    }
  }
} finally {
  await rm(temp, { recursive: true, force: true });
}
