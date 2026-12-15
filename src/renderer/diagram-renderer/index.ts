import type { BlockOf } from "@jiku-lang/jiku/document";
import type { DiagramStyle } from "@jiku-lang/jiku/diagram-style";
import { parseErDiagram, renderErSvg } from "./er-renderer";
import { parseFlowchart } from "./flowchart-parser";
import { renderFlowchartSvg } from "./flowchart-renderer";
import { parseGantt, renderGanttSvg } from "./gantt-renderer";
import { parseSequenceDiagram, renderSequenceSvg } from "./sequence-renderer";
import {
  type DataModelSvgOptions,
  type DiagramAssetOptions,
  type JobFlowSvgOptions,
  renderDataModelSvg,
  renderDeploymentEnvSvg,
  renderJobFlowSvg,
  renderLogicalErSvg,
  renderStateTransitionAxisSvg,
  renderStateTransitionDiffSvg,
  renderStateTransitionsSvg,
  renderSwimlaneSvg,
  renderSystemStructureSvg,
  type StateTransitionAxis,
  type StateTransitionDiffGraphInput,
  type StateTransitionDiffSvgHighlights,
} from "./structured-renderers";
import type { ModernDiagramStyle } from "./tokens";

export {
  getCloudServiceColor,
  getCloudServiceMeta,
  renderCloudServiceSvgIcon,
} from "./cloud-icons";
export { COLOR_TOKENS } from "./tokens";
export type {
  StateTransitionDiffGraphInput,
  StateTransitionDiffSvgHighlights,
} from "./structured-renderers";

function toModernStyle(style: DiagramStyle): ModernDiagramStyle | null {
  return style === "classic" ? null : style;
}

function safeRender(render: () => string | undefined): string | undefined {
  try {
    return render();
  } catch {
    return undefined;
  }
}

/**
 * Attempts to render raw Mermaid diagram source using the built-in modern SVG
 * renderer. Returns `undefined` for `classic` style, unsupported advanced
 * Mermaid syntax, or any unexpected layout error so the runtime safely falls
 * back to `@mermaid-js/tiny`.
 */
export function renderMermaidSourceToSvgTemplate(
  source: string,
  style: DiagramStyle,
): string | undefined {
  const modern = toModernStyle(style);
  if (!modern) return undefined;
  return safeRender(() => {
    const trimmed = source.trimStart();
    if (/^(?:flowchart|graph)\b/.test(trimmed)) {
      const parsed = parseFlowchart(trimmed);
      return parsed ? renderFlowchartSvg(parsed, modern) : undefined;
    }
    if (/^sequenceDiagram\b/.test(trimmed)) {
      const parsed = parseSequenceDiagram(trimmed);
      return parsed ? renderSequenceSvg(parsed, modern) : undefined;
    }
    if (/^erDiagram\b/.test(trimmed)) {
      const parsed = parseErDiagram(trimmed);
      return parsed ? renderErSvg(parsed, modern) : undefined;
    }
    if (/^gantt\b/.test(trimmed)) {
      const parsed = parseGantt(trimmed);
      return parsed ? renderGanttSvg(parsed, modern) : undefined;
    }
    return undefined;
  });
}

export function renderSwimlaneToSvgTemplate(
  block: BlockOf<"swimlane">,
  style: DiagramStyle,
): string | undefined {
  const modern = toModernStyle(style);
  return modern
    ? safeRender(() => renderSwimlaneSvg(block, modern))
    : undefined;
}

export function renderStateTransitionsToSvgTemplate(
  block: BlockOf<"state_transitions">,
  style: DiagramStyle,
): string | undefined {
  const modern = toModernStyle(style);
  return modern
    ? safeRender(() => renderStateTransitionsSvg(block, modern))
    : undefined;
}

export function renderStateTransitionAxisToSvgTemplate(
  axis: StateTransitionAxis,
  style: DiagramStyle,
): string | undefined {
  const modern = toModernStyle(style);
  return modern
    ? safeRender(() => renderStateTransitionAxisSvg(axis, modern))
    : undefined;
}

export function renderStateTransitionDiffToSvgTemplate(
  before: StateTransitionDiffGraphInput | null,
  after: StateTransitionDiffGraphInput | null,
  highlights: StateTransitionDiffSvgHighlights,
  style: DiagramStyle,
): string | undefined {
  const modern = toModernStyle(style) ?? "editorial";
  return safeRender(() =>
    renderStateTransitionDiffSvg(before, after, highlights, modern),
  );
}

export function renderSystemStructureToSvgTemplate(
  block: Extract<BlockOf<"architecture">, { mode: "logical" }>,
  style: DiagramStyle,
  options?: DiagramAssetOptions,
): string | undefined {
  const modern = toModernStyle(style);
  return modern
    ? safeRender(() => renderSystemStructureSvg(block, modern, options))
    : undefined;
}

export function renderDeploymentEnvToSvgTemplate(
  env: Extract<
    BlockOf<"architecture">,
    { mode: "environments" }
  >["environments"][number],
  style: DiagramStyle,
  options?: DiagramAssetOptions,
): string | undefined {
  const modern = toModernStyle(style);
  return modern
    ? safeRender(() => renderDeploymentEnvSvg(env, modern, options))
    : undefined;
}

export function renderJobFlowToSvgTemplate(
  block: BlockOf<"job_flow">,
  style: DiagramStyle,
  options?: JobFlowSvgOptions,
): string | undefined {
  const modern = toModernStyle(style);
  return modern
    ? safeRender(() => renderJobFlowSvg(block, modern, options))
    : undefined;
}

export function renderLogicalErToSvgTemplate(
  block: Extract<BlockOf<"data_model">, { mode: "logical" }>,
  style: DiagramStyle,
): string | undefined {
  const modern = toModernStyle(style);
  return modern
    ? safeRender(() => renderLogicalErSvg(block, modern))
    : undefined;
}

export function renderDataModelToSvgTemplate(
  block: Extract<BlockOf<"data_model">, { mode: "physical" }>,
  style: DiagramStyle,
  options?: DataModelSvgOptions,
): string | undefined {
  const modern = toModernStyle(style);
  return modern
    ? safeRender(() => renderDataModelSvg(block, modern, options))
    : undefined;
}
