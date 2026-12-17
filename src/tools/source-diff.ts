import type { SpecDocument } from "@jiku-lang/jiku/document";
import { diffSpecBehavior, type SpecBehaviorDiff } from "@jiku-lang/jiku/logic";
import { collectSpecReferences } from "@jiku-lang/jiku/references";
import {
  deriveSpecKeyFromPath,
  diffSpecJiku,
  extractEmbeddedJiku,
  isMarkdownFilePath,
  validateJikuInput,
} from "@jiku-lang/jiku/spec-blocks";
import type { JikuSemanticDiff } from "../core/diff";
import { reviewFindings, summarizeReview, type Finding, type Review } from "./review";
export type DiffSourceEntry = {
  file: string;
  source: string;
  /** Shared fallback for a directly selected Markdown revision pair. */
  implicitSpecKey?: string;
};

export type PageDiffEntry = {
  specKey: string;
  action: "added" | "removed" | "modified";
  beforeFile?: string;
  afterFile?: string;
  beforeTitle?: string;
  afterTitle?: string;
  semantic?: JikuSemanticDiff;
  behavior?: SpecBehaviorDiff;
};

export type ImpactedReferenceEntry = {
  fromFile: string;
  fromSpecKey: string;
  href: string;
  targetSpecKey: string;
  targetAnchor?: string;
};

export type SpecProjectDiffResult = {
  version: 1;
  hasChanges: boolean;
  pages: PageDiffEntry[];
  impactedReferences: ImpactedReferenceEntry[];
  review: Review;
};

function hasSemanticChanges(diff: JikuSemanticDiff): boolean {
  return (
    diff.headerChanged ||
    diff.blockOrderChanged ||
    diff.blockChanges.length > 0 ||
    diff.tbdChanges.length > 0
  );
}

function hasBehaviorChanges(diff: SpecBehaviorDiff): boolean {
  return (
    diff.decisionTables.length > 0 ||
    diff.stateMachines.length > 0 ||
    diff.permissionMatrices.length > 0
  );
}

function parseEntry(entry: DiffSourceEntry): {
  file: string;
  source: string;
  compareSource: string;
  specKey: string;
  title?: string;
  document?: SpecDocument;
  validation: ReturnType<typeof validateJikuInput>;
} {
  const isMd = isMarkdownFilePath(entry.file);
  const res = validateJikuInput(entry.source, {
    allowTbd: true,
    filePath: entry.file,
    specKey: entry.implicitSpecKey,
  });
  const embedded = isMd ? extractEmbeddedJiku(entry.source) : undefined;
  const compareSource = embedded?.combinedSource ?? entry.source;
  const specKey =
    res.ast.header?.specKey ??
    res.document?.spec_key ??
    embedded?.frontmatterSpecKey ??
    entry.implicitSpecKey ??
    (isMd ? deriveSpecKeyFromPath(entry.file) : entry.file.split(/[\\/]/).pop()!.replace(/\.jiku$/, ""));
  return {
    file: entry.file,
    source: entry.source,
    compareSource,
    specKey,
    title: res.ast.header?.title ?? res.document?.title,
    document: res.document,
    validation: res,
  };
}

/**
 * Compares two sets of `.jiku` / Markdown-embedded Jiku pages by `spec_key`,
 * producing semantic AST diffs (ignoring comments, prose & formatting),
 * Layer 3 behavioral diffs (`decision_table`, `state_transitions`,
 * `permission_matrix`), TBD deltas, and cross-page impacted references.
 */
