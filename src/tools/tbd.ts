import { validateJikuInput } from "@jiku-lang/jiku/spec-blocks";
import { blockAnchors } from "@jiku-lang/jiku/spec-link";
import { parseSpecReference } from "@jiku-lang/jiku/spec-uri";
import type { JikuSpan, JikuStatement, JikuValue } from "../core/types";
import { listJikuInputs, readUtf8File } from "./inputs";

export type TbdLiteralFinding = {
  kind: "tbd_literal";
  file: string;
  specKey: string;
  path: string;
  note?: string;
  line?: number;
  col?: number;
};

export type TbdLinkFinding = {
  kind: "tbd_link";
  file: string;
  specKey: string;
  href: string;
  targetKey?: string;
  targetAnchor?: string;
  note?: string;
  resolved?: boolean;
  line?: number;
  col?: number;
};

export type OpenQuestionFinding = {
  kind: "open_question";
  file: string;
  specKey: string;
  blockId: string;
  blockTitle: string;
  question: string;
  status: "open" | "in_progress";
  owner?: string;
  interim?: string;
};

export type ProjectTbdReport = {
  version: 1;
  files: number;
  totalCount: number;
  tbdLiterals: TbdLiteralFinding[];
  tbdLinks: TbdLinkFinding[];
  openQuestions: OpenQuestionFinding[];
  errors: string[];
};

const loneSurrogate =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

const specUriTokenPattern = /spec:\/\/[^\s)\]"'<>\\,]+/g;

function collectAstTbdLinks(
  value: JikuValue,
  file: string,
  specKey: string,
  out: TbdLinkFinding[],
  fallbackSpan?: JikuSpan,
): void {
  const span = value.span ?? fallbackSpan;
  switch (value.kind) {
    case "ref": {
      const raw = value.value;
      const uri = raw.startsWith("#")
        ? `spec://${specKey}${raw}`
        : raw.startsWith("spec://")
          ? raw
          : `spec://${raw}`;
      const parsed = parseSpecReference(uri);
      if (parsed?.tbd) {
        out.push({
          kind: "tbd_link",
          file,
          specKey,
          href: parsed.href,
          ...(parsed.key ? { targetKey: parsed.key } : {}),
          ...(parsed.anchor ? { targetAnchor: parsed.anchor } : {}),
          ...(parsed.tbdNote ? { note: parsed.tbdNote } : {}),
          ...(span ? { line: span.start.line, col: span.start.col } : {}),
        });
      }
      return;
    }
    case "string": {
      const direct = parseSpecReference(value.value);
      if (direct?.tbd) {
        out.push({
          kind: "tbd_link",
          file,
          specKey,
          href: direct.href,
          ...(direct.key ? { targetKey: direct.key } : {}),
          ...(direct.anchor ? { targetAnchor: direct.anchor } : {}),
          ...(direct.tbdNote ? { note: direct.tbdNote } : {}),
          ...(span ? { line: span.start.line, col: span.start.col } : {}),
        });
        return;
      }
      if (value.value.includes("spec://")) {
        for (const match of value.value.matchAll(specUriTokenPattern)) {
          const parsed = parseSpecReference(match[0]);
          if (!parsed?.tbd) continue;
          out.push({
            kind: "tbd_link",
            file,
            specKey,
            href: parsed.href,
            ...(parsed.key ? { targetKey: parsed.key } : {}),
            ...(parsed.anchor ? { targetAnchor: parsed.anchor } : {}),
            ...(parsed.tbdNote ? { note: parsed.tbdNote } : {}),
            ...(span ? { line: span.start.line, col: span.start.col } : {}),
          });
        }
      }
      return;
    }
    case "predicate":
      collectAstTbdLinks(value.value, file, specKey, out, span);
      return;
    case "list":
    case "tuple":
      for (const item of value.items) {
        collectAstTbdLinks(item, file, specKey, out, span);
      }
      return;
    case "object":
      for (const entry of value.entries) {
        collectAstTbdLinks(entry.value, file, specKey, out, entry.span ?? span);
      }
      return;
    default:
      return;
  }
}

