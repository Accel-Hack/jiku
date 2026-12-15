import type { SpecDocument } from "./document";
import { collectSpecLintWarnings, type SpecLintWarning } from "./lint";

export type SpecSoftWarnings = {
  warnings: string[];
  lintWarnings: SpecLintWarning[];
};

/**
 * Non-blocking diagnostics of one validated page.
 */
export function collectSpecSoftWarnings(
  doc: Pick<SpecDocument, "blocks" | "doc_status"> & { spec_key?: string },
): SpecSoftWarnings {
  const lintWarnings = collectSpecLintWarnings(doc);
  return {
    warnings: lintWarnings.map((warning) => warning.message),
    lintWarnings,
  };
}
