import type { SpecDocument } from "./document";
import { isExtensionBlock } from "./protocol";
import {
  type ExternalReference,
  parseExternalReference,
  parseSpecReference,
  type SpecReference,
} from "./spec-link";
import { type CodeReference, parseCodeReference } from "./spec-uri";

function blockLinks(
  block: SpecDocument["blocks"][number],
): (string | undefined)[] {
  if (isExtensionBlock(block)) return [];
  switch (block.type) {
    case "data_model":
      if (block.mode === "logical") {
        return block.entities.map((e) => e.ref);
      }
      return block.tables.flatMap((table) => table.columns.map((c) => c.ref));
    case "api_operation":
      return [
        ...(block.common_response_refs ?? []),
        ...Object.values(block.responses).map((response) => response.error_ref),
      ];
    case "permission_matrix":
      return block.actions.map((entry) => entry.ref);
    case "acceptance_criteria":
      return block.scenarios.flatMap((scenario) => [
        scenario.ref,
        ...(scenario.cases ?? []).map((c) => c.requirement_ref),
      ]);
    case "state_transitions":
      if (block.mode === "multi") {
        return block.axes.flatMap((axis) => [
          ...(axis.creation_transitions ?? []).flatMap((edge) => [
            edge.ref,
            edge.decision_ref,
          ]),
          ...axis.transitions.flatMap((edge) => [edge.ref, edge.decision_ref]),
        ]);
      }
      return [
        ...(block.creation_transitions ?? []).flatMap((edge) => [
          edge.ref,
          edge.decision_ref,
        ]),
        ...block.transitions.flatMap((edge) => [edge.ref, edge.decision_ref]),
      ];
    case "decision_table":
      return [];
    default:
      return block satisfies never;
  }
}

const blockLinksCache = new WeakMap<
  SpecDocument["blocks"][number],
  readonly (string | undefined)[]
>();

function cachedBlockLinks(
  block: SpecDocument["blocks"][number],
): readonly (string | undefined)[] {
  const cached = blockLinksCache.get(block);
  if (cached) return cached;
  const links = blockLinks(block);
  blockLinksCache.set(block, links);
  return links;
}

const specReferencesCache = new WeakMap<
  Pick<SpecDocument, "blocks">,
  { blocksRef: unknown; result: SpecReference[] }
>();

export function collectSpecReferences(document: Pick<SpecDocument, "blocks">) {
  const cached = specReferencesCache.get(document);
  if (cached && cached.blocksRef === document.blocks) return [...cached.result];
  const references = new Map<string, SpecReference>();
  for (const block of document.blocks) {
    for (const href of cachedBlockLinks(block)) {
      if (!href) continue;
      const reference = parseSpecReference(href);
      if (reference) references.set(href, reference);
    }
  }
  const result = [...references.values()];
  specReferencesCache.set(document, { blocksRef: document.blocks, result });
  return [...result];
}

/** Every `spec://` reference with the block it is written in (one entry per block and href). */
export function collectSpecReferencesByBlock(
  document: Pick<SpecDocument, "blocks">,
): { blockId: string; reference: SpecReference }[] {
  const found: { blockId: string; reference: SpecReference }[] = [];
  for (const block of document.blocks) {
    const seen = new Set<string>();
    for (const href of cachedBlockLinks(block)) {
      if (!href || seen.has(href)) continue;
      seen.add(href);
      const reference = parseSpecReference(href);
      if (reference) found.push({ blockId: block.id, reference });
    }
  }
  return found;
}

export function specReferences(document: Pick<SpecDocument, "blocks">) {
  return collectSpecReferences(document).map(({ href }) => href);
}

const externalReferencesCache = new WeakMap<
  Pick<SpecDocument, "blocks">,
  { blocksRef: unknown; result: ExternalReference[] }
>();

export function collectExternalReferences(
  document: Pick<SpecDocument, "blocks">,
): ExternalReference[] {
  const cached = externalReferencesCache.get(document);
  if (cached && cached.blocksRef === document.blocks) return [...cached.result];
  const references = new Map<string, ExternalReference>();
  for (const block of document.blocks) {
    for (const href of cachedBlockLinks(block)) {
      if (!href) continue;
      const reference = parseExternalReference(href);
      if (reference) references.set(href, reference);
    }
  }
  const result = [...references.values()];
  externalReferencesCache.set(document, { blocksRef: document.blocks, result });
  return [...result];
}

/** Every `ref://` reference with the block it is written in (one entry per block and href). */
export function collectExternalReferencesByBlock(
  document: Pick<SpecDocument, "blocks">,
): { blockId: string; reference: ExternalReference }[] {
  const found: { blockId: string; reference: ExternalReference }[] = [];
  for (const block of document.blocks) {
    const seen = new Set<string>();
    for (const href of cachedBlockLinks(block)) {
      if (!href || seen.has(href)) continue;
      seen.add(href);
      const reference = parseExternalReference(href);
      if (reference) found.push({ blockId: block.id, reference });
    }
  }
  return found;
}

export function externalReferences(document: Pick<SpecDocument, "blocks">) {
  return collectExternalReferences(document).map(({ href }) => href);
}

/** Collects every valid `code://` reference appearing across a spec document. */
export function collectCodeReferences(
  document: Pick<SpecDocument, "blocks">,
): CodeReference[] {
  const references = new Map<string, CodeReference>();
  for (const block of document.blocks) {
    for (const href of cachedBlockLinks(block)) {
      if (!href) continue;
      const reference = parseCodeReference(href);
      if (reference) references.set(href, reference);
    }
  }
  return [...references.values()];
}
