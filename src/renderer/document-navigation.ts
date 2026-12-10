import type { SpecDocument } from "@jiku-lang/jiku/document";
import { glossaryAnchor } from "@jiku-lang/jiku/glossary-text";
import { stripInlineMarkdown } from "@jiku-lang/jiku/inline-markdown";
import { formatSpecReference, itemTargets } from "@jiku-lang/jiku/spec-link";

const localTargetNamesCache = new WeakMap<
  SpecDocument,
  { blocksRef: unknown; title: string; specKey: string; result: Map<string, string> }
>();

export function localTargetNames(spec: SpecDocument) {
  const cached = localTargetNamesCache.get(spec);
  if (
    cached &&
    cached.blocksRef === spec.blocks &&
    cached.title === spec.title &&
    cached.specKey === spec.spec_key
  ) {
    return cached.result;
  }
  const names = new Map<string, string>();
  names.set(
    formatSpecReference(spec.spec_key),
    stripInlineMarkdown(spec.title).trim() || spec.spec_key,
  );
  for (const block of spec.blocks) {
    names.set(formatSpecReference(spec.spec_key, block.id), block.title);
    for (const item of itemTargets(block))
      names.set(
        formatSpecReference(spec.spec_key, `${block.id}.${item.id}`),
        item.label,
      );
  }
  localTargetNamesCache.set(spec, {
    blocksRef: spec.blocks,
    title: spec.title,
    specKey: spec.spec_key,
    result: names,
  });
  return names;
}

const readerHintsCache = new WeakMap<
  SpecDocument,
  { blocksRef: unknown; result: Map<string, string> }
>();

export function readerHints(spec: SpecDocument) {
  const cached = readerHintsCache.get(spec);
  if (cached && cached.blocksRef === spec.blocks) {
    return cached.result;
  }
  const hints = new Map<string, string>();
  for (const block of spec.blocks) {
    if (block.type === "glossary_items") {
      for (const item of block.items) {
        if (item.id)
          hints.set(`#${glossaryAnchor(block.id, item.id)}`, item.definition);
      }
    }
  }
  readerHintsCache.set(spec, { blocksRef: spec.blocks, result: hints });
  return hints;
}
export function groupMenuBlocks(blocks: SpecDocument["blocks"]) {
  const groups = new Map<
    string | undefined,
    { id: string; title: string; number: number }[]
  >();
  if (!Array.isArray(blocks)) return groups;
  for (const [index, block] of blocks.entries()) {
    const raw =
      block && typeof block === "object"
        ? (block as Record<string, unknown>)
        : null;
    const blockId =
      typeof raw?.id === "string" && raw.id.trim()
        ? raw.id
        : `legacy-block-${index}`;
    const blockTitle =
      typeof raw?.title === "string" && raw.title.trim()
        ? raw.title
        : "（タイトル未設定）";
    const display =
      raw?.display && typeof raw.display === "object"
        ? (raw.display as Record<string, unknown>)
        : null;
    const groupKey =
      typeof display?.menu_group === "string" ? display.menu_group : undefined;
    const item = { id: blockId, title: blockTitle, number: index + 1 };
    const group = groups.get(groupKey);
    if (group) group.push(item);
    else groups.set(groupKey, [item]);
  }
  return groups;
}
