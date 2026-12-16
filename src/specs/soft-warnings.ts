import type { SpecDocument } from "./document";
import {
  collectSpecLintWarnings,
  type SpecLintOptions,
  type SpecLintWarning,
} from "./lint";

export type SpecSoftWarnings = {
  warnings: string[];
  lintWarnings: SpecLintWarning[];
};

/**
 * Non-blocking diagnostics of one validated page.
 */
export function collectSpecSoftWarnings(
  doc: Pick<SpecDocument, "blocks" | "doc_status"> & { spec_key?: string },
  options?: SpecLintOptions,
): SpecSoftWarnings {
  const lintWarnings = collectSpecLintWarnings(doc, options);
  return {
    warnings: lintWarnings.map((warning) => warning.message),
    lintWarnings,
  };
}
