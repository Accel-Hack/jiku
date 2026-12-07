import {
  formatJikuDiagnostic,
  validateSpecJiku,
} from "@jiku-lang/jiku/spec-blocks";
import { collectSpecSoftWarnings } from "@jiku-lang/jiku/soft-warnings";
import {
  collectSpecImageAssets,
  recommendedMaxSpecImageAssets,
} from "@jiku-lang/jiku/asset";
import { blockAnchors } from "@jiku-lang/jiku/spec-link";
import { collectSpecReferences } from "@jiku-lang/jiku/references";
import { formatMissingFieldsWarning } from "@jiku-lang/jiku/missing-fields";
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
      references: ReturnType<typeof collectSpecReferences>;
      warnings: LintPageDiagnostic[];
    }
  | { ok: false; errors: LintPageDiagnostic[]; message: string };

/** `unused_group` → `JIKU_LINT_UNUSED_GROUP`. */
export function lintRuleCode(rule: string): string {
  return `JIKU_LINT_${rule.toUpperCase()}`;
}

/** Page-local checks with stable diagnostic codes. */
export function inspectLintPageDiagnostics(source: string): LintPageResult {
  const result = validateSpecJiku(source, { allowTbd: false });
  if (!result.valid || !result.document) {
    const shown = result.diagnostics.filter(
      (d) =>
        d.severity === "error" ||
        (d.severity === "info" && d.code === "JIKU_SCHEMA_HINT"),
    );
    return {
      ok: false,
      errors: result.diagnostics.filter((d) => d.severity === "error"),
      message: shown.map(formatJikuDiagnostic).join("\n"),
    };
  }
  const page = result.document;
  const { missingFields, lintWarnings } = collectSpecSoftWarnings(page);
  const warnings: LintPageDiagnostic[] = [];
  const missing = formatMissingFieldsWarning(missingFields, page.doc_status);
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
  return {
    ok: true,
    key: page.spec_key,
    anchors: page.blocks.flatMap(blockAnchors),
    references: collectSpecReferences(page),
    warnings,
  };
}

/** The page-local rules are shared by the Node CLI and the standalone binary. */
export function inspectLintPage(source: string) {
  const result = inspectLintPageDiagnostics(source);
  if (!result.ok) throw new Error(result.message);
  return {
    key: result.key,
    anchors: result.anchors,
    references: result.references,
    warnings: result.warnings.map((w) => w.message),
  };
}
