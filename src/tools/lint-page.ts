import {
  formatJikuDiagnostic,
  validateJikuInput,
} from "@jiku-lang/jiku/spec-blocks";
import { blockManifestByType } from "@jiku-lang/jiku/block-manifest";
import type {
  Block,
  BlockOf,
  ExtensionBlock,
  SpecDocument,
} from "@jiku-lang/jiku/document";
import { isExtensionBlock } from "@jiku-lang/jiku/protocol";
import {
  collectCrossPageLintWarningsFromSummaries,
  extractGlossaryAvoidEntries,
  extractProseBlocks,
  type ProjectLintPageInput,
  type SpecLintWarning,
} from "@jiku-lang/jiku/lint";
import { collectSpecSoftWarnings } from "@jiku-lang/jiku/soft-warnings";
import {
  collectSpecImageAssets,
  recommendedMaxSpecImageAssets,
} from "@jiku-lang/jiku/asset";
import { blockAnchors } from "@jiku-lang/jiku/spec-link";
import { collectSpecReferences } from "@jiku-lang/jiku/references";
import type { JikuPackRegistry } from "../specs/jiku/pack-registry";
import type { JikuDiagnostic, JikuSpan } from "../core/types";

export type InspectLintPageOptions = {
  registry?: JikuPackRegistry;
};

/** One page-level finding, before the file name is attached. */
export type LintPageDiagnostic = Pick<
  JikuDiagnostic,
  "code" | "severity" | "message" | "span" | "path"
>;

export type LintPageReference = ReturnType<typeof collectSpecReferences>[number] & {
  span?: JikuSpan;
};

export type CrossPageLintPageInput = ProjectLintPageInput & {
  spans?: Record<string, JikuSpan>;
};

export type LintPageExtensionBlock = {
  block: ExtensionBlock;
  span?: JikuSpan;
};

export type LintPageResult =
  | {
      ok: true;
      key: string;
      headerSpan?: JikuSpan;
      anchors: string[];
      anchorSet?: ReadonlySet<string>;
      references: LintPageReference[];
      warnings: LintPageDiagnostic[];
      packErrors?: LintPageDiagnostic[];
      crossPage: CrossPageLintPageInput;
      extensionBlocks?: LintPageExtensionBlock[];
    }
  | { ok: false; errors: LintPageDiagnostic[]; message: string };

/** `unused_group` → `JIKU_LINT_UNUSED_GROUP`. */
function lintRuleCode(rule: string): string {
  return `JIKU_LINT_${rule.toUpperCase()}`;
}

function normalizeForOffsets(source: string): string {
  const withoutBom = source.startsWith("\ufeff") ? source.slice(1) : source;
  if (!withoutBom.includes("\r")) return withoutBom;
  return withoutBom.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
}

function computeLineStarts(text: string): number[] {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) starts.push(i + 1);
  }
  return starts;
}

function offsetToPosition(
  lineStarts: readonly number[],
  offset: number,
): { line: number; col: number; offset: number } {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid]! <= offset) lo = mid;
    else hi = mid - 1;
  }
  return {
    line: lo + 1,
    col: offset - lineStarts[lo]! + 1,
    offset,
  };
}

function lookupNearestSpan(
  spanMap: ReadonlyMap<string, JikuSpan> | undefined,
  dotPath: string,
): JikuSpan | undefined {
  if (!spanMap) return undefined;
  let cursor = dotPath;
  while (cursor.length > 0) {
    const found = spanMap.get(cursor);
    if (found) return found;
    const lastDot = cursor.lastIndexOf(".");
    if (lastDot < 0) break;
    cursor = cursor.slice(0, lastDot);
  }
  return undefined;
}

function bracketToDotPath(path: string): string {
  return path.replace(/\[(\d+)\]/g, ".$1").replace(/^\./, "");
}

