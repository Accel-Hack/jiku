import type { SpecDocument } from "./document";
import { isExtensionBlock } from "./protocol";
import { rasterImageContentType } from "./image-types";
import { extractMarkdownImageAssets, specAssetFilenamePattern, specAssetMaxFilenameLength } from "./markdown-images";

export const recommendedMaxSpecImageAssets = 5;
export const svgAssetContentType = "image/svg+xml";
export type SpecAssetContentType = NonNullable<ReturnType<typeof rasterImageContentType>> | typeof svgAssetContentType;

export function specAssetContentTypeForFilename(
  asset: string,
): SpecAssetContentType | null {
  if (
    asset.length > specAssetMaxFilenameLength ||
    !specAssetFilenamePattern.test(asset)
  ) {
    return null;
  }
  if (asset.toLowerCase().endsWith(".svg")) return svgAssetContentType;
  return rasterImageContentType(asset);
}

function collectBlockImageAssets(
  block: SpecDocument["blocks"][number],
): string[] {
  // Extension blocks are not validated, so their values are never treated as assets.
  if (isExtensionBlock(block)) return [];
  switch (block.type) {
    case "image":
      return [block.asset];
    case "screen_flow":
      return block.screens.flatMap((screen) =>
        screen.asset ? [screen.asset] : [],
      );
    case "architecture":
      if (block.mode === "logical") {
        return block.nodes.flatMap((node) => (node.asset ? [node.asset] : []));
      }
      return block.environments.flatMap((env) =>
        env.nodes.flatMap((node) => (node.asset ? [node.asset] : [])),
      );
    case "markdown":
    case "callout":
      return extractMarkdownImageAssets(block.body);
    case "disclosure":
      return block.items.flatMap((item) =>
        extractMarkdownImageAssets(item.body),
      );
    case "compare":
      return [
        ...extractMarkdownImageAssets(block.left.body),
        ...extractMarkdownImageAssets(block.right.body),
      ];
    case "diagram":
      return [
        ...Object.values(block.nodes ?? {}).flatMap((entry) =>
          entry.details ? extractMarkdownImageAssets(entry.details) : [],
        ),
        ...Object.values(block.edges ?? {}).flatMap((entry) =>
          entry.details ? extractMarkdownImageAssets(entry.details) : [],
        ),
      ];
    case "table":
    case "links":
    case "html":
    case "open_questions":
    case "glossary_items":
    case "acceptance_criteria":
    case "field_definitions":
    case "decision_table":
    case "state_transitions":
    case "api_operation":
    case "data_model":
    case "error_definition":
    case "event_contract":
    case "runbook":
    case "use_case":
    case "slo_targets":
    case "permission_matrix":
    case "decision_record":
    case "config_definitions":
    case "checklist":
    case "code_tabs":
    case "split_view":
    case "requirements":
    case "swimlane":
    case "job_flow":
    case "impact_analysis":
    case "crud_matrix":
    case "embedded_diagram":
    case "record_layout":
    case "data_flow":
    case "report_layout":
    case "screen_layout":
      return [];
    default:
      return block satisfies never;
  }
}

export function collectSpecImageAssets(
  doc: Pick<SpecDocument, "blocks">,
): string[] {
  const seen = new Set<string>();
  const assets: string[] = [];
  for (const block of doc.blocks) {
    for (const asset of collectBlockImageAssets(block)) {
      if (!seen.has(asset)) {
        seen.add(asset);
        assets.push(asset);
      }
    }
  }
  return assets;
}
