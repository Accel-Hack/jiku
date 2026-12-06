import { randomUUID } from "node:crypto";
import { lstat, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { formatSpecJiku, parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { listJikuInputs, readUtf8File } from "./inputs";

export type FormatSpecsResult = {
  files: number;
  changed: string[];
  unformatted: string[];
  unchanged: number;
  errors: string[];
};

async function writeAtomicRegularFile(file: string, content: string) {
  const entryStat = await lstat(file);
  if (!entryStat.isFile()) {
    throw new Error("通常ファイル以外は整形できません。");
  }
  const temp = join(dirname(file), `.adetx-fmt-${randomUUID()}.tmp`);
  try {
    await writeFile(temp, content, {
      encoding: "utf8",
      flag: "wx",
      mode: entryStat.mode & 0o777,
    });
    await rename(temp, file);
  } finally {
    await rm(temp, { force: true });
  }
}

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
