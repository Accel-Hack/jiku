import { readFileSync, statSync } from "node:fs";
import { relative, resolve } from "node:path";
import { collectCodeReferences } from "@jiku-lang/jiku/references";
import { validateJikuInput } from "@jiku-lang/jiku/spec-blocks";
import type { JikuSpan } from "../core/types";
import type { JikuToolDiagnostic } from "./diagnostics";

export type CheckCodeRefsOptions = {
  /** Base repository directory against which `code://` paths are resolved. */
  codeRoot: string;
  /** Severity for missing files or out-of-range lines (defaults to `"warning"`). */
  severity?: "warning" | "error";
};

function normalizeForOffsets(source: string): string {
  const withoutBom = source.startsWith("\ufeff") ? source.slice(1) : source;
  if (!withoutBom.includes("\r")) return withoutBom;
  return withoutBom.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
}

function findSpanInSource(source: string, needle: string): JikuSpan | undefined {
  const normalized = normalizeForOffsets(source);
  const idx = normalized.indexOf(needle);
  if (idx < 0) return undefined;
  let line = 1;
  let lastLineStart = 0;
  for (let i = 0; i < idx; i += 1) {
    if (normalized.charCodeAt(i) === 10) {
      line += 1;
      lastLineStart = i + 1;
    }
  }
  const start = { line, col: idx - lastLineStart + 1, offset: idx };
  const end = {
    line,
    col: idx - lastLineStart + 1 + needle.length,
    offset: idx + needle.length,
  };
  return { start, end };
}

function countLines(text: string): number {
  if (text.length === 0) return 0;
  const normalized = text.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
  const lines = normalized.split("\n");
  return normalized.endsWith("\n") ? lines.length - 1 : lines.length;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function fileContainsSymbol(content: string, symbol: string): boolean {
  const parts = symbol.split(".").filter((p) => p.length > 0);
  if (parts.length === 0) return false;
  return parts.every((part) => {
    const escaped = escapeRegExp(part);
    const re = new RegExp(`(?<![A-Za-z0-9_$])${escaped}(?![A-Za-z0-9_$])`);
    return re.test(content);
  });
}

/**
 * Layer 4 opt-in verification of `code://` references against the local
 * repository filesystem (existence, `#L<start>` / `#L<start>-L<end>` bounds,
 * and `#symbol:<name>` symbol lookup).
 * Layer 2 keeps `code://` syntax-only (references.md §4); filesystem checks live strictly here.
 */
export function checkCodeReferences(
  sources: readonly { file: string; source: string }[],
  options: CheckCodeRefsOptions,
): JikuToolDiagnostic[] {
  const rootAbs = resolve(options.codeRoot);
  const severity = options.severity ?? "warning";
  const diagnostics: JikuToolDiagnostic[] = [];
  const fileCache = new Map<string, { content: string; lines: number } | null>();

  for (const entry of sources) {
    const validated = validateJikuInput(entry.source, {
      allowTbd: false,
      filePath: entry.file,
    });
    if (!validated.valid || !validated.document) continue;

    const literalSpanByHref = new Map<string, JikuSpan>();
    for (const refItem of validated.references) {
      if (refItem.span && refItem.resolved.startsWith("code://")) {
        literalSpanByHref.set(refItem.resolved, refItem.span);
      }
    }

    for (const parsed of collectCodeReferences(validated.document)) {
      const targetAbs = resolve(rootAbs, parsed.path);
      const rel = relative(rootAbs, targetAbs);
      if (rel.startsWith("..") || rel.includes("/../")) continue;

      const span =
        literalSpanByHref.get(parsed.href) ??
        findSpanInSource(entry.source, parsed.href);

      let cached = fileCache.get(targetAbs);
      if (cached === undefined) {
        try {
          if (statSync(targetAbs).isFile()) {
            const content = readFileSync(targetAbs, "utf8");
            cached = { content, lines: countLines(content) };
          } else {
            cached = null;
          }
        } catch {
          cached = null;
        }
        fileCache.set(targetAbs, cached);
      }

      if (cached === null) {
        diagnostics.push({
          file: entry.file,
          code: "JIKU_CODE_REF_NOT_FOUND",
          severity,
          message: `code:// の参照先ファイルが見つかりません（${parsed.href}）。`,
          ...(span ? { span } : {}),
        });
        continue;
      }

      if (parsed.symbol !== undefined) {
        if (!fileContainsSymbol(cached.content, parsed.symbol)) {
          diagnostics.push({
            file: entry.file,
            code: "JIKU_CODE_REF_SYMBOL_NOT_FOUND",
            severity,
            message: `code:// のシンボル "${parsed.symbol}" が参照先ファイル内に見つかりません（${parsed.href}）。`,
            ...(span ? { span } : {}),
          });
        }
        continue;
      }

      const lines = cached.lines;
      const maxLine = parsed.endLine ?? parsed.startLine;
      if (
        (parsed.startLine !== undefined && parsed.startLine < 1) ||
        (maxLine !== undefined && maxLine > lines)
      ) {
        diagnostics.push({
          file: entry.file,
          code: "JIKU_CODE_REF_OUT_OF_RANGE",
          severity,
          message: `code:// の行番号がファイルの行数（${lines} 行）を超えています（${parsed.href}）。`,
          ...(span ? { span } : {}),
        });
      }
    }
  }

  return diagnostics;
}