function resolveWarningSpan(
  page: SpecDocument,
  warning: SpecLintWarning,
  blockIndexById: ReadonlyMap<string, number>,
  spanMap: ReadonlyMap<string, JikuSpan> | undefined,
  blockSpans: Readonly<Record<string, JikuSpan>>,
): JikuSpan | undefined {
  const blockIndex = blockIndexById.get(warning.blockId);
  const blockSpan = blockSpans[warning.blockId];
  if (blockIndex === undefined) return blockSpan;
  const base = `blocks.${blockIndex}`;
  const block = page.blocks[blockIndex];

  if (warning.rule === "invisible_character" && warning.path) {
    const dotted = bracketToDotPath(warning.path);
    return (
      lookupNearestSpan(spanMap, `${base}.${dotted}`) ?? blockSpan
    );
  }

  if (block && warning.targetId) {
    const targetId = warning.targetId;
    if (warning.rule === "unused_group" && "groups" in block && Array.isArray(block.groups)) {
      const idx = block.groups.findIndex((g) => g.id === targetId);
      if (idx >= 0) return lookupNearestSpan(spanMap, `${base}.groups.${idx}`) ?? blockSpan;
    } else if (warning.rule === "isolated_screen" && block.type === "screen_flow") {
      const idx = block.screens.findIndex((s) => s.id === targetId);
      if (idx >= 0) return lookupNearestSpan(spanMap, `${base}.screens.${idx}`) ?? blockSpan;
    } else if (warning.rule === "isolated_node" && block.type === "architecture") {
      if (block.mode === "logical") {
        const idx = block.nodes.findIndex((n) => n.id === targetId);
        if (idx >= 0) return lookupNearestSpan(spanMap, `${base}.nodes.${idx}`) ?? blockSpan;
      } else {
        for (let e = 0; e < block.environments.length; e += 1) {
          const idx = block.environments[e]!.nodes.findIndex((n) => n.id === targetId);
          if (idx >= 0) {
            return (
              lookupNearestSpan(spanMap, `${base}.environments.${e}.nodes.${idx}`) ??
              blockSpan
            );
          }
        }
      }
    } else if (warning.rule === "isolated_job" && block.type === "job_flow") {
      const idx = block.jobs.findIndex((j) => j.id === targetId);
      if (idx >= 0) return lookupNearestSpan(spanMap, `${base}.jobs.${idx}`) ?? blockSpan;
    } else if (warning.rule === "isolated_stage" && block.type === "data_flow" && block.mode === "pipeline") {
      const idx = block.stages.findIndex((s) => s.id === targetId);
      if (idx >= 0) return lookupNearestSpan(spanMap, `${base}.stages.${idx}`) ?? blockSpan;
    } else if (warning.rule === "isolated_step" && block.type === "swimlane") {
      const idx = block.steps.findIndex((s) => s.id === targetId);
      if (idx >= 0) return lookupNearestSpan(spanMap, `${base}.steps.${idx}`) ?? blockSpan;
    } else if (warning.rule === "state_invariant_violation" && block.type === "state_transitions") {
      const idx = (block.invariants ?? []).findIndex((inv) => inv.id === targetId);
      if (idx >= 0) return lookupNearestSpan(spanMap, `${base}.invariants.${idx}`) ?? blockSpan;
    } else if (warning.rule === "decision_table_conflict" && block.type === "decision_table") {
      const firstRow = Number.parseInt(targetId.split("-")[0] ?? "", 10) - 1;
      if (Number.isInteger(firstRow) && firstRow >= 0) {
        return lookupNearestSpan(spanMap, `${base}.rules.${firstRow}`) ?? blockSpan;
      }
    } else if (warning.rule === "acceptance_case_mismatch" && block.type === "acceptance_criteria") {
      for (let s = 0; s < block.scenarios.length; s += 1) {
        const cases = block.scenarios[s]?.cases ?? [];
        const c = cases.findIndex((entry) => entry.id === targetId);
        if (c >= 0) {
          return lookupNearestSpan(spanMap, `${base}.scenarios.${s}.cases.${c}`) ?? blockSpan;
        }
      }
    } else if (warning.rule === "api_example_invalid") {
      if (targetId === "payload") {
        return lookupNearestSpan(spanMap, `${base}.payload.example`) ?? blockSpan;
      }
      if (targetId.startsWith("request_body:")) {
        const media = targetId.slice("request_body:".length);
        return (
          lookupNearestSpan(spanMap, `${base}.request_body.content.${media}.example`) ??
          lookupNearestSpan(spanMap, `${base}.request_body`) ??
          blockSpan
        );
      }
      if (targetId.startsWith("response:")) {
        const rest = targetId.slice("response:".length);
        const sep = rest.indexOf(":");
        const code = sep >= 0 ? rest.slice(0, sep) : rest;
        const media = sep >= 0 ? rest.slice(sep + 1) : "";
        return (
          (media
            ? lookupNearestSpan(spanMap, `${base}.responses.${code}.content.${media}.example`)
            : undefined) ??
          lookupNearestSpan(spanMap, `${base}.responses.${code}`) ??
          blockSpan
        );
      }
    }
  }

  return blockSpan;
}

/**
 * Page-local checks with stable diagnostic codes. `lintSpecs` and the
 * standalone binary (`native/`) both call this, so their results agree.
 */
