import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { renderVisualDiffHtml, type VisualTheme } from "@jiku-lang/jiku/visual";
import type { DiffSourceEntry, SpecProjectDiffResult } from "./tools/diff";

export type BuildSpecDiffHtmlOptions = {
  title?: string;
  subtitle?: string;
  locale?: "ja" | "en";
  theme?: VisualTheme;
};

export type BuildSpecDiffHtmlResult = {
  html: string;
  policy: string;
  scriptSha256: string;
};

const STRICT_CSP_POLICY =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";

/**
 * Builds a self-contained, strict-CSP, zero-React visual diff HTML report
 * (`jiku diff --format html`) powered by `@jiku-lang/jiku/visual`.
 */
export async function buildSpecDiffHtml(
  _diff: SpecProjectDiffResult,
  beforeSources: readonly DiffSourceEntry[],
  afterSources: readonly DiffSourceEntry[],
  options: BuildSpecDiffHtmlOptions = {},
): Promise<BuildSpecDiffHtmlResult> {
  const html = renderVisualDiffHtml(beforeSources, afterSources, {
    ...(options.title ? { title: options.title } : {}),
    ...(options.theme ? { theme: options.theme } : {}),
  });
  return {
    html,
    policy: STRICT_CSP_POLICY,
    scriptSha256: "",
  };
}

/** Writes the visual behavioral diff HTML report to disk. */
export async function writeSpecDiffHtml(
  outputPath: string,
  diff: SpecProjectDiffResult,
  beforeSources: readonly DiffSourceEntry[],
  afterSources: readonly DiffSourceEntry[],
  options: BuildSpecDiffHtmlOptions = {},
): Promise<BuildSpecDiffHtmlResult> {
  const result = await buildSpecDiffHtml(
    diff,
    beforeSources,
    afterSources,
    options,
  );
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, result.html, "utf8");
  return result;
}
