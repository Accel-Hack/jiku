import { lstat } from "node:fs/promises";
import {
  formatJikuInput,
  JikuSpecError,
} from "@jiku-lang/jiku/spec-blocks";
import { writeAtomicRegularFile } from "./atomic-write";
import type { JikuToolDiagnostic } from "./diagnostics";
import { listJikuInputs, readUtf8File } from "./inputs";

export type FormatSpecsResult = {
  files: number;
  changed: string[];
  unformatted: string[];
  unchanged: number;
  /** Failures as text lines, `<file>: <message>`. */
  errors: string[];
  /** Failures and `--check` findings with stable codes (tooling.md 5). */
  diagnostics: JikuToolDiagnostic[];
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function formatSpecs(
  paths: string | readonly string[],
  options: { check?: boolean } = {},
): Promise<FormatSpecsResult> {
  const files = await listJikuInputs(paths, { preserveFileSymlinks: true });
  const changed: string[] = [];
  const unformatted: string[] = [];
  const errors: string[] = [];
  const diagnostics: JikuToolDiagnostic[] = [];
  let unchanged = 0;

  const fail = (file: string, code: string, error: unknown) => {
    errors.push(`${file}: ${errorMessage(error)}`);
    if (error instanceof JikuSpecError) {
      for (const d of error.diagnostics)
        diagnostics.push({ file, ...d, severity: "error" });
    } else {
      diagnostics.push({
        file,
        code,
        severity: "error",
        message: errorMessage(error),
      });
    }
  };

  for (const file of files) {
    let source: string;
    try {
      const entryStat = await lstat(file);
      if (!entryStat.isFile()) {
        fail(file, "JIKU_FMT_NOT_REGULAR_FILE", "通常ファイル以外は整形できません。");
        continue;
      }
      source = await readUtf8File(file);
    } catch (error) {
      fail(file, "JIKU_INPUT_READ", error);
      continue;
    }
    let formatted: string;
    try {
      formatted = formatJikuInput(source, { filePath: file });
    } catch (error) {
      fail(file, "JIKU_SCHEMA_INVALID", error);
      continue;
    }
    if (formatted === source) {
      unchanged += 1;
      continue;
    }
    if (options.check) {
      unformatted.push(file);
      diagnostics.push({
        file,
        code: "JIKU_FMT_UNFORMATTED",
        severity: "error",
        message: "正規形ではありません。",
      });
      continue;
    }
    try {
      await writeAtomicRegularFile(file, formatted);
      changed.push(file);
    } catch (error) {
      fail(file, "JIKU_FMT_WRITE", error);
    }
  }

  return {
    files: files.length,
    changed,
    unformatted,
    unchanged,
    errors,
    diagnostics,
  };
}
