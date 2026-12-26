import { diffSpecJiku, validateJikuInput, type JikuBlockDiff } from "@jiku-lang/jiku";
import type { SpecBlock } from "@jiku-lang/jiku/document";
import { renderCharts, renderStateMachineDiffSvg, renderStateMachineSvg } from "@jiku-lang/jiku/visual";
import { localizeDiagnosticMessage } from "@jiku-lang/jiku/i18n";
import { diffSpecSources } from "../../src/tools/source-diff";
import { reviewReason } from "../../src/tools/review-labels";
import type { Preview, ViewOptions } from "./worker";

export type Comparison = {
  file: string;
  base?: string;
  head?: string;
  before: string | null;
  after: string | null;
};

export type Change = {
  action: JikuBlockDiff["action"];
  lines: string[];
  findings: string[];
};

export type Report = {
  impact: string;
  complete: boolean;
  changes: Record<string, Change>;
  notes: string[];
};

function changedLines(change: JikuBlockDiff): string[] {
  const lines = [...change.statementChanges];
  if (change.renamed) lines.unshift(`${change.renamed.from} → ${change.renamed.to}`);
  if (change.typeChanged) lines.unshift(`${change.typeChanged.from} → ${change.typeChanged.to}`);
  if (change.moved) lines.unshift(`#${change.moved.fromIndex + 1} → #${change.moved.toIndex + 1}`);
  for (const section of change.sectionChanges) {
    const sign = section.action === "added" ? "+ " : section.action === "removed" ? "- " : "";
    lines.push(`${sign}[${section.key}]`, ...section.statementChanges);
    if (section.fromTitle !== section.toTitle) lines.push(`${section.fromTitle ?? ""} → ${section.toTitle ?? ""}`);
  }
  return lines;
}

export function compare(input: Comparison, { locale, theme }: ViewOptions): Preview {
  const { before, after, file } = input;
  const ja = locale === "ja";
  const old = before === null ? undefined : validateJikuInput(before);
  const next = after === null ? undefined : validateJikuInput(after);
  const messages: string[] = [];
  for (const [side, result] of [[ja ? "変更前" : "Before", old], [ja ? "変更後" : "After", next]] as const) {
    for (const diagnostic of result?.diagnostics ?? []) {
      if (diagnostic.code === "JIKU_EXTENSION_BLOCK") continue;
      const line = diagnostic.span?.start.line;
      messages.push(`${side} ${line ? "L" + line : ""} · ${localizeDiagnosticMessage(diagnostic.code, diagnostic.message, locale)}`);
    }
  }
  const diagrams: Record<string, string> = Object.create(null);
  const doc = next?.document ?? old?.document;
  if (!doc || (old && !old.valid) || (next && !next.valid)) return { messages, diagrams };

  const { pages, review } = diffSpecSources(
    before === null ? [] : [{ file, source: before }],
    after === null ? [] : [{ file, source: after }],
  );
  const page = pages.find(p => p.action === "modified");
  const semantic = page?.semantic ?? (before !== null && after !== null && pages.length
    ? diffSpecJiku(before, after) : undefined);
  const changes: Report["changes"] = Object.create(null);
  const notes = [...(semantic?.headerChanges ?? [])];
  if (semantic?.blockOrderChanged) notes.push(ja ? "ブロックの順序が変わりました。" : "Block order changed.");
  const blocks: SpecBlock[] = [];
  const previous = new Map(old?.document?.blocks.map(block => [block.id, block]));
  const current = new Map(next?.document?.blocks.map(block => [block.id, block]));
  const edits = new Map(semantic?.blockChanges.map(change => [change.id, change]));
  // A removed chart needs the old page. An unchanged chart may have a
  // changed source, but remains outside the semantic diff and its counts.
  const beforeCharts = old?.document && renderCharts(old.document, { locale, theme });
  const afterCharts = next?.document && renderCharts(next.document, { locale, theme });
  for (const id of new Set([...current.keys(), ...previous.keys()])) {
    const a = previous.get(id);
    const b = current.get(id);
    const block = (b ?? a)!;
    const edit = edits.get(id);
    const chart = (b ? afterCharts : beforeCharts)?.get(id);
    const contextOnly = a && b && !edit;
    // Page identity and source order can change the rendering without
    // producing an AST edit on the table (properties compare as a multiset).
    const prior = beforeCharts?.get(id);
    if (contextOnly && (!chart || (chart.svg === prior?.svg && chart.error === prior?.error &&
      chart.sourceId === prior?.sourceId && !(chart.sourceId && edits.has(chart.sourceId))))) continue;
    if (chart?.svg) diagrams[id] = chart.svg;
    if (chart?.error) messages.push(`#${id} · ${chart.error}`);
    blocks.push(block);
    if (contextOnly) continue;
    const action = !a ? "added" : !b ? "removed" : "modified";
    const findings = review.findings.filter(f => f.blockId === id &&
      !["block_added", "block_removed", "definition_changed"].includes(f.reason))
      .map(f => reviewReason(f.reason, ja) + " · " + f.example);
    changes[id] = { action, lines: edit ? changedLines(edit) : [], findings };
    if (a?.type === "state_transitions" && b?.type === "state_transitions") {
      diagrams[id] = renderStateMachineDiffSvg(a, b, page?.behavior?.stateMachines.find(s => s.blockId === id), { theme });
    } else if (block.type === "state_transitions") {
      diagrams[id] = renderStateMachineSvg(block, { theme });
    }
  }
  const report: Report = { changes, notes, impact: review.impact, complete: review.complete };
  const document = { ...doc, blocks };
  return { document, messages, diagrams, report };
}
