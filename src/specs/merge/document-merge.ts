import {
  defaultSpecType,
  isExtensionBlock,
  type SpecDocument,
  specDocumentIssues,
} from "../document";
import {
  diverged,
  equalValue,
  mergeOrderedKeys,
  resolveThreeWayOrder,
  tryMergeStructuredBlock,
} from "./block-merge";

export const defaultPageMetadata = {
  type: defaultSpecType,
  group_key: null,
  sort_order: 0,
  parent_key: null,
  doc_status: null,
  source_commit: null,
} as const;

export const mergeResolutionActions = [
  "use_result",
  "keep_proposal",
  "keep_current",
] as const;
export type MergeResolutionAction = (typeof mergeResolutionActions)[number];

export const specMergePageFields = [
  "title",
  "description",
  "lang",
  "type",
  "group_key",
  "parent_key",
  "sort_order",
  "doc_status",
  "source_commit",
] as const;
export type SpecMergePageField = (typeof specMergePageFields)[number];

export type SpecMergeConflict =
  | {
      kind:
        | "invalid-source"
        | "page-created"
        | "page-removed"
        | SpecMergePageField
        | "order";
    }
  | { kind: "block"; blockId: string; detail?: string[] };

export type SpecMergeResult = {
  result: SpecDocument;
  conflicts: SpecMergeConflict[];
};

export type MergeCandidatePage = {
  key: string;
  proposal: SpecDocument | null;
  current: SpecDocument | null;
  result: SpecDocument;
  conflicts: readonly SpecMergeConflict[];
  validation_error?: string;
};

export function inheritPageMetadata(
  document: SpecDocument,
  prior?: SpecDocument,
) {
  document.type ??= prior?.type;
  document.sort_order ??= prior?.sort_order;
  if (document.group_key === undefined) document.group_key = prior?.group_key;
  if (document.parent_key === undefined)
    document.parent_key = prior?.parent_key;
  if (document.doc_status === undefined)
    document.doc_status = prior?.doc_status;
  if (document.source_commit === undefined)
    document.source_commit = prior?.source_commit;
}

export function withPageDefaults(doc: SpecDocument) {
  const {
    type = defaultPageMetadata.type,
    group_key = defaultPageMetadata.group_key,
    sort_order = defaultPageMetadata.sort_order,
    parent_key = defaultPageMetadata.parent_key,
    doc_status = defaultPageMetadata.doc_status,
    source_commit = defaultPageMetadata.source_commit,
  } = doc;
  return {
    ...doc,
    type,
    group_key,
    sort_order,
    parent_key,
    doc_status,
    source_commit,
  };
}

export function equalSpecDocument(
  a: SpecDocument | null | undefined,
  b: SpecDocument | null | undefined,
): boolean {
  return equalValue(a && withPageDefaults(a), b && withPageDefaults(b));
}

function collectMergeConflicts(
  original: ReadonlyMap<string, SpecDocument["blocks"][number]>,
  proposed: ReadonlyMap<string, SpecDocument["blocks"][number]>,
  live: ReadonlyMap<string, SpecDocument["blocks"][number]>,
  baseFields: ReturnType<typeof withPageDefaults> | null,
  draftFields: ReturnType<typeof withPageDefaults>,
  liveFields: ReturnType<typeof withPageDefaults>,
  orderConflict: boolean,
): {
  conflicts: SpecMergeConflict[];
  mergedBlocks: Map<string, SpecDocument["blocks"][number]>;
} {
  const mergedBlocks = new Map<string, SpecDocument["blocks"][number]>();
  if (!baseFields) {
    return { conflicts: [{ kind: "page-created" }], mergedBlocks };
  }
  const conflicts: SpecMergeConflict[] = [];
  for (const kind of specMergePageFields) {
    if (diverged(baseFields[kind], draftFields[kind], liveFields[kind])) {
      conflicts.push({ kind });
    }
  }
  if (orderConflict) conflicts.push({ kind: "order" });
  for (const id of new Set([...original.keys(), ...proposed.keys()])) {
    const orig = original.get(id);
    const prop = proposed.get(id);
    const curr = live.get(id);
    if (!diverged(orig, prop, curr)) continue;
    if (
      orig &&
      prop &&
      curr &&
      !isExtensionBlock(orig) &&
      !isExtensionBlock(prop) &&
      !isExtensionBlock(curr)
    ) {
      const structured = tryMergeStructuredBlock(orig, prop, curr);
      if (structured) {
        mergedBlocks.set(id, structured.merged);
        if (structured.hasConflict) {
          conflicts.push(
            structured.detail?.length
              ? { kind: "block", blockId: id, detail: structured.detail }
              : { kind: "block", blockId: id },
          );
        }
        continue;
      }
    }
    conflicts.push({ kind: "block", blockId: id });
  }
  return { conflicts, mergedBlocks };
}

