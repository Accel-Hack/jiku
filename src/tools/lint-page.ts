import {
  JikuSpecError,
  parseSpecJiku,
} from "@jiku-lang/jiku/spec-blocks";
import type { BlockOf, SpecDocument } from "@jiku-lang/jiku/document";
import {
  collectCrossPageLintWarningsFromSummaries,
  extractGlossaryAvoidEntries,
  extractProseBlocks,
  type ProjectLintPageInput,
} from "@jiku-lang/jiku/lint";
import { collectSpecSoftWarnings } from "@jiku-lang/jiku/soft-warnings";
import {
  collectSpecImageAssets,
  recommendedMaxSpecImageAssets,
} from "@jiku-lang/jiku/asset";
import { blockAnchors } from "@jiku-lang/jiku/spec-link";
import { collectSpecReferences } from "@jiku-lang/jiku/references";
import type { JikuDiagnostic } from "../core/types";

/** One page-level finding, before the file name is attached. */
export type LintPageDiagnostic = Pick<
  JikuDiagnostic,
  "code" | "severity" | "message" | "span" | "path"
>;

export type LintPageResult =
  | {
      ok: true;
      key: string;
      anchors: string[];
      anchorSet?: ReadonlySet<string>;
      references: ReturnType<typeof collectSpecReferences>;
      warnings: LintPageDiagnostic[];
      crossPage: ProjectLintPageInput;
    }
  | { ok: false; errors: LintPageDiagnostic[]; message: string };

/** `unused_group` → `JIKU_LINT_UNUSED_GROUP`. */
function lintRuleCode(rule: string): string {
  return `JIKU_LINT_${rule.toUpperCase()}`;
}

/**
 * Page-local checks with stable diagnostic codes. `lintSpecs` and the
 * standalone binary (`native/`) both call this, so their results agree.
 */
export function inspectLintPageDiagnostics(source: string): LintPageResult {
  let page: SpecDocument;
  try {
    page = parseSpecJiku(source);
  } catch (error) {
    if (!(error instanceof JikuSpecError)) throw error;
    return { ok: false, errors: error.diagnostics, message: error.message };
  }
  const {
    warnings: softMessages,
    missingFields,
    lintWarnings,
  } = collectSpecSoftWarnings(page);
  const warnings: LintPageDiagnostic[] = [];
  const missing =
    missingFields.length > 0 && softMessages.length > lintWarnings.length
      ? softMessages[0]
      : undefined;
  if (missing)
    warnings.push({
      code: "JIKU_MISSING_FIELDS",
      severity: "warning",
      message: missing,
    });
  for (const warning of lintWarnings)
    warnings.push({
      code: lintRuleCode(warning.rule),
      severity: "warning",
      message: warning.message,
    });
  const images = collectSpecImageAssets(page).length;
  if (images > recommendedMaxSpecImageAssets)
    warnings.push({
      code: "JIKU_TOO_MANY_IMAGES",
      severity: "warning",
      message: `画像が ${images} 点あります（推奨上限 ${recommendedMaxSpecImageAssets} 点）。`,
    });
  const anchors = page.blocks.flatMap(blockAnchors);
  const crossPage: ProjectLintPageInput = {
    spec_key: page.spec_key,
    decisionTables: page.blocks.filter(
      (b): b is BlockOf<"decision_table"> => b.type === "decision_table",
    ),
    acceptanceBlocks: page.blocks.filter(
      (b): b is BlockOf<"acceptance_criteria"> =>
        b.type === "acceptance_criteria",
    ),
    glossaryAvoids: extractGlossaryAvoidEntries(page.blocks),
    proseBlocks: extractProseBlocks(page.blocks),
  };
  return {
    ok: true,
    key: page.spec_key,
    anchors,
    anchorSet: new Set(anchors),
    references: collectSpecReferences(page),
    warnings,
    crossPage,
  };
}

/**
 * Project-wide cross-page lint diagnostics (cross-page acceptance checks and
 * glossary forbidden terms), shared identically by JS `lintSpecs`, LSP, and
 * native `jiku-lint`.
 */
export function inspectCrossPageLintDiagnostics(
  pages: readonly ProjectLintPageInput[],
): Record<string, LintPageDiagnostic[]> {
  const byKey = collectCrossPageLintWarningsFromSummaries(pages);
  const out: Record<string, LintPageDiagnostic[]> = {};
  for (const [specKey, list] of byKey.entries()) {
    out[specKey] = list.map((warning) => ({
      code: lintRuleCode(warning.rule),
      severity: "warning",
      message: warning.message,
    }));
  }
  return out;
}