function collectStatementTbdLinks(
  statements: readonly JikuStatement[],
  file: string,
  specKey: string,
  out: TbdLinkFinding[],
): void {
  for (const stmt of statements) {
    if (stmt.kind === "property") {
      collectAstTbdLinks(stmt.value, file, specKey, out, stmt.span);
    } else if (stmt.kind === "edge") {
      if (stmt.from.kind === "ref") {
        collectAstTbdLinks(
          { kind: "ref", value: stmt.from.value, span: stmt.span },
          file,
          specKey,
          out,
          stmt.span,
        );
      }
      if (stmt.to.kind === "ref") {
        collectAstTbdLinks(
          { kind: "ref", value: stmt.to.value, span: stmt.span },
          file,
          specKey,
          out,
          stmt.span,
        );
      }
      for (const entry of stmt.attrs?.entries ?? []) {
        collectAstTbdLinks(entry.value, file, specKey, out, entry.span ?? stmt.span);
      }
    } else if (stmt.kind === "pipe_row") {
      for (const cell of stmt.cells) {
        collectAstTbdLinks(cell, file, specKey, out, stmt.span);
      }
      for (const outcome of stmt.outcomes ?? []) {
        collectAstTbdLinks(outcome, file, specKey, out, stmt.span);
      }
      for (const entry of stmt.attrs?.entries ?? []) {
        collectAstTbdLinks(entry.value, file, specKey, out, entry.span ?? stmt.span);
      }
    }
  }
}

/**
 * Collects all unresolved `?` / `? "note"` literals, `?tbd` spec links, and
 * open/in_progress `open_questions` entries from an in-memory input set.
 */
export function collectProjectTbdsFromSources(
  sources: readonly { file: string; source: string }[],
): ProjectTbdReport {
  const tbdLiterals: TbdLiteralFinding[] = [];
  const tbdLinks: TbdLinkFinding[] = [];
  const openQuestions: OpenQuestionFinding[] = [];
  const errors: string[] = [];
  const anchorsBySpecKey = new Map<string, Set<string>>();

  const pendingLinks: TbdLinkFinding[] = [];

  for (const entry of sources) {
    const validated = validateJikuInput(entry.source, {
      allowTbd: true,
      filePath: entry.file,
    });
    const specKey =
      validated.ast.header?.specKey ?? validated.document?.spec_key ?? entry.file;

    if (validated.document) {
      anchorsBySpecKey.set(
        validated.document.spec_key,
        new Set(validated.document.blocks.flatMap(blockAnchors)),
      );
    } else if (validated.ast.header?.specKey) {
      const astAnchors = new Set<string>();
      for (const block of validated.ast.blocks) {
        if (block.id) astAnchors.add(block.id);
      }
      if (!anchorsBySpecKey.has(validated.ast.header.specKey)) {
        anchorsBySpecKey.set(validated.ast.header.specKey, astAnchors);
      }
    }

    const tbdPaths = new Set<string>();
    for (const item of validated.tbdItems) {
      tbdPaths.add(item.path);
      tbdLiterals.push({
        kind: "tbd_literal",
        file: entry.file,
        specKey,
        path: item.path,
        ...(item.note ? { note: item.note } : {}),
        ...(item.span
          ? { line: item.span.start.line, col: item.span.start.col }
          : {}),
      });
    }

    // Collect every `?tbd` spec link (both `&...` literals and string URIs, including on draft pages)
    // directly from the Layer 1 AST so duplicates and exact source locations are preserved.
    for (const prop of validated.ast.properties) {
      collectAstTbdLinks(prop.value, entry.file, specKey, pendingLinks, prop.span);
    }
    for (const block of validated.ast.blocks) {
      if (block.type.startsWith("x-")) continue;
      for (const attr of block.attrs?.entries ?? []) {
        collectAstTbdLinks(attr.value, entry.file, specKey, pendingLinks, attr.span ?? block.span);
      }
      collectStatementTbdLinks(block.statements, entry.file, specKey, pendingLinks);
      for (const sec of block.sections) {
        for (const attr of sec.attrs?.entries ?? []) {
          collectAstTbdLinks(attr.value, entry.file, specKey, pendingLinks, attr.span ?? sec.span);
        }
        collectStatementTbdLinks(sec.statements, entry.file, specKey, pendingLinks);
      }
    }

    if (validated.valid && validated.document) {
      continue;
    }

    // Even when a draft page fails full schema validation because of `?` placeholders,
    // collect open_questions directly from the Layer 1 AST and only report non-TBD errors.
    for (const block of validated.ast.blocks) {
      if (block.type !== "open_questions") continue;
      for (const sec of block.sections) {
        if (sec.kind !== "question") continue;
        let status: "open" | "in_progress" | "resolved" = "open";
        let owner: string | undefined;
        let interim: string | undefined;
        const readProp = (key: string, val: { kind: string; value?: unknown }) => {
          if (val.kind !== "string" && val.kind !== "symbol") return;
          const str = String(val.value ?? "");
          if (key === "status" && (str === "open" || str === "in_progress" || str === "resolved")) {
            status = str;
          } else if (key === "owner") {
            owner = str;
          } else if (key === "interim") {
            interim = str;
          }
        };
        for (const attr of sec.attrs?.entries ?? []) {
          if (attr.key.length === 1) readProp(attr.key[0]!, attr.value);
        }
        for (const stmt of sec.statements) {
          if (stmt.kind === "property" && stmt.key.length === 1) {
            readProp(stmt.key[0]!, stmt.value);
          }
        }
        if (status === "open" || status === "in_progress") {
          openQuestions.push({
            kind: "open_question",
            file: entry.file,
            specKey,
            blockId: block.id,
            blockTitle: block.title || block.id,
            question: sec.title || sec.key || "(未記入)",
            status,
            ...(owner ? { owner } : {}),
            ...(interim ? { interim } : {}),
          });
        }
      }
    }

    const hardErrors = validated.diagnostics.filter((d) => {
      if (d.severity !== "error" || d.code === "JIKU_UNRESOLVED_TBD") return false;
      if (
        d.code === "JIKU_SCHEMA_INVALID" &&
        d.path &&
        (tbdPaths.has(d.path) || [...tbdPaths].some((p) => p.startsWith(`${d.path}.`) || d.path!.startsWith(`${p}.`)))
      ) {
        return false;
      }
      return true;
    });
    if (hardErrors.length > 0) {
      errors.push(`${entry.file}: ${hardErrors.map((d) => d.message).join("; ")}`);
    }
  }

  for (const link of pendingLinks) {
    const anchors = link.targetKey ? anchorsBySpecKey.get(link.targetKey) : undefined;
    const resolved = Boolean(
      anchors && (!link.targetAnchor || anchors.has(link.targetAnchor)),
    );
    tbdLinks.push(resolved ? { ...link, resolved: true } : link);
  }

  return {
    version: 1,
    files: sources.length,
    totalCount: tbdLiterals.length + tbdLinks.length + openQuestions.length,
    tbdLiterals,
    tbdLinks,
    openQuestions,
    errors,
  };
}