function mergeOrderedBlocks(
  original: ReadonlyMap<string, SpecDocument["blocks"][number]>,
  proposed: ReadonlyMap<string, SpecDocument["blocks"][number]>,
  live: Map<string, SpecDocument["blocks"][number]>,
  order: { primary: string[]; secondary: string[] },
  mergedBlocks: ReadonlyMap<string, SpecDocument["blocks"][number]>,
): SpecDocument["blocks"] {
  for (const [id] of original) if (!proposed.has(id)) live.delete(id);
  for (const [id, block] of proposed) {
    const structured = mergedBlocks.get(id);
    if (structured) live.set(id, structured);
    else if (!equalValue(block, original.get(id))) live.set(id, block);
  }
  const keys = mergeOrderedKeys(order, live);
  return keys.flatMap((k) => live.get(k) ?? []);
}

function resolveMergedMetadata(
  base: SpecDocument | null,
  proposal: SpecDocument,
  current: SpecDocument,
  baseFields: ReturnType<typeof withPageDefaults> | null,
  draftFields: ReturnType<typeof withPageDefaults>,
) {
  const pickMetadata = <K extends keyof typeof defaultPageMetadata>(
    field: K,
  ) =>
    draftFields[field] === baseFields?.[field]
      ? current[field]
      : proposal[field];
  return {
    type: pickMetadata("type"),
    group_key: pickMetadata("group_key"),
    parent_key: pickMetadata("parent_key"),
    sort_order: pickMetadata("sort_order"),
    doc_status: pickMetadata("doc_status"),
    source_commit: pickMetadata("source_commit"),
    title:
      base && proposal.title === base.title ? current.title : proposal.title,
    description:
      base && proposal.description === base.description
        ? current.description
        : proposal.description,
    lang: base && proposal.lang === base.lang ? current.lang : proposal.lang,
  };
}

/**
 * Performs a 3-way merge of a specification document (`base` -> `proposal` and
 * `base` -> `current`), performing element-level merges for structured blocks
 * and reporting any remaining metadata, block-order, block-level, or page-level
 * conflicts.
 */
export function mergeSpecDocuments(
  base: SpecDocument | null,
  proposal: SpecDocument,
  current: SpecDocument | null,
): SpecMergeResult {
  if (current && equalSpecDocument(proposal, current))
    return { result: current, conflicts: [] };
  if (equalSpecDocument(base, current))
    return { result: proposal, conflicts: [] };
  if (!current) {
    const conflicts: SpecMergeConflict[] = equalSpecDocument(base, proposal)
      ? []
      : [{ kind: "page-removed" }];
    return { result: proposal, conflicts };
  }
  if (
    (base && specDocumentIssues(base).length) ||
    specDocumentIssues(current).length
  ) {
    return { result: proposal, conflicts: [{ kind: "invalid-source" }] };
  }
  const original = new Map(base?.blocks.map((b) => [b.id, b]));
  const proposed = new Map(proposal.blocks.map((b) => [b.id, b]));
  const live = new Map(current.blocks.map((b) => [b.id, b]));
  const baseFields = base && withPageDefaults(base);
  const draftFields = withPageDefaults(proposal);
  const liveFields = withPageDefaults(current);
  const order = resolveThreeWayOrder(original, proposed, live);
  const { conflicts, mergedBlocks } = collectMergeConflicts(
    original,
    proposed,
    live,
    baseFields,
    draftFields,
    liveFields,
    order.conflict,
  );
  return {
    conflicts,
    result: {
      ...proposal,
      ...resolveMergedMetadata(
        base,
        proposal,
        current,
        baseFields,
        draftFields,
      ),
      blocks: mergeOrderedBlocks(original, proposed, live, order, mergedBlocks),
    },
  };
}

export function hasPageLevelConflict(
  conflicts: readonly SpecMergeConflict[],
): boolean {
  return conflicts.some(
    (c) =>
      c.kind === "invalid-source" ||
      c.kind === "page-created" ||
      c.kind === "page-removed",
  );
}

