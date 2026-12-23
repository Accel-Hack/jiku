import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const specDir = resolve(import.meta.dir, "../spec");

function proseLines(file: string): Array<{ line: number; text: string }> {
  const lines = readFileSync(resolve(specDir, file), "utf8").split("\n");
  const result: Array<{ line: number; text: string }> = [];
  let fence: string | null = null;
  lines.forEach((text, index) => {
    const marker = /^\s*(`{3,}|~{3,})/.exec(text)?.[1];
    if (marker) {
      if (fence === null) fence = marker;
      else if (marker.startsWith(fence)) fence = null;
      return;
    }
    if (fence === null) result.push({ line: index + 1, text });
  });
  return result;
}

const specFiles = [...new Bun.Glob("*.md").scanSync(specDir)].sort();
const libraryTerms = /Valibot|v\.variant|strictObject|TextDecoder|Array\.prototype|Object\.defineProperty|Object\.hasOwn/;
const sourcePath = /(?<![:/\w])(?:\.\.\/)?src\/[\w./-]+\.(?:ts|tsx|js)\b/;

test("normative prose does not depend on library-specific terms", () => {
  const hits = specFiles.flatMap((file) =>
    proseLines(file)
      .filter(({ text }) => libraryTerms.test(text))
      .map(({ line, text }) => `${file}:${line}: ${text.slice(0, 120)}`),
  );
  expect(hits).toEqual([]);
});

test("source paths appear only in reference-implementation notes", () => {
  const hits = specFiles.flatMap((file) =>
    proseLines(file)
      .filter(({ text }) => sourcePath.test(text) && !/参照実装|[Rr]eference implementation/.test(text))
      .map(({ line, text }) => `${file}:${line}: ${text.slice(0, 120)}`),
  );
  expect(hits).toEqual([]);
});

test("each spec entry page lists the headings of its Japanese edition", async () => {
  const { buildSpecIndex, specDocumentNames } = await import("../scripts/spec-index");
  for (const name of specDocumentNames()) {
    expect([name, readFileSync(resolve(specDir, `${name}.md`), "utf8")]).toEqual([
      name,
      buildSpecIndex(name),
    ]);
    expect(existsSync(resolve(specDir, `${name}.en.md`))).toBe(true);
  }
});

// GitHub-compatible heading slugs, so links between spec documents stay valid.
function anchorsOf(path: string): Set<string> {
  const anchors = new Set<string>();
  const seen = new Map<string, number>();
  let fence = false;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (/^\s*(`{3,}|~{3,})/.test(line)) fence = !fence;
    if (fence) continue;
    for (const m of line.matchAll(/<a name="([^"]+)"/g)) anchors.add(m[1]!);
    const heading = /^#{1,6}\s+(.*)$/.exec(line)?.[1];
    if (heading === undefined) continue;
    const base = heading
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M} _-]/gu, "")
      .replace(/ /g, "-");
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    anchors.add(count === 0 ? base : `${base}-${count}`);
  }
  return anchors;
}

test("relative links between spec documents point to existing files and headings", () => {
  const root = resolve(import.meta.dir, "..");
  const documents = [
    "AGENTS.md",
    "README.md",
    "README.en.md",
    "README.jp.md",
    "ARCHITECTURE.md",
    "ARCHITECTURE.en.md",
    "ARCHITECTURE.jp.md",
    "docs/ci-integration.md",
    "docs/ci-integration.en.md",
    "docs/ci-integration.jp.md",
    "docs/embedding-editor.md",
    "docs/embedding-editor.en.md",
    "docs/embedding-editor.jp.md",
    "docs/layer-review-guide.md",
    "docs/layer-review-guide.en.md",
    "docs/layer-review-guide.jp.md",
    ...specFiles.map((file) => `spec/${file}`),
  ];
  const hits: string[] = [];
  for (const doc of documents) {
    const dir = resolve(root, doc, "..");
    proseLines(doc.startsWith("spec/") ? doc.slice(5) : `../${doc}`).forEach(({ line, text }) => {
      for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
        const target = m[1]!;
        if (/^[a-z]+:/i.test(target)) continue;
        const [file, fragment] = target.split("#") as [string, string | undefined];
        const path = file ? resolve(dir, file) : resolve(root, doc);
        if (!existsSync(path)) {
          hits.push(`${doc}:${line}: missing ${target}`);
          continue;
        }
        if (fragment && path.endsWith(".md") && !anchorsOf(path).has(decodeURIComponent(fragment))) {
          hits.push(`${doc}:${line}: missing anchor ${target}`);
        }
      }
    });
  }
  expect(hits).toEqual([]);
});

