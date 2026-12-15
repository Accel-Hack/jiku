import { validateJikuInput } from "@jiku-lang/jiku/spec-blocks";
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
  openQuestions: OpenQuestionFinding[];
  errors: string[];
};

const loneSurrogate =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/**
 * Collects all unresolved `?` / `? "note"` literals and open/in_progress
 * `open_questions` entries from an in-memory input set.
 */
export function collectProjectTbdsFromSources(
  sources: readonly { file: string; source: string }[],
): ProjectTbdReport {
  const tbdLiterals: TbdLiteralFinding[] = [];
  const openQuestions: OpenQuestionFinding[] = [];
  const errors: string[] = [];

  for (const entry of sources) {
    const validated = validateJikuInput(entry.source, {
      allowTbd: true,
      filePath: entry.file,
    });
    const specKey =
      validated.ast.header?.specKey ?? validated.document?.spec_key ?? entry.file;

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

    if (validated.valid && validated.document) {
      for (const block of validated.document.blocks) {
        if (block.type !== "open_questions") continue;
        for (const item of block.items) {
          const status = item.status ?? "open";
          if (status === "open" || status === "in_progress") {
            openQuestions.push({
              kind: "open_question",
              file: entry.file,
              specKey,
              blockId: block.id,
              blockTitle: block.title,
              question: item.question,
              status,
              ...(item.owner ? { owner: item.owner } : {}),
              ...(item.interim ? { interim: item.interim } : {}),
            });
          }
        }
      }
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

  return {
    version: 1,
    files: sources.length,
    totalCount: tbdLiterals.length + openQuestions.length,
    tbdLiterals,
    openQuestions,
    errors,
  };
}

/** Collects unresolved `?` literals and open questions from `.jiku` files or directories. */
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
export function formatTbdReportText(report: ProjectTbdReport): string {
  if (report.totalCount === 0) {
    return `${report.files} ファイルを検査: 未確定事項（? / 未決質問）は 0 件です。\n`;
  }
  const lines: string[] = [
    `${report.files} ファイルを検査: 未確定事項 ${report.totalCount} 件（TBD リテラル ${report.tbdLiterals.length} 件 / 未決質問 ${report.openQuestions.length} 件）`,
  ];
  for (const item of report.tbdLiterals) {
    const loc = item.line ? `:${item.line}:${item.col ?? 1}` : "";
    const note = item.note ? ` — "${item.note}"` : "";
    lines.push(`  [?] ${item.file}${loc} (${item.specKey}) ${item.path}${note}`);
  }
  for (const q of report.openQuestions) {
    const owner = q.owner ? ` [担当: ${q.owner}]` : "";
    const interim = q.interim ? ` [暫定: ${q.interim}]` : "";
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
