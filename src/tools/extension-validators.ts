import type { ExtensionBlock } from "@jiku-lang/jiku/document";
import { validateJsonSchemaExample } from "../specs/json-schema-check";

export type ExtensionValidationIssue = {
  message: string;
  path?: string;
  severity?: "error" | "warning";
};

export type ExtensionBlockValidator = (
  block: ExtensionBlock,
) => readonly ExtensionValidationIssue[];

export type JsonSchemaExtensionValidatorOptions = {
  /** Severity for schema violations (defaults to `"error"`). */
  severity?: "error" | "warning";
  /**
   * Optional list of allowed section kinds inside the extension block.
   * When set, any section whose `kind` is not in the list is reported.
   */
  allowedSectionKinds?: readonly string[];
};

/**
 * Creates a deterministic Layer 4 validator for `x-` extension blocks backed by
 * Jiku's zero-dependency JSON Schema subset checker.
 * Validates `block.properties ?? {}` (and optionally section kinds) without
 * changing Layer 2's contract (which continues emitting `JIKU_EXTENSION_BLOCK`).
 */
export function createJsonSchemaExtensionValidator(
  schema: Record<string, unknown>,
  options: JsonSchemaExtensionValidatorOptions = {},
): ExtensionBlockValidator {
  const severity = options.severity ?? "error";
  const allowedKinds = options.allowedSectionKinds
    ? new Set(options.allowedSectionKinds)
    : undefined;

  return (block: ExtensionBlock): ExtensionValidationIssue[] => {
    const issues: ExtensionValidationIssue[] = [];
    const errors = validateJsonSchemaExample(
      schema,
      block.properties ?? {},
      `#${block.id}`,
    );
    for (const err of errors) {
      const colonIdx = err.indexOf(": ");
      if (colonIdx > 0) {
        issues.push({
          path: err.slice(0, colonIdx),
          message: `${block.type} (${block.id}): ${err.slice(colonIdx + 2)}`,
          severity,
        });
      } else {
        issues.push({
          path: `#${block.id}`,
          message: `${block.type} (${block.id}): ${err}`,
          severity,
        });
      }
    }
    if (allowedKinds && block.sections) {
      for (const [idx, sec] of block.sections.entries()) {
        if (!allowedKinds.has(sec.kind)) {
          issues.push({
            path: `#${block.id}.sections.${idx}`,
            message: `${block.type} (${block.id}): 未許可のセクション種別 "${sec.kind}" です。`,
            severity,
          });
        }
      }
    }
    return issues;
  };
}
