import { isExtensionBlock, sourceKeys, type ExtensionBlock, type SpecDocument } from "@jiku-lang/jiku/document";
import { invokeWasmJson } from "../core/wasm-runtime";
import type { VisualTheme } from "./index";

export type ChartOutput = { sourceId?: string } & (
  | { svg: string; error?: never }
  | { error: string; svg?: never }
);

// Send source positions separately. JSON object order is not portable;
// all data projection and chart-specific interpretation live in Rust.
function propertyOrder(block: ExtensionBlock): [string, string[]][] {
  const props = block.properties ?? {};
  return sourceKeys(props).map(key => {
    const value = props[key];
    const children = value && typeof value === "object" && !Array.isArray(value) ? sourceKeys(value) : [];
    return [key, children];
  });
}

/** Resolve preview-only charts on one page, without modifying the document or its reference graph. */
export function renderCharts(
  doc: SpecDocument,
  { theme, locale = doc.lang?.startsWith("ja") ? "ja" : "en" }: {
    theme?: VisualTheme;
    locale?: "ja" | "en";
  } = {},
): Map<string, ChartOutput> {
  if (!doc.blocks.some(b => b.type === "x-chart")) return new Map();
  const blocks: unknown[] = [];
  for (const b of doc.blocks) {
    if (b.type === "decision_table") {
      blocks.push({ hit_policy: "first", ...b });
    } else if (isExtensionBlock(b)) {
      blocks.push({
        type: "extension", block_type: b.type, id: b.id, title: b.title,
        properties: b.properties ?? {}, property_order: propertyOrder(b),
        ...(b.type === "x-chart" && b.sections ? { sections: b.sections } : {}),
      });
    }
  }
  const results = invokeWasmJson<Record<string, ChartOutput>>("visual.charts", {
    document: { spec_key: doc.spec_key, title: doc.title, version: doc.version, blocks },
    options: { dark: theme === "dark", locale },
  });
  const charts = new Map<string, ChartOutput>();
  for (const b of doc.blocks) {
    if (b.type === "x-chart" && Object.hasOwn(results, b.id)) charts.set(b.id, results[b.id]!);
  }
  return charts;
}