/** Collects unresolved `?` literals, `?tbd` links, and open questions from `.jiku` files or directories. */
export async function collectProjectTbds(
  paths: string | readonly string[],
): Promise<ProjectTbdReport> {
  const files = await listJikuInputs(paths);
  const sources = await Promise.all(
    files.map(async (file) => ({ file, source: await readUtf8File(file) })),
  );
  return collectProjectTbdsFromSources(sources);
}

/** Formats a TBD / open-questions report as readable text. */
export function formatTbdReportText(report: ProjectTbdReport, locale: "en" | "ja" = "ja"): string {
  const ja = locale === "ja";
  if (report.totalCount === 0) {
    return ja
      ? `${report.files} ファイルを検査: 未確定事項（? / 未定リンク / 未決質問）は 0 件です。\n`
      : `${report.files} file(s) checked. No unresolved items.\n`;
  }
  const lines: string[] = [
    ja
      ? `${report.files} ファイルを検査: 未確定事項 ${report.totalCount} 件（TBD リテラル ${report.tbdLiterals.length} 件 / 未定リンク ${report.tbdLinks.length} 件 / 未決質問 ${report.openQuestions.length} 件）`
      : `${report.files} file(s) checked. ${report.totalCount} unresolved (${report.tbdLiterals.length} TBD, ${report.tbdLinks.length} TBD links, ${report.openQuestions.length} open questions)`,
  ];
  for (const item of report.tbdLiterals) {
    const loc = item.line ? `:${item.line}:${item.col ?? 1}` : "";
    const note = item.note ? ` — "${item.note}"` : "";
    lines.push(`  [?] ${item.file}${loc} (${item.specKey}) ${item.path}${note}`);
  }
  for (const link of report.tbdLinks) {
    const loc = link.line ? `:${link.line}:${link.col ?? 1}` : "";
    const note = link.note ? ` — "${link.note}"` : "";
    const status = link.resolved
      ? ja
        ? " [参照先あり: ?tbd を外せます]"
        : " [target exists: remove ?tbd]"
      : "";
    lines.push(
      `  [?tbd] ${link.file}${loc} (${link.specKey}) ${link.href}${note}${status}`,
    );
  }
  for (const q of report.openQuestions) {
    const owner = q.owner ? ` [${ja ? "担当" : "Owner"}: ${q.owner}]` : "";
    const interim = q.interim ? ` [${ja ? "暫定" : "Interim"}: ${q.interim}]` : "";
    lines.push(
      `  [${q.status}] ${q.file} (${q.specKey}#${q.blockId}) ${q.question}${owner}${interim}`,
    );
  }
  return `${lines.join("\n")}\n`;
}

/** Formats a TBD report as one-line well-formed Unicode JSON (tooling.md T-11). */
export function formatTbdReportJson(report: ProjectTbdReport): string {
  return JSON.stringify(report, (_k, value) =>
    typeof value === "string" ? value.replace(loneSurrogate, "\uFFFD") : value,
  );
}