export function diffSpecSources(
  beforeSources: readonly DiffSourceEntry[],
  afterSources: readonly DiffSourceEntry[],
): SpecProjectDiffResult {
  function index(sources: readonly DiffSourceEntry[]) {
    const entries = new Map<string, ReturnType<typeof parseEntry>>();
    for (const source of sources) {
      const parsed = parseEntry(source);
      const previous = entries.get(parsed.specKey);
      if (previous) {
        throw new Error(`Duplicate spec_key "${parsed.specKey}" in ${previous.file} and ${source.file}. Set a unique spec_key.`);
      }
      entries.set(parsed.specKey, parsed);
    }
    return entries;
  }
  const beforeMap = index(beforeSources);
  const afterMap = index(afterSources);

  const keys = [...new Set([...beforeMap.keys(), ...afterMap.keys()])].sort();
  const pages: PageDiffEntry[] = [];
  const findings: Finding[] = [];
  const changedSpecKeys = new Set<string>();
  const changedAnchors = new Set<string>();

  for (const specKey of keys) {
    const before = beforeMap.get(specKey);
    const after = afterMap.get(specKey);
    if (!before && after) {
      findings.push(...reviewFindings(undefined, after));
      pages.push({
        specKey,
        action: "added",
        afterFile: after.file,
        ...(after.title ? { afterTitle: after.title } : {}),
      });
      changedSpecKeys.add(specKey);
      continue;
    }
    if (before && !after) {
      findings.push(...reviewFindings(before));
      pages.push({
        specKey,
        action: "removed",
        beforeFile: before.file,
        ...(before.title ? { beforeTitle: before.title } : {}),
      });
      changedSpecKeys.add(specKey);
      continue;
    }
    if (!before || !after) continue;

    const semantic = diffSpecJiku(before.compareSource, after.compareSource);
    let behavior: SpecBehaviorDiff | undefined;
    if (before.document && after.document) {
      const b = diffSpecBehavior(before.document, after.document);
      if (hasBehaviorChanges(b)) behavior = b;
    }

    const pageFindings = reviewFindings(before, after, behavior);
    findings.push(...pageFindings);
    if (hasSemanticChanges(semantic) || behavior) {
      if (!pageFindings.length) findings.push({
        impact: "impact", file: after.file, side: "after", reason: "metadata_changed",
        example: specKey, test: "Verify page metadata and references",
      });
      pages.push({
        specKey,
        action: "modified",
        beforeFile: before.file,
        afterFile: after.file,
        ...(before.title ? { beforeTitle: before.title } : {}),
        ...(after.title ? { afterTitle: after.title } : {}),
        semantic,
        ...(behavior ? { behavior } : {}),
      });
      changedSpecKeys.add(specKey);
      for (const blk of semantic.blockChanges) {
        changedAnchors.add(`${specKey}#${blk.id}`);
      }
    }
  }

  // Find cross-page references in `afterSources` pointing to any modified or removed target.
  const impactedReferences: ImpactedReferenceEntry[] = [];
  const seenImpact = new Set<string>();
  for (const entry of afterMap.values()) {
    if (!entry.document) continue;
    for (const ref of collectSpecReferences(entry.document)) {
      if (ref.key === entry.specKey) continue;
      const targetPageRemovedOrChanged = changedSpecKeys.has(ref.key);
      if (!targetPageRemovedOrChanged) continue;
      const targetAction = pages.find((p) => p.specKey === ref.key)?.action;
      const anchorRoot = ref.anchor?.split(".")[0];
      const hit =
        targetAction === "removed" ||
        !ref.anchor ||
        (anchorRoot ? changedAnchors.has(`${ref.key}#${anchorRoot}`) : false);
      if (!hit) continue;
      const dedupeKey = `${entry.file}\0${ref.href}`;
      if (seenImpact.has(dedupeKey)) continue;
      seenImpact.add(dedupeKey);
      impactedReferences.push({
        fromFile: entry.file,
        fromSpecKey: entry.specKey,
        href: ref.href,
        targetSpecKey: ref.key,
        ...(ref.anchor ? { targetAnchor: ref.anchor } : {}),
      });
    }
  }

  return {
    version: 1,
    hasChanges: pages.length > 0,
    pages,
    impactedReferences,
    review: summarizeReview(findings),
  };
}
