import { validateJikuInput } from "@jiku-lang/jiku";
import { sourceKeys, type SpecDocument } from "@jiku-lang/jiku/document";
import { localizeDiagnosticMessage, type JikuLocale } from "@jiku-lang/jiku/i18n";
import { renderCharts, renderStateMachineSvg, type VisualTheme } from "@jiku-lang/jiku/visual";
import { initJikuWasm } from "@jiku-lang/jiku/wasm";
import { compare, type Comparison, type Report } from "./report";

export type ViewOptions = { theme: VisualTheme; locale: JikuLocale };
export type PreviewRequest = ViewOptions & ({ source: string } | { comparison: Comparison });
export type Preview = {
  document?: SpecDocument;
  report?: Report;
  messages: string[];
  rowOrder?: Record<string, string[]>;
  diagrams: Record<string, string>;
};

// Keep the parser off the GitHub page's main thread. Only extension code can
// access the packaged engine, and no repository data leaves the browser.
async function preview(request: PreviewRequest): Promise<Preview> {
  await initJikuWasm(chrome.runtime.getURL("jiku_wasm.wasm"));
  if ("comparison" in request) return compare(request.comparison, request);
  const { source, theme, locale } = request;
  const result = validateJikuInput(source);
  const messages = result.diagnostics.filter(d => d.code !== "JIKU_EXTENSION_BLOCK").map(({ code, span, message }) => {
    const at = span ? `L${span.start.line}:${span.start.col} · ` : "";
    return at + localizeDiagnosticMessage(code, message, locale);
  });
  const doc = result.valid ? result.document : undefined;
  const diagrams: Record<string, string> = Object.create(null);
  for (const block of doc?.blocks ?? []) {
    if (block.type === "state_transitions") {
      diagrams[block.id] = renderStateMachineSvg(block, { theme });
    }
  }
  if (doc) {
    for (const [id, chart] of renderCharts(doc, { theme, locale })) {
      if (chart.svg) diagrams[id] = chart.svg;
      else messages.push(`#${id} · ${chart.error}`);
    }
  }
  return { document: doc, messages, diagrams };
}

chrome.runtime.onMessage.addListener((request: PreviewRequest, _sender, reply) => {
  if (!request || !("source" in request || "comparison" in request)) return;
  preview(request).then(result => {
    // Source metadata does not survive Chrome's JSON message channel.
    const order: Record<string, string[]> = Object.create(null);
    for (const b of result.document?.blocks ?? []) {
      if (b.type !== "x-ah.divisions" && b.type !== "x-ah.engineers") continue;
      const rows = b.type === "x-ah.engineers" ? b.properties?.["担当別"] : b.properties;
      if (rows && typeof rows === "object") order[b.id] = sourceKeys(rows);
    }
    reply({ ...result, rowOrder: order });
  }, () => reply(null));
  return true;
});