export function inspectLintPageDiagnostics(
  source: string,
  file?: string,
  options?: InspectLintPageOptions,
): LintPageResult {
  const registry = options?.registry;
  const validated = validateJikuInput(source, {
    allowTbd: false,
    ...(file ? { filePath: file } : {}),
    ...(registry ? { registry } : {}),
  });
  if (!validated.valid || !validated.document) {
    const errors = validated.diagnostics.filter((d) => d.severity === "error");
    const shown = validated.diagnostics.filter(
      (d) =>
        d.severity === "error" ||
        (d.severity === "info" && d.code === "JIKU_SCHEMA_HINT"),
    );
    return {
      ok: false,
      errors,
      message: shown.map(formatJikuDiagnostic).join("\n"),
    };
  }

  const page: SpecDocument = validated.document;
  const spanMap = validated.spanMap;
  const headerSpan = validated.ast.header?.span ?? spanMap?.get("spec_key");

  const blockIndexById = new Map<string, number>();
  const blockSpans: Record<string, JikuSpan> = {};
  const crossPageSpans: Record<string, JikuSpan> = {};
  for (let i = 0; i < page.blocks.length; i += 1) {
    const block = page.blocks[i]!;
    blockIndexById.set(block.id, i);
    const span = validated.ast.blocks[i]?.span ?? spanMap?.get(`blocks.${i}`);
    if (span) {
      blockSpans[block.id] = span;
      crossPageSpans[block.id] = span;
    }
    if (block.type === "acceptance_criteria") {
      for (let s = 0; s < block.scenarios.length; s += 1) {
        const cases = block.scenarios[s]?.cases ?? [];
        for (let c = 0; c < cases.length; c += 1) {
          const entry = cases[c]!;
          const caseSpan =
            lookupNearestSpan(spanMap, `blocks.${i}.scenarios.${s}.cases.${c}`) ??
            span;
          if (caseSpan) crossPageSpans[`${block.id}.${entry.id}`] = caseSpan;
        }
      }
    }
  }

  // Filter out custom pack blocks (those registered in `registry` that are not built-in
  // standard blocks) before calling built-in exhaustive block analyzers.
  const builtInBlocks = registry
    ? page.blocks.filter(
        (b) => !registry.has(b.type) || blockManifestByType.has(b.type as Block["type"]),
      )
    : page.blocks;
  const builtInPage: SpecDocument =
    builtInBlocks.length === page.blocks.length
      ? page
      : { ...page, blocks: builtInBlocks };

  const {
    warnings: softMessages,
    missingFields,
    lintWarnings,
  } = collectSpecSoftWarnings(builtInPage);
  const warnings: LintPageDiagnostic[] = [];
  const packErrors: LintPageDiagnostic[] = [];
  const missing =
    missingFields.length > 0 && softMessages.length > lintWarnings.length
      ? softMessages[0]
      : undefined;
  if (missing) {
    const firstMissingBlockId = missingFields[0]?.blockId;
    const span =
      (firstMissingBlockId ? blockSpans[firstMissingBlockId] : undefined) ??
      headerSpan;
    warnings.push({
      code: "JIKU_MISSING_FIELDS",
      severity: "warning",
      message: missing,
      ...(span ? { span } : {}),
    });
  }
  for (const warning of lintWarnings) {
    const span = resolveWarningSpan(
      page,
      warning,
      blockIndexById,
      spanMap,
      blockSpans,
    );
    warnings.push({
      code: lintRuleCode(warning.rule),
      severity: "warning",
      message: warning.message,
      ...(span ? { span } : {}),
    });
  }
  const images = collectSpecImageAssets(builtInPage).length;
  if (images > recommendedMaxSpecImageAssets) {
    const firstImageBlock = builtInPage.blocks.find(
      (b) =>
        b.type === "image" ||
        (b.type === "screen_flow" && b.screens.some((s) => Boolean(s.asset))) ||
        (b.type === "architecture" &&
          (b.mode === "logical"
            ? b.nodes.some((n) => Boolean(n.asset))
            : b.environments.some((e) => e.nodes.some((n) => Boolean(n.asset))))),
    );
    const span =
      (firstImageBlock ? blockSpans[firstImageBlock.id] : undefined) ??
      headerSpan;
    warnings.push({
      code: "JIKU_TOO_MANY_IMAGES",
      severity: "warning",
      message: `画像が ${images} 点あります（推奨上限 ${recommendedMaxSpecImageAssets} 点）。`,
      ...(span ? { span } : {}),
    });
  }

  // Attach spans to collected spec:// references using AST &ref literals first,
  // falling back to exact UTF-16 substring search in normalized source (e.g. Markdown links).
  const literalSpansByHref = new Map<string, JikuSpan[]>();
  for (const refItem of validated.references) {
    if (!refItem.span) continue;
    const list = literalSpansByHref.get(refItem.resolved);
    if (list) list.push(refItem.span);
    else literalSpansByHref.set(refItem.resolved, [refItem.span]);
  }
  const normalizedSource = normalizeForOffsets(source);
  const lineStarts = computeLineStarts(normalizedSource);
  const searchCursorByHref = new Map<string, number>();

  const references: LintPageReference[] = collectSpecReferences(builtInPage).map(
    (ref) => {
      const queued = literalSpansByHref.get(ref.href);
      if (queued && queued.length > 0) {
        return { ...ref, span: queued.shift() };
      }
      const from = searchCursorByHref.get(ref.href) ?? 0;
      let idx = normalizedSource.indexOf(ref.href, from);
      if (idx < 0 && from > 0) idx = normalizedSource.indexOf(ref.href, 0);
      if (idx >= 0) {
        searchCursorByHref.set(ref.href, idx + ref.href.length);
        const span: JikuSpan = {
          start: offsetToPosition(lineStarts, idx),
          end: offsetToPosition(lineStarts, idx + ref.href.length),
        };
        return { ...ref, span };
      }
      return { ...ref, ...(headerSpan ? { span: headerSpan } : {}) };
    },
  );

  const anchorList = page.blocks.flatMap(blockAnchors);
  const anchorSet = new Set(anchorList);

  if (registry) {
    for (const block of page.blocks) {
      const def = registry.get(block.type);
      if (!def) continue;
      const bSpan = blockSpans[block.id];
      if (def.lint) {
        for (const diag of def.lint(block as Record<string, unknown>, page)) {
          const item: LintPageDiagnostic = {
            code: diag.code ?? "JIKU_EXTENSION_INVALID",
            severity: diag.severity ?? "warning",
            message: diag.message,
            ...(diag.path ? { path: diag.path } : {}),
            ...(diag.span ?? bSpan ? { span: diag.span ?? bSpan } : {}),
          };
          if (item.severity === "error") packErrors.push(item);
          else warnings.push(item);
        }
      }
      if (def.anchors) {
        for (const extraAnchor of def.anchors(block as Record<string, unknown>)) {
          if (!anchorSet.has(extraAnchor)) {
            anchorSet.add(extraAnchor);
            anchorList.push(extraAnchor);
          }
        }
      }
      if (def.references) {
        for (const extraRef of def.references(block as Record<string, unknown>)) {
          const queued = literalSpansByHref.get(extraRef.href);
          const span =
            extraRef.span ??
            (queued && queued.length > 0 ? queued.shift() : undefined) ??
            bSpan ??
            headerSpan;
          references.push({
            key: extraRef.key,
            ...(extraRef.anchor ? { anchor: extraRef.anchor } : {}),
            href: extraRef.href,
            ...(span ? { span } : {}),
          });
        }
      }
    }
  }

  const crossPage: CrossPageLintPageInput = {
    spec_key: page.spec_key,
    decisionTables: builtInPage.blocks.filter(
      (b): b is BlockOf<"decision_table"> => b.type === "decision_table",
    ),
    acceptanceBlocks: builtInPage.blocks.filter(
      (b): b is BlockOf<"acceptance_criteria"> =>
        b.type === "acceptance_criteria",
    ),
    glossaryAvoids: extractGlossaryAvoidEntries(builtInPage.blocks),
    proseBlocks: extractProseBlocks(builtInPage.blocks),
    spans: crossPageSpans,
  };
  const extensionBlocks: LintPageExtensionBlock[] = [];
  for (const block of page.blocks) {
    if (isExtensionBlock(block) && !registry?.has(block.type)) {
      const span = blockSpans[block.id];
      extensionBlocks.push({ block, ...(span ? { span } : {}) });
    }
  }
  return {
    ok: true,
    key: page.spec_key,
    ...(headerSpan ? { headerSpan } : {}),
    anchors: anchorList,
    anchorSet,
    references,
    warnings,
    ...(packErrors.length > 0 ? { packErrors } : {}),
    crossPage,
    ...(extensionBlocks.length > 0 ? { extensionBlocks } : {}),
  };
}

/**
 * Project-wide cross-page lint diagnostics (cross-page acceptance checks and
 * glossary forbidden terms), shared identically by JS `lintSpecs`, LSP, and
 * native `jiku-lint`.
 */
export function inspectCrossPageLintDiagnostics(
  pages: readonly CrossPageLintPageInput[],
): Record<string, LintPageDiagnostic[]> {
  const byKey = collectCrossPageLintWarningsFromSummaries(pages);
  const spansByKey = new Map<string, Record<string, JikuSpan> | undefined>();
  for (const page of pages) {
    spansByKey.set(page.spec_key, page.spans);
  }
  const out: Record<string, LintPageDiagnostic[]> = {};
  for (const [specKey, list] of byKey.entries()) {
    const spans = spansByKey.get(specKey);
    out[specKey] = list.map((warning) => {
      const span =
        (warning.targetId
          ? spans?.[`${warning.blockId}.${warning.targetId}`]
          : undefined) ?? spans?.[warning.blockId];
      return {
        code: lintRuleCode(warning.rule),
        severity: "warning",
        message: warning.message,
        ...(span ? { span } : {}),
      };
    });
  }
  return out;
}
