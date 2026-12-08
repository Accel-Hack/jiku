import type { Block, SpecDocument } from "@jiku-lang/jiku/document";

const mermaidBlockTypes: ReadonlySet<string> = new Set<Block["type"]>([
  "diagram",
  "data_model",
  "state_transitions",
  "architecture",
  "swimlane",
  "job_flow",
]);

const interactiveBlockTypes: ReadonlySet<string> = new Set<Block["type"]>([
  "runbook",
  "checklist",
  "permission_matrix",
  "code_tabs",
  "split_view",
  "field_definitions",
  "screen_layout",
  "report_layout",
  "html",
  "data_model",
  "crud_matrix",
  "architecture",
  "swimlane",
  "job_flow",
  "record_layout",
  "requirements",
  "state_transitions",
  "decision_table",
  "acceptance_criteria",
  "api_operation",
  "use_case",
  "slo_targets",
  "config_definitions",
  "compare",
  "data_flow",
]);

export function documentNeedsMermaid(doc: Pick<SpecDocument, "blocks">) {
  return doc.blocks.some((block) => mermaidBlockTypes.has(block.type));
}

export function documentNeedsScreenFlow(doc: Pick<SpecDocument, "blocks">) {
  return doc.blocks.some((block) => block.type === "screen_flow");
}

export function documentNeedsInteractiveBlocks(
  doc: Pick<SpecDocument, "blocks">,
) {
  return doc.blocks.some((block) => interactiveBlockTypes.has(block.type));
}