test("every Mermaid diagram in repository docs renders cleanly with Jiku's built-in SVG renderer", async () => {
  const { renderMermaidSourceToSvgTemplate } = await import("../site/src/mermaid-svg");
  const root = resolve(import.meta.dir, "..");
  const documents = [
    "AGENTS.md",
    "README.en.md",
    "README.jp.md",
    "ARCHITECTURE.en.md",
    "ARCHITECTURE.jp.md",
    "docs/ci-integration.en.md",
    "docs/ci-integration.jp.md",
    "docs/embedding-editor.en.md",
    "docs/embedding-editor.jp.md",
    "docs/layer-review-guide.en.md",
    "docs/layer-review-guide.jp.md",
    ...specFiles.map((file) => `spec/${file}`),
  ];
  let diagramCount = 0;
  const failed: string[] = [];
  for (const doc of documents) {
    const text = readFileSync(resolve(root, doc), "utf8");
    let index = 0;
    for (const match of text.matchAll(/```mermaid\r?\n([\s\S]*?)```/g)) {
      index += 1;
      diagramCount += 1;
      const svg = renderMermaidSourceToSvgTemplate(match[1] ?? "", "editorial");
      if (!svg || !svg.includes("<svg")) {
        failed.push(`${doc} (diagram #${index})`);
      }
    }
  }
  expect(diagramCount).toBeGreaterThanOrEqual(14);
  expect(failed).toEqual([]);
});

test("docs do not stack picture tables directly above Markdown tables or glue two bare tables together", () => {
  const root = resolve(import.meta.dir, "..");
  const documents = [
    "AGENTS.md",
    "README.md",
    "README.en.md",
    "README.jp.md",
    "ARCHITECTURE.md",
    "ARCHITECTURE.en.md",
    "ARCHITECTURE.jp.md",
    "docs/ci-integration.md",
    "docs/ci-integration.en.md",
    "docs/ci-integration.jp.md",
    "docs/embedding-editor.md",
    "docs/embedding-editor.en.md",
    "docs/embedding-editor.jp.md",
    "docs/layer-review-guide.md",
    "docs/layer-review-guide.en.md",
    "docs/layer-review-guide.jp.md",
    ...specFiles.map((file) => `spec/${file}`),
  ];
  const issues: string[] = [];
  for (const doc of documents) {
    const text = readFileSync(resolve(root, doc), "utf8");
    if (/<picture>[\s\S]*?<\/picture>\s*\n+\|/m.test(text)) {
      issues.push(`${doc}: <picture> immediately followed by a Markdown table`);
    }
    if (/^\|[^\n]+\|\r?\n\r?\n\|[^\n]+\|/m.test(text)) {
      issues.push(`${doc}: two Markdown tables directly adjacent without a heading or label`);
    }
  }
  expect(issues).toEqual([]);
});

