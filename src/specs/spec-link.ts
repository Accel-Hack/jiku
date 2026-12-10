import type { SpecBlock, SpecDocument } from "./document";
import { isExtensionBlock } from "./protocol";
import {
  type CodeReference,
  type ExternalReference,
  externalReference,
  externalReferenceSource,
  formatCodeReference,
  formatExternalReference,
  formatSpecReference,
  isExtendedReference,
  isHttpReference,
  parseCodeReference,
  parseExternalReference,
  parseSpecReference,
  refUriScheme,
  type SpecReference,
  specKeyPattern,
  specKeyPatternSource,
  specUriScheme,
} from "./spec-uri";

export {
  externalReference,
  externalReferenceSource,
  formatCodeReference,
  formatExternalReference,
  formatSpecReference,
  isExtendedReference,
  isHttpReference,
  parseCodeReference,
  parseExternalReference,
  parseSpecReference,
  refUriScheme,
  specKeyPattern,
  specKeyPatternSource,
  type CodeReference,
  type ExternalReference,
  type SpecReference,
  specUriScheme,
};

// Historical rows can contain incomplete blocks until a repair is approved.
function storedItems<T>(items: readonly T[] | undefined) {
  return Array.isArray(items) ? items.filter((item) => item != null) : [];
}

// Dots separate stable block, item, and (for data models) column identifiers.
export function itemTargets(
  block: SpecBlock,
): { id: string; label: string }[] {
  if (isExtensionBlock(block)) return [];
  switch (block.type) {
    case "data_model":
      if (block.mode === "logical") {
        return storedItems(block.entities).map((e) => ({
          id: e.id,
          label: e.title,
        }));
      }
      return storedItems(block.tables).flatMap((t) => [
        { id: t.name, label: t.name },
        ...storedItems(t.columns).map((c) => ({
          id: `${t.name}.${c.name}`,
          label: `${t.name}.${c.name}`,
        })),
      ]);
    case "field_definitions":
      return storedItems(block.fields).flatMap((f) =>
        f.id ? [{ id: f.id, label: f.name }] : [],
      );
    case "acceptance_criteria":
      return storedItems(block.scenarios).flatMap((scenario) =>
        storedItems(scenario.cases).map((c) => ({
          id: c.id,
          label: `${scenario.title} / ${c.id}`,
        })),
      );
    case "requirements":
      return storedItems(block.items).map((r) => ({ id: r.id, label: r.goal }));
    case "architecture":
      if (block.mode === "logical") {
        return storedItems(block.nodes).map((n) => ({
          id: n.id,
          label: n.title,
        }));
      }
      return [];
    case "report_layout":
      return storedItems(block.sections).flatMap((s) =>
        storedItems(s.fields).map((f) => ({ id: f.id, label: f.title })),
      );
    case "state_transitions":
      return [
        ...(block.mode === "multi"
          ? storedItems(block.axes).map((axis) => ({
              id: axis.id,
              label: axis.title,
            }))
          : []),
        ...storedItems(block.flags).map((flag) => ({
          id: flag.id,
          label: flag.title,
        })),
      ];
    case "screen_flow":
      return storedItems(block.screens).map((screen) => ({
        id: screen.id,
        label: screen.title,
      }));
    case "screen_layout":
      return storedItems(block.regions).map((region) => ({
        id: region.id,
        label: region.title,
      }));
    case "data_flow":
      if (block.mode === "pipeline") {
        return storedItems(block.stages).map((s) => ({
          id: s.id,
          label: s.title,
        }));
      }
      return [];
    default:
      return [];
  }
}

export function blockAnchors(block: SpecBlock) {
  return [
    block.id,
    ...itemTargets(block).flatMap((item) =>
      item.id ? [`${block.id}.${item.id}`] : [],
    ),
  ];
}

export function formatBlockItemTitle(
  blockTitle: string,
  itemLabel: string,
): string {
  return `${blockTitle} / ${itemLabel}`;
}

const pageBlockIndexCache = new WeakMap<
  SpecDocument,
  Map<string, SpecBlock>
>();
const blockItemLabelCache = new WeakMap<SpecBlock, Map<string, string>>();

function getPageBlockIndex(page: SpecDocument): Map<string, SpecBlock> {
  let index = pageBlockIndexCache.get(page);
  if (!index) {
    index = new Map();
    for (const b of page.blocks) {
      if (!index.has(b.id)) index.set(b.id, b);
    }
    pageBlockIndexCache.set(page, index);
  }
  return index;
}

function getBlockItemLabels(block: SpecBlock): Map<string, string> {
  let labels = blockItemLabelCache.get(block);
  if (!labels) {
    labels = new Map();
    for (const item of itemTargets(block)) {
      if (item.id && !labels.has(item.id)) {
        labels.set(item.id, item.label);
      }
    }
    blockItemLabelCache.set(block, labels);
  }
  return labels;
}

export function referenceTitle(page: SpecDocument, anchor: string) {
  const dotIdx = anchor.indexOf(".");
  if (dotIdx === -1) {
    return getPageBlockIndex(page).get(anchor)?.title;
  }
  const blockId = anchor.slice(0, dotIdx);
  const itemPath = anchor.slice(dotIdx + 1);
  const block = getPageBlockIndex(page).get(blockId);
  if (!block) return undefined;
  const label = getBlockItemLabels(block).get(itemPath);
  if (label !== undefined) return formatBlockItemTitle(block.title, label);
}

export function hasReferenceTarget(
  ref: SpecReference,
  page: SpecDocument | undefined,
) {
  return (
    page?.spec_key === ref.key &&
    (!ref.anchor || referenceTitle(page, ref.anchor) !== undefined)
  );
}
