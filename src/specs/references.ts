import type { SpecDocument } from "./document";
import { isExtensionBlock } from "./protocol";
import { inlineMarkdownLinks, mayContainMarkdownLink } from "./inline-markdown";
import { parseSpecMarkdown } from "./markdown-parser";
import {
  type ExternalReference,
  parseExternalReference,
  parseSpecReference,
  type SpecReference,
} from "./spec-link";
import { type CodeReference, parseCodeReference } from "./spec-uri";

function markdownLinks(body: string) {
  if (!mayContainMarkdownLink(body)) return [];
  const tree = parseSpecMarkdown(body);
  const nodes = [...tree.children];
  const links: string[] = [];
  const references: string[] = [];
  const definitions = new Map<string, string>();
  // Traverse in document order so duplicate definitions use the first one.
  nodes.reverse();
  while (nodes.length) {
    const node = nodes.pop();
    if (!node) break;
    if (node.type === "link") links.push(node.url);
    if (node.type === "linkReference") references.push(node.identifier);
    if (node.type === "definition" && !definitions.has(node.identifier))
      definitions.set(node.identifier, node.url);
    if ("children" in node)
      for (let i = node.children.length - 1; i >= 0; i--) {
        const child = node.children[i];
        if (child) nodes.push(child);
      }
  }
  for (const ref of references) {
    const url = definitions.get(ref);
    if (url) links.push(url);
  }
  return links;
}

function blockLinks(
  block: SpecDocument["blocks"][number],
): (string | undefined)[] {
  // Extension blocks are not validated, so their values are never resolved as references.
  if (isExtensionBlock(block)) return [];
  switch (block.type) {
    case "requirements":
      return block.items.flatMap((r) => [
        ...(r.design_refs ?? []),
        ...(r.test_refs ?? []),
      ]);
    case "architecture":
      if (block.mode === "logical") {
        return [
          ...block.nodes.map((n) => n.ref),
          ...block.connections.map((c) => c.ref),
        ];
      }
      return block.environments.flatMap((e) => [
        ...e.nodes.map((n) => n.ref),
        ...e.connections.map((c) => c.ref),
      ]);
    case "data_model":
      if (block.mode === "logical") {
        return block.entities.map((e) => e.ref);
      }
      return [];
    case "job_flow":
      return block.jobs.flatMap((j) => [j.ref, j.error_ref, j.runbook_ref]);
    case "impact_analysis":
      return [
        block.origin,
        ...block.findings.flatMap((f) => [
          ...(f.via ?? []),
          f.target,
          f.test_ref,
        ]),
      ];
    case "crud_matrix":
      return [...block.functions, ...block.resources].map((i) => i.ref);
    case "data_flow":
      if (block.mode === "mapping") {
        return block.mappings.flatMap((m) => [
          ...(m.source_refs ?? []),
          m.target_ref,
        ]);
      }
      return block.stages.map((s) => s.ref);
    case "report_layout":
      return block.sections.flatMap((s) => s.fields.map((f) => f.ref));
    case "api_operation":
      return [
        ...(block.common_response_refs ?? []),
        ...Object.values(block.responses).map((response) => response.error_ref),
      ];
    case "event_contract":
      return [block.recovery_ref];
    case "runbook":
      return block.steps.map((step) => step.on_fail_ref);
    case "use_case":
      return (block.extensions ?? []).map((ext) => ext.error_ref);
    case "slo_targets":
      return block.targets.flatMap((target) => [
        target.runbook_ref,
        ...(target.alerts ?? []).map((a) => a.runbook_ref),
      ]);
    case "permission_matrix":
      return block.actions.map((entry) => entry.ref);
    case "decision_record":
      return [block.superseded_by];
    case "checklist":
      return block.items.map((entry) => entry.ref);
    case "compare":
      return [
        ...markdownLinks(block.left.body),
        ...markdownLinks(block.right.body),
      ];
    case "acceptance_criteria":
      return block.scenarios.flatMap((scenario) => [
        scenario.ref,
        ...(scenario.cases ?? []).map((c) => c.requirement_ref),
      ]);
    case "field_definitions":
      return block.fields.map((field) => field.ref);
    case "state_transitions":
      if (block.mode === "multi") {
        return block.axes.flatMap((axis) => [
          ...(axis.creation_transitions ?? []).map((edge) => edge.ref),
          ...axis.transitions.map((edge) => edge.ref),
        ]);
      }
      return [
        ...(block.creation_transitions ?? []).map((edge) => edge.ref),
        ...block.transitions.map((edge) => edge.ref),
      ];
    case "links":
      return block.items.map((item) => item.href);
    case "disclosure":
      return block.items.flatMap((item) => markdownLinks(item.body));
    case "markdown":
    case "callout":
      return markdownLinks(block.body);
    case "image":
      return block.annotations?.map((a) => a.ref) ?? [];
    case "table":
      return block.rows.flatMap((row) =>
        row.flatMap((cell) => inlineMarkdownLinks(cell)),
      );
    case "diagram":
      return [
        ...Object.values(block.nodes ?? {}).flatMap((entry) => [
          ...(entry.ref ? [entry.ref] : []),
          ...(entry.details ? markdownLinks(entry.details) : []),
        ]),
        ...Object.values(block.edges ?? {}).flatMap((entry) => [
          ...(entry.ref ? [entry.ref] : []),
          ...(entry.details ? markdownLinks(entry.details) : []),
        ]),
      ];
    case "screen_flow":
      return [
        ...block.screens.flatMap((screen) => (screen.ref ? [screen.ref] : [])),
        ...block.transitions.flatMap((transition) =>
          transition.to_ref ? [transition.to_ref] : [],
        ),
      ];
    case "swimlane":
    case "embedded_diagram":
    case "record_layout":
    case "html":
    case "open_questions":
    case "glossary_items":
    case "decision_table":
    case "error_definition":
    case "config_definitions":
    case "code_tabs":
    case "screen_layout":
    case "split_view":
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
