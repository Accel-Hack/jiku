/**
 * Builds spec/<name>.md, the language-neutral entry page of each specification
 * document, from the headings of its Japanese edition (spec/<name>.jp.md).
 * The entry keeps an anchor for every heading so links to spec/<name>.md#...
 * keep working, and points each anchor to the Japanese section.
 *
 *   bun scripts/spec-index.ts          write the entry pages
 *   bun scripts/spec-index.ts --check  fail when an entry page is stale
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

const specDir = resolve(import.meta.dir, "../spec");

/** GitHub-compatible heading slug; repeated slugs get -1, -2, ... */
export function headingSlug(text: string, seen: Map<string, number>): string {
  const base = text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M} _-]/gu, "")
    .replace(/ /g, "-");
  const count = seen.get(base) ?? 0;
  seen.set(base, count + 1);
  return count ? `${base}-${count}` : base;
}

function headings(markdown: string): string[] {
  const found: string[] = [];
  let fence = false;
  for (const line of markdown.split("\n")) {
    if (/^\s*(`{3,}|~{3,})/.test(line)) fence = !fence;
    if (fence) continue;
    const heading = /^#{1,6}\s+(.*)$/.exec(line)?.[1];
    if (heading !== undefined) found.push(heading);
  }
  return found;
}

export function buildSpecIndex(name: string): string {
  const japanese = readFileSync(join(specDir, `${name}.jp.md`), "utf8");
  const entry = join(specDir, `${name}.md`);
  const english = join(specDir, `${name}.en.md`);
  // The entry title is kept once written; a new entry takes the English title.
  const title =
    (existsSync(entry) && /^# (.*)$/m.exec(readFileSync(entry, "utf8"))?.[1]) ||
    /^# (.*)$/m.exec(readFileSync(english, "utf8"))![1];
  const lines = [`# ${title}`, "", `[English](${name}.en.md) · [日本語](${name}.jp.md)`, ""];
  const seen = new Map<string, number>();
  for (const heading of headings(japanese)) {
    const slug = headingSlug(heading, seen);
    lines.push(`- <a name="${slug}"></a>[${heading.replace(/`/g, "").trim()}](${name}.jp.md#${slug})`);
  }
  return `${lines.join("\n")}\n`;
}

export function specDocumentNames(): string[] {
  return [...new Bun.Glob("*.jp.md").scanSync(specDir)]
    .map((file) => basename(file, ".jp.md"))
    .sort();
}

if (import.meta.main) {
  const check = process.argv.includes("--check");
  const stale: string[] = [];
  for (const name of specDocumentNames()) {
    const file = join(specDir, `${name}.md`);
    const next = buildSpecIndex(name);
    if (existsSync(file) && readFileSync(file, "utf8") === next) continue;
    if (check) stale.push(`spec/${name}.md`);
    else writeFileSync(file, next);
  }
  if (stale.length) {
    console.error(`索引が古くなっています: ${stale.join(", ")}（bun scripts/spec-index.ts で更新）`);
    process.exit(1);
  }
}