test("every diagnostic code reported by the reference implementation is documented", () => {
  const srcDir = resolve(import.meta.dir, "../src");
  const nativeCoreDir = resolve(import.meta.dir, "../native/jiku-core/src");
  const codes = new Set<string>();
  for (const file of new Bun.Glob("**/*.{ts,tsx}").scanSync(srcDir)) {
    const text = readFileSync(resolve(srcDir, file), "utf8");
    for (const m of text.matchAll(/(?<!Symbol\()"(JIKU_[A-Z0-9_]+)"/g)) codes.add(m[1]!);
  }
  for (const file of new Bun.Glob("*.rs").scanSync(nativeCoreDir)) {
    const text = readFileSync(resolve(nativeCoreDir, file), "utf8");
    for (const m of text.matchAll(/"(JIKU_[A-Z0-9_]+)"/g)) codes.add(m[1]!);
  }
  const docs = specFiles.map((f) => readFileSync(resolve(specDir, f), "utf8")).join("\n");
  const undocumented = [...codes].filter((code) => !docs.includes(code)).sort();
  expect(codes.size).toBeGreaterThan(80);
  expect(undocumented).toEqual([]);
  for (const code of codes) expect(code).toMatch(/^JIKU_[A-Z0-9_]+$/);

  const nonDiagnosticIdentifiers = new Set([
    "JIKU_FORMAT_VERSION",
    "JIKU_LINT_UNUSED_GROUP",
  ]);
  const orphaned: string[] = [];
  for (const file of specFiles) {
    const text = readFileSync(resolve(specDir, file), "utf8");
    for (const code of new Set(
      [...text.matchAll(/\bJIKU_[A-Z0-9_]*[A-Z0-9]\b/g)].map((m) => m[0]),
    )) {
      if (!codes.has(code) && !nonDiagnosticIdentifiers.has(code)) {
        orphaned.push(`${file}: ${code}`);
      }
    }
  }
  expect(orphaned.sort()).toEqual([]);
});

test("conformance suites declare the latest version and layer matching their directory", () => {
  const changelog = readFileSync(resolve(specDir, "CHANGELOG.jp.md"), "utf8");
  const latest = /^## \[(\d+\.\d+)\]/m.exec(changelog)?.[1];
  expect(latest).toBeDefined();
  const expectedLayer: Record<string, string> = {
    core: "L1-core",
    protocol: "L2-protocol",
    catalog: "L3-catalog",
  };
  const files = [...new Bun.Glob("**/*.json").scanSync(resolve(specDir, "conformance"))].sort();
  expect(files.length).toBeGreaterThanOrEqual(8);
  for (const file of files) {
    const suite = JSON.parse(readFileSync(resolve(specDir, "conformance", file), "utf8"));
    const dir = file.split("/")[0] ?? "";
    expect([file, suite.specVersion, suite.layer]).toEqual([file, latest, expectedLayer[dir]]);
  }
});

test("tooling, i18n, and layer requirements carry unique IDs", () => {
  for (const [file, prefix] of [
    ["tooling.jp.md", "T"],
    ["i18n.jp.md", "I"],
    ["layers.jp.md", "L"],
  ] as const) {
    const lines = proseLines(file);
    const missing = lines.filter(
      ({ text }) =>
        /（\*\*(MUST|SHOULD)/.test(text) && !new RegExp(`\\*\\*${prefix}-\\d+\\*\\*`).test(text),
    );
    expect(missing.map(({ line }) => `${file}:${line}`)).toEqual([]);
    const ids = lines.flatMap(({ text }) =>
      [...text.matchAll(new RegExp(`\\*\\*(${prefix}-\\d+)\\*\\*`, "g"))].map((m) => m[1]!),
    );
    expect(new Set(ids).size).toBe(ids.length);
  }
});

test("migration guide examples: old syntax is rejected, v1.0 syntax is valid", async () => {
  const { validateSpecJiku } = await import("@jiku-lang/jiku/spec-blocks");
  for (const [file, codesInLabel] of [
    ["migration.jp.md", /v1\.0 では (.*)）/],
    ["migration.en.md", /v1\.0 gives (.*)\)/],
  ] as const) {
    const md = readFileSync(resolve(specDir, file), "utf8");
    const examples = [...md.matchAll(/```jiku\n\/\/ (.*)\n([\s\S]*?)```/g)];
    expect(examples.length).toBeGreaterThan(3);
    for (const [, label, body] of examples) {
      const result = validateSpecJiku(`[spec M-1] "移行"\nversion = 1\n\n${body}`);
      const codes = result.diagnostics.filter((d) => d.severity === "error").map((d) => d.code);
      if (label === "v1.0") {
        expect([file, label, codes]).toEqual([file, label, []]);
      } else {
        const expected = codesInLabel.exec(label!)?.[1]?.split(" / ") ?? [];
        expect([file, label, expected.length > 0]).toEqual([file, label, true]);
        for (const code of expected) {
          expect([file, label, codes]).toEqual([file, label, expect.arrayContaining([code])]);
        }
      }
    }
  }
});

test("lowering.md 3.1 lists the page metadata of pageMetadataFields in order", async () => {
  const { pageMetadataKeys } = await import("@jiku-lang/jiku/document");
  const text = readFileSync(resolve(specDir, "lowering.jp.md"), "utf8");
  const section = text.slice(text.indexOf("### 3.1"), text.indexOf("### 3.2"));
  const keys = [...section.matchAll(/^\| `([a-z_]+)` \|/gm)].map((m) => m[1]);
  const optional = keys.slice(keys.indexOf("version") + 1, keys.indexOf("blocks"));
  expect(optional).toEqual(pageMetadataKeys);
});
