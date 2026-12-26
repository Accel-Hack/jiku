import { isExtensionBlock, type ExtensionBlock, type SpecDocument } from "@jiku-lang/jiku/document";
import { invokeWasmJson } from "../core/wasm-runtime";
import type { VisualTheme } from "./index";

export type ChartOutput = { sourceId?: string } & (
  | { svg: string; error?: never }
  | { error: string; svg?: never }
);

// The report extensions use ordered property names as row labels. Project
// their summary only, before JSON object keys are sorted by the Rust engine.
function tableProperties(block: ExtensionBlock) {
  const props = block.properties ?? {};
  const people = block.type === "x-ah.engineers";
  if (!people && block.type !== "x-ah.divisions") return props;
  const columns = props["列"];
  const data = people ? props["担当別"] : props;
  if (!Array.isArray(columns) || !data || typeof data !== "object" || Array.isArray(data)) return {};
  const rows: unknown[][] = [];
  for (const [name, values] of Object.entries(data)) {
    if (name === "合計") continue;
    if (!people && (name === "列" || name === "対象期間" || name.endsWith("の列") || !Array.isArray(values))) continue;
    if (!Array.isArray(values) || values.some(v => typeof v !== "number")) return {};
    rows.push([name, ...values]);
  }
  return {
    columns: [people ? "担当" : "事業部", ...columns],
    rows,
    unit: props["単位"],
  };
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
        properties: tableProperties(b),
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