/**
 * Checks whether a conflict resolution document modifies metadata, block order,
 * or non-conflicting blocks outside the scope of reported merge conflicts,
 * explicitly declared adjustment blocks, or validation repairs.
 */
export function hasOutsideConflictEdits(
  page: {
    result: SpecDocument;
    conflicts: readonly SpecMergeConflict[];
    validation_error?: string;
  },
  doc: SpecDocument,
  options?: { allowedBlockIds?: readonly string[] },
): boolean {
  const issues = page.validation_error ? specDocumentIssues(page.result) : [];
  const invalid = (field: string) =>
    issues.some((i) => i.path === field || i.path.startsWith(`${field}.`));
  const fields = new Set(page.conflicts.map((c) => c.kind));
  const resolvedFields = withPageDefaults(doc);
  const mergedFields = withPageDefaults(page.result);
  if (
    specMergePageFields.some(
      (field) =>
        !fields.has(field) &&
        !invalid(field) &&
        resolvedFields[field] !== mergedFields[field],
    )
  ) {
    return true;
  }
  const free = new Set([
    ...page.conflicts.flatMap((c) => (c.kind === "block" ? [c.blockId] : [])),
    ...(options?.allowedBlockIds ?? []),
  ]);
  const repairingBlocks = invalid("blocks");
  const counts = new Map<string, number>();
  const blocks = Array.isArray(page.result.blocks) ? page.result.blocks : [];
  for (const block of blocks) {
    if (block?.id) counts.set(block.id, (counts.get(block.id) ?? 0) + 1);
  }
  // Even an array-level error (e.g. duplicate IDs) must preserve independently valid blocks.
  const before = blocks.filter(
    (block) =>
      block?.id &&
      !free.has(block.id) &&
      (!repairingBlocks ||
        (counts.get(block.id) === 1 &&
          !specDocumentIssues({ ...doc, blocks: [block] }).length)),
  );
  const locked = new Set(before.map((b) => b.id));
  const after = doc.blocks.filter((b) =>
    repairingBlocks ? locked.has(b.id) : !free.has(b.id),
  );
  const orderedById = (items: SpecDocument["blocks"]) =>
    [...items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const resultIds = new Set(
    [...counts.keys()].filter((id) => counts.get(id) === 1),
  );
  const resolvedIds = new Set(doc.blocks.map((b) => b.id));
  const reordered =
    !fields.has("order") &&
    !equalValue(
      [...resultIds].filter((id) => resolvedIds.has(id)),
      [...resolvedIds].filter((id) => resultIds.has(id)),
    );
  return (
    reordered ||
    !equalValue(
      fields.has("order") ? orderedById(before) : before,
      fields.has("order") ? orderedById(after) : after,
    )
  );
}

/**
 * Returns the subset of merge resolution actions (`use_result`, `keep_proposal`,
 * `keep_current`) that are valid for the given page without violating schema or
 * outside-conflict edit constraints. Shared by API, Web UI, and public consumers as SSOT.
 */
export function availableMergeActions(
  page: MergeCandidatePage,
): MergeResolutionAction[] {
  const resultIssues = specDocumentIssues(page.result);
  const pageWithValidation = {
    result: page.result,
    conflicts: page.conflicts,
    validation_error:
      page.validation_error ??
      (resultIssues.length
        ? resultIssues.map((i) => `${i.path}: ${i.message}`).join("\n")
        : undefined),
  };
  const pageLevel = hasPageLevelConflict(page.conflicts);
  const actions: MergeResolutionAction[] = [];

  if (resultIssues.length === 0 && page.result.spec_key === page.key) {
    actions.push("use_result");
  }
  if (
    page.proposal !== null &&
    page.proposal.spec_key === page.key &&
    specDocumentIssues(page.proposal).length === 0 &&
    (pageLevel || !hasOutsideConflictEdits(pageWithValidation, page.proposal))
  ) {
    actions.push("keep_proposal");
  }
  if (page.current === null) {
    actions.push("keep_current");
  } else if (
    page.current.spec_key === page.key &&
    specDocumentIssues(page.current).length === 0 &&
    (pageLevel || !hasOutsideConflictEdits(pageWithValidation, page.current))
  ) {
    actions.push("keep_current");
  }
  return actions;
}
