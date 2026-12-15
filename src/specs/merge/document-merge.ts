import {
  type DefaultedPageMetadataKey,
  hasPageMetadataDefault,
  isExtensionBlock,
  isIndependentlyValidSpecBlock,
  type PageMetadataKey,
  pageMetadataFields,
  pageMetadataKeys,
  type SpecBlock,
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

export type CustomBlockMerger = (
  base: SpecBlock,
  proposal: SpecBlock,
  current: SpecBlock,
) => { merged: SpecBlock; hasConflict: boolean; detail?: string[] } | null;

export type MergeSpecOptions = {
  mergeBlock?: CustomBlockMerger;
  isCustomBlock?: (block: SpecBlock) => boolean;
  validateBlock?: (
    block: SpecBlock,
  ) => readonly { path: string; message: string }[];
};

const defaultedPageMetadataKeys = pageMetadataKeys.filter(hasPageMetadataDefault);

/** Values an omitted page metadata field compares as (from pageMetadataFields). */
export const defaultPageMetadata = Object.fromEntries(
  defaultedPageMetadataKeys.map((key) => [key, pageMetadataFields[key].default]),
) as {
  readonly [K in DefaultedPageMetadataKey]: (typeof pageMetadataFields)[K]["default"];
};

export const mergeResolutionActions = [
  "use_result",
  "keep_proposal",
  "keep_current",
] as const;
export type MergeResolutionAction = (typeof mergeResolutionActions)[number];

export type SpecMergePageField = "title" | PageMetadataKey;
export const specMergePageFields: readonly SpecMergePageField[] = [
  "title",
  ...pageMetadataKeys,
];


export type SpecMergeConflict =
  | {
      kind:
        | "invalid-source"
        | "invalid-result"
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
  const target = document as Record<DefaultedPageMetadataKey, unknown>;
  for (const key of defaultedPageMetadataKeys) {
    if (target[key] === undefined) target[key] = prior?.[key];
  }
}

export function withPageDefaults(
  doc: SpecDocument,
): SpecDocument & Required<Pick<SpecDocument, DefaultedPageMetadataKey>> {
  const filled: Record<string, unknown> = { ...doc };
  for (const key of defaultedPageMetadataKeys) {
    if (filled[key] === undefined) filled[key] = defaultPageMetadata[key];
  }
  return filled as SpecDocument &
    Required<Pick<SpecDocument, DefaultedPageMetadataKey>>;
}

export function equalSpecDocument(
  a: SpecDocument | null | undefined,
  b: SpecDocument | null | undefined,
): boolean {
  return equalValue(a && withPageDefaults(a), b && withPageDefaults(b));
}

function documentIssuesWithOptions(
  doc: SpecDocument,
  options?: MergeSpecOptions,
): { path: string; message: string }[] {
  if (!options?.isCustomBlock) {
    return specDocumentIssues(doc);
  }
  const builtInBlocks: SpecBlock[] = [];
  const customBlocks: SpecBlock[] = [];
  const seenIds = new Set<string>();
  const issues: { path: string; message: string }[] = [];
  for (const block of doc.blocks) {
    if (seenIds.has(block.id)) {
      issues.push({ path: "blocks", message: "ブロック ID が重複しています。" });
    }
    seenIds.add(block.id);
    if (options.isCustomBlock(block)) {
      customBlocks.push(block);
    } else {
      builtInBlocks.push(block);
    }
  }
  if (customBlocks.length === 0) {
    return specDocumentIssues(doc);
  }
  const metaProbe: SpecDocument = {
    ...doc,
    blocks:
      builtInBlocks.length > 0
        ? builtInBlocks
        : [
            {
              type: "x-jiku.probe" as `x-${string}`,
              id: "probe",
              title: "probe",
            },
          ],
  };
  issues.push(...specDocumentIssues(metaProbe));
  if (options.validateBlock) {
    for (const block of customBlocks) {
      issues.push(...options.validateBlock(block));
    }
  }
  return issues;
}

function collectMergeConflicts(
  original: ReadonlyMap<string, SpecDocument["blocks"][number]>,
  proposed: ReadonlyMap<string, SpecDocument["blocks"][number]>,
  live: ReadonlyMap<string, SpecDocument["blocks"][number]>,
  baseFields: ReturnType<typeof withPageDefaults> | null,
  draftFields: ReturnType<typeof withPageDefaults>,
  liveFields: ReturnType<typeof withPageDefaults>,
  orderConflict: boolean,
  options?: MergeSpecOptions,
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
    if (orig && prop && curr && options?.mergeBlock) {
      const custom = options.mergeBlock(orig, prop, curr);
      if (custom) {
        mergedBlocks.set(id, custom.merged);
        if (custom.hasConflict) {
          conflicts.push(
            custom.detail?.length
              ? { kind: "block", blockId: id, detail: custom.detail }
              : { kind: "block", blockId: id },
          );
        }
        continue;
      }
    }
    if (
      orig &&
      prop &&
      curr &&
      !isExtensionBlock(orig) &&
      !isExtensionBlock(prop) &&
      !isExtensionBlock(curr) &&
      !options?.isCustomBlock?.(orig)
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
  proposal: SpecDocument,
  current: SpecDocument,
  baseFields: ReturnType<typeof withPageDefaults> | null,
  draftFields: ReturnType<typeof withPageDefaults>,
): Pick<SpecDocument, SpecMergePageField> {
  // A field the proposal left as in base keeps the current value.
  const merged: Record<string, unknown> = {};
  for (const field of specMergePageFields) {
    merged[field] =
      baseFields && draftFields[field] === baseFields[field]
        ? current[field]
        : proposal[field];
  }
  return merged as Pick<SpecDocument, SpecMergePageField>;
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
  options?: MergeSpecOptions,
): SpecMergeResult {
  const merged = mergePageCandidate(base, proposal, current, options);
  if (documentIssuesWithOptions(merged.result, options).length > 0) {
    merged.conflicts.push({ kind: "invalid-result" });
  }
  return merged;
}

function mergePageCandidate(
  base: SpecDocument | null,
  proposal: SpecDocument,
  current: SpecDocument | null,
  options?: MergeSpecOptions,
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
    (base && documentIssuesWithOptions(base, options).length) ||
    documentIssuesWithOptions(current, options).length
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
    options,
  );
  return {
    conflicts,
    result: {
      ...proposal,
      ...resolveMergedMetadata(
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
      c.kind === "invalid-result" ||
      c.kind === "page-created" ||
      c.kind === "page-removed",
  );
}

function checkOutsideConflictEdits(
  page: {
    result: SpecDocument;
    conflicts: readonly SpecMergeConflict[];
    validation_error?: string;
  },
  doc: SpecDocument,
  options?: { allowedBlockIds?: readonly string[] },
  precomputedResultIssues?: ReturnType<typeof specDocumentIssues>,
): boolean {
  const needsRepair =
    page.validation_error ||
    page.conflicts.some((c) => c.kind === "invalid-result");
  const issues = needsRepair
    ? (precomputedResultIssues ?? specDocumentIssues(page.result))
    : [];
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
        (counts.get(block.id) === 1 && isIndependentlyValidSpecBlock(block))),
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
  return checkOutsideConflictEdits(page, doc, options);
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
  const proposalIssues =
    page.proposal === null
      ? null
      : page.proposal === page.result
        ? resultIssues
        : specDocumentIssues(page.proposal);
  if (
    page.proposal !== null &&
    page.proposal.spec_key === page.key &&
    proposalIssues!.length === 0 &&
    (pageLevel ||
      !checkOutsideConflictEdits(
        pageWithValidation,
        page.proposal,
        undefined,
        resultIssues,
      ))
  ) {
    actions.push("keep_proposal");
  }
  if (page.current === null) {
    actions.push("keep_current");
  } else {
    const currentIssues =
      page.current === page.result
        ? resultIssues
        : page.current === page.proposal
          ? proposalIssues!
          : specDocumentIssues(page.current);
    if (
      page.current.spec_key === page.key &&
      currentIssues.length === 0 &&
      (pageLevel ||
        !checkOutsideConflictEdits(
          pageWithValidation,
          page.current,
          undefined,
          resultIssues,
        ))
    ) {
      actions.push("keep_current");
    }
  }
  return actions;
}
