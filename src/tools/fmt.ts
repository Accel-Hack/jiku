import { lstat } from "node:fs/promises";
import { formatSpecJiku, parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { writeAtomicRegularFile } from "./atomic-write";
import { listJikuInputs, readUtf8File } from "./inputs";

export type FormatSpecsResult = {
  files: number;
  changed: string[];
  unformatted: string[];
  unchanged: number;
  errors: string[];
};

export async function formatSpecs(
  paths: string | readonly string[],
  options: { check?: boolean } = {},
): Promise<FormatSpecsResult> {
  const files = await listJikuInputs(paths, { preserveFileSymlinks: true });
  const changed: string[] = [];
  const unformatted: string[] = [];
  const errors: string[] = [];
  let unchanged = 0;

  for (const file of files) {
    try {
      const entryStat = await lstat(file);
      if (!entryStat.isFile()) {
        throw new Error("通常ファイル以外は整形できません。");
      }
      const source = await readUtf8File(file);
      const formatted = formatSpecJiku(parseSpecJiku(source));
      if (formatted === source) {
        unchanged += 1;
        continue;
      }
      if (options.check) {
        unformatted.push(file);
      } else {
        await writeAtomicRegularFile(file, formatted);
        changed.push(file);
      }
    } catch (error) {
      errors.push(`${file}: ${error instanceof Error ? error.message : error}`);
    }
  }

  return {
    files: files.length,
    changed,
    unformatted,
    unchanged,
    errors,
  };
}
