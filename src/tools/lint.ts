import { listJikuInputs, readUtf8File } from "./inputs";
import { inspectLintPage } from "./lint-page";

export async function lintSpecs(
  paths: string | readonly string[],
  /**
   * partial: the input is only part of a project (one pulled page, say), so a
   * reference to a page that is not in the input is not reported.
   */
  options: { partial?: boolean } = {},
) {
  const files = await listJikuInputs(paths);
  const documents = new Map<
    string,
    ReturnType<typeof inspectLintPage> & { file: string }
  >();
  const errors: string[] = [];
  const warnings: string[] = [];
  for (const file of files) {
    try {
      const page = inspectLintPage(await readUtf8File(file));
      const existing = documents.get(page.key);
      if (existing)
        throw new Error(
          `仕様キー ${page.key} が ${existing.file} と重複しています。`,
        );
      documents.set(page.key, { file, ...page });
    } catch (error) {
      errors.push(`${file}: ${error instanceof Error ? error.message : error}`);
    }
  }
  for (const page of documents.values()) {
    const { file } = page;
    for (const warning of page.warnings) warnings.push(`${file}: ${warning}`);
    for (const ref of page.references) {
      const target = documents.get(ref.key);
      if (!target && options.partial) continue;
      if (!target || (ref.anchor && !target.anchors.includes(ref.anchor))) {
        const diagnostics = ref.key === page.key ? errors : warnings;
        diagnostics.push(
          `${file}: 入力内に参照先が見つかりません（${ref.href}）。`,
        );
      }
    }
  }
  return { files: files.length, errors, warnings };
}
