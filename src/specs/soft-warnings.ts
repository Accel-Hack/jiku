import type { SpecDocument } from "./document";
import { collectSpecLintWarnings, type SpecLintWarning } from "./lint";
import {
  collectSpecMissingFields,
  formatMissingFieldsWarning,
  type MissingSpecField,
} from "./missing-fields";
import type { DocStatus } from "./spec-metadata";

/** Upper bound of `missing_fields` entries returned for one page. */
export const maxReportedMissingFields = 50;

export type SpecSoftWarnings = {
  /** Human-readable messages: the missing-field summary first, then lint. */
  warnings: string[];
  missingFields: MissingSpecField[];
  lintWarnings: SpecLintWarning[];
};

/**
 * Non-blocking diagnostics of one validated page. The CLI `lint`,
 * `validateSpecJiku` and `lintSpecs` report this result so
 * that a page produces the same warnings wherever it is checked.
 */
export function collectSpecSoftWarnings(
  doc: Pick<SpecDocument, "blocks" | "doc_status"> & { spec_key?: string },
  docStatus: DocStatus | null | undefined = doc.doc_status,
  missingFields = collectSpecMissingFields(doc),
): SpecSoftWarnings {
  const lintWarnings = collectSpecLintWarnings(doc);
  const missing = formatMissingFieldsWarning(missingFields, docStatus);
  return {
    warnings: [
      ...(missing ? [missing] : []),
      ...lintWarnings.map((warning) => warning.message),
    ],
    missingFields,
    lintWarnings,
  };
}
