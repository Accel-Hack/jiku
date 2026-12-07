// Rebuild the README images with Bun and Chrome: bun scripts/readme-preview.ts
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { renderFile } from "../src/render";
import { launchChrome } from "./browser-e2e";

const root = resolve(import.meta.dir, "..");
const previewStyles = `
  body { margin: 0; }
  .spec-document { width: 100vw; max-width: none; }
  .spec-document .scroll { border: 1px solid #afc1ed; border-radius: 12px; overflow: hidden; }
  .spec-document table { width: 100%; font: 16px/1.45 system-ui, sans-serif; color: #192e55; }
  .spec-document :is(th, td) { padding: 10px 14px; white-space: normal; border-color: #dce5f7; }
  .spec-document th { background: #2449b9; color: white; }
  .spec-document tbody tr { background: white; }
  .spec-document tbody tr:nth-child(even) { background: #eff4ff; }
  .spec-document tr:last-child td { border-bottom: none; }
  .spec-document td:first-child { font-weight: 650; color: #193983; }
  @media (max-width: 600px) {
    .spec-document :is(th, td) { padding: 8px; font-size: 14px; overflow-wrap: anywhere; }
  }
`;

const temp = await mkdtemp(join(tmpdir(), "jiku-readme-"));
try {
  const { chrome, cdp } = await launchChrome(join(temp, "profile"));
  try {
    for (const suffix of ["", ".en"]) {
      const html = join(temp, `readme-tables${suffix}.html`);
      await renderFile(join(root, `examples/readme-tables${suffix}.jiku`), html, { extraStyles: previewStyles });
      const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
      const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
      const send = (method: string, params = {}) => cdp.send(method, params, sessionId);
      await send("Page.enable");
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
      for (const width of [736, 380]) {
        await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 2, mobile: false });
        for (const block of ["formats", "packages"]) {
          const { result, exceptionDetails } = await send("Runtime.evaluate", {
            expression: `(async () => {
              const wrapper = document.querySelector("#${block} .scroll");
              const table = wrapper?.querySelector("table");
              if (!table) throw new Error("Missing table: ${block}");
              wrapper.style.width = window.innerWidth + "px";
              wrapper.style.boxSizing = "border-box";
              await document.fonts.ready;
              wrapper.scrollIntoView();
              const box = wrapper.getBoundingClientRect();
              if (wrapper.scrollWidth > wrapper.clientWidth + 1) throw new Error("Table overflows: ${block}");
              return { x: box.left + scrollX, y: box.top + scrollY, width: box.width, height: Math.ceil(box.height), scale: 1 };
            })()`,
            awaitPromise: true, returnByValue: true,
          });
          if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
          const { data } = await send("Page.captureScreenshot", { format: "png", clip: result.value, captureBeyondViewport: true });
          const size = width === 380 ? "-mobile" : "";
          await writeFile(join(root, `assets/readme-${block}${size}${suffix}.png`), Buffer.from(data, "base64"));
        }
      }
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
