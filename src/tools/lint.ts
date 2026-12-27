import { stripSpecReferenceTbd } from "@jiku-lang/jiku/spec-uri";
import type { JikuPackRegistry } from "../specs/jiku/pack-registry";
import type { JikuToolDiagnostic } from "./diagnostics";
import type { ExtensionBlockValidator } from "./extension-validators";
import { listJikuInputs, readUtf8File } from "./inputs";
import {
  inspectCrossPageLintDiagnostics,
  inspectLintPageDiagnostics,
  type InspectLintPageOptions,
  type LintPageResult,
} from "./lint-page";

function formatResolvedSpecHref(ref: { key: string; anchor?: string }): string {
  return stripSpecReferenceTbd(ref) ?? `spec://${ref.key}`;
}

type LintedPage = Extract<LintPageResult, { ok: true }> & {
  file: string;
  anchorSet: ReadonlySet<string>;
};

export type LintSpecsResult = {
  files: number;
  /** Errors as text lines, `<file>: <message>`. */
  errors: string[];
  /** Warnings as text lines, `<file>: <message>`. */
  warnings: string[];
  /** Every finding with its stable code, in reporting order. */
  diagnostics: JikuToolDiagnostic[];
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export type LintOptions = {
  /**
   * partial: the input is only part of a project (one pulled page, say), so a
   * reference to a page that is not in the input is not reported.
   */
  partial?: boolean;
  /**
   * When set, only diagnostics belonging to files in this set are collected and
   * cross-file references are checked only for those files, while every source
   * still contributes its `spec_key`, duplicate-key ordering, and anchors.
   */
  targetFiles?: ReadonlySet<string>;
  /**
   * Optional Layer 4 validators keyed by `x-` extension block type (e.g.
   * `"x-acme.slo"`). Violations emit `JIKU_EXTENSION_INVALID` while Layer 2's
   * `JIKU_EXTENSION_BLOCK` warning contract remains untouched.
   */
  extensionValidators?: Readonly<Record<string, ExtensionBlockValidator>>;
  /** Optional `JikuPackRegistry` providing first-class custom block packs. */
  registry?: JikuPackRegistry;
  /** Diagnostic language (`"ja"` default for backward compatibility, `"en"` for English). */
  locale?: "en" | "ja";
};

/** One member of the input set: its text, or why it could not be read. */
export type LintSource = { file: string; source: string } | { file: string; readError: unknown };

/** Checks one page on its own; the language server passes a memoized one. */
export type LintPageInspector = (
  source: string,
  file?: string,
  options?: InspectLintPageOptions,
) => LintPageResult;

export async function lintSpecs(
  paths: string | readonly string[],
  options: LintOptions = {},
): Promise<LintSpecsResult> {
  const sources: LintSource[] = [];
  for (const file of await listJikuInputs(paths)) {
    try {
      sources.push({ file, source: await readUtf8File(file) });
    } catch (readError) {
      sources.push({ file, readError });
    }
  }
  return lintSources(sources, options);
}

/**
 * Lints an input set already in memory (tooling.md 6), in input order. The
 * language server uses this with unsaved editor contents.
 */
export function lintSources(
  sources: readonly LintSource[],
  options: LintOptions = {},
  inspect: LintPageInspector = inspectLintPageDiagnostics,
): LintSpecsResult {
  const documents = new Map<string, LintedPage>();
  const errors: string[] = [];
  const warnings: string[] = [];
  const errorDiagnostics: JikuToolDiagnostic[] = [];
  const warningDiagnostics: JikuToolDiagnostic[] = [];
  const targetFiles = options.targetFiles;
  const isEn = options.locale === "en";
  const inspectOptions: InspectLintPageOptions | undefined =
    options.registry || options.locale
      ? {
          ...(options.registry ? { registry: options.registry } : {}),
          ...(options.locale ? { locale: options.locale } : {}),
        }
      : undefined;
  for (const entry of sources) {
    const { file } = entry;
    const isTarget = !targetFiles || targetFiles.has(file);
    if ("readError" in entry) {
      if (isTarget) {
        const message = errorMessage(entry.readError);
        errors.push(`${file}: ${message}`);
        errorDiagnostics.push({ file, code: "JIKU_INPUT_READ", severity: "error", message });
      }
      continue;
    }
    const { source } = entry;
    const page = inspectOptions
      ? inspect(source, file, inspectOptions)
      : inspect(source, file);
    if (!page.ok) {
      if (isTarget) {
        errors.push(`${file}: ${page.message}`);
        for (const d of page.errors) errorDiagnostics.push({ file, ...d, severity: "error" });
        for (const d of page.warnings ?? []) {
          warnings.push(`${file}: ${d.message}`);
          warningDiagnostics.push({ file, ...d, severity: "warning" });
        }
      }
      continue;
    }
    const existing = documents.get(page.key);
    if (existing) {
      if (isTarget) {
        const message = isEn
          ? `Duplicate spec_key "${page.key}" (already defined in ${existing.file}).`
          : `仕様キー ${page.key} が ${existing.file} と重複しています。`;
        errors.push(`${file}: ${message}`);
        errorDiagnostics.push({
          file,
          code: "JIKU_DUPLICATE_SPEC_KEY",
          severity: "error",
          message,
          ...(page.headerSpan ? { span: page.headerSpan } : {}),
        });
      }
      continue;
    }
    const anchorSet = page.anchorSet ?? new Set(page.anchors);
    documents.set(page.key, { file, ...page, anchorSet });
  }
  const pageList = [...documents.values()];
  const crossPageWarnings =
    pageList.length > 1 &&
    pageList.some(
      (p) => p.crossPage && p.crossPage.acceptanceBlocks.length > 0,
    )
      ? inspectCrossPageLintDiagnostics(pageList.map((p) => p.crossPage))
      : {};
  for (const page of pageList) {
    const { file } = page;
    if (targetFiles && !targetFiles.has(file)) continue;
    for (const warning of page.warnings) {
      warnings.push(`${file}: ${warning.message}`);
      warningDiagnostics.push({ file, ...warning, severity: "warning" });
    }
    for (const packErr of page.packErrors ?? []) {
      errors.push(`${file}: ${packErr.message}`);
      errorDiagnostics.push({ file, ...packErr, severity: "error" });
    }
    for (const warning of crossPageWarnings[page.key] ?? []) {
      warnings.push(`${file}: ${warning.message}`);
      warningDiagnostics.push({ file, ...warning, severity: "warning" });
    }
    for (const ref of page.references) {
      if (ref.tbd) {
        const target = ref.key ? documents.get(ref.key) : undefined;
        const resolved = Boolean(
          target && (!ref.anchor || target.anchorSet.has(ref.anchor)),
        );
        const tbdSpan = ref.span ? { span: ref.span } : {};
        if (resolved) {
          const canonical = formatResolvedSpecHref(ref);
          const message = isEn
            ? `TBD reference target already exists (${ref.href}). Remove ?tbd and update to ${canonical}.`
            : `未定リンクの参照先が既に存在します（${ref.href}）。?tbd を外して ${canonical} へ更新してください。`;
          warnings.push(`${file}: ${message}`);
          warningDiagnostics.push({
            file,
            code: "JIKU_REF_TBD_RESOLVED",
            severity: "warning",
            message,
            ...tbdSpan,
          });
        } else {
          const noteSuffix = ref.tbdNote
            ? isEn
              ? ` (${ref.tbdNote})`
              : `（メモ: ${ref.tbdNote}）`
            : "";
          const message = isEn
            ? `Unresolved TBD reference (${ref.href})${noteSuffix}.`
            : `未定リンクが未確定のままです（${ref.href}）${noteSuffix}。`;
          warnings.push(`${file}: ${message}`);
          warningDiagnostics.push({
            file,
            code: "JIKU_REF_TBD",
            severity: "warning",
            message,
            ...tbdSpan,
          });
        }
        continue;
      }
      const target = documents.get(ref.key);
      if (!target && options.partial) continue;
      if (!target || (ref.anchor && !target.anchorSet.has(ref.anchor))) {
        const message = isEn
          ? `Referenced target not found (${ref.href}).`
          : `入力内に参照先が見つかりません（${ref.href}）。`;
        const severity = ref.key === page.key ? "error" : "warning";
        (severity === "error" ? errors : warnings).push(`${file}: ${message}`);
        (severity === "error" ? errorDiagnostics : warningDiagnostics).push({
          file,
          code: "JIKU_REF_NOT_FOUND",
          severity,
          message,
          ...(ref.span ? { span: ref.span } : {}),
        });
      }
    }
    if (options.extensionValidators && page.extensionBlocks) {
      for (const ext of page.extensionBlocks) {
        const validator = options.extensionValidators[ext.block.type];
        if (!validator) continue;
        for (const issue of validator(ext.block)) {
          const severity = issue.severity ?? "error";
          (severity === "error" ? errors : warnings).push(
            `${file}: ${issue.message}`,
          );
          (severity === "error" ? errorDiagnostics : warningDiagnostics).push({
            file,
            code: "JIKU_EXTENSION_INVALID",
            severity,
            message: issue.message,
            ...(ext.span ? { span: ext.span } : {}),
            ...(issue.path ? { path: issue.path } : {}),
          });
        }
      }
    }
  }
  return {
    files: sources.length,
    errors,
    warnings,
    diagnostics: [...warningDiagnostics, ...errorDiagnostics],
  };
}
