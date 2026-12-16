import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { allowedDependencies, layerOf } from "./layer-map";

const root = resolve(import.meta.dir, "..");
const read = (file: string) => readFileSync(resolve(root, file), "utf8");
type ExportEntry = string | { bun?: string; default?: string; import?: string; node?: string };
const pkg = JSON.parse(read("package.json")) as { exports: Record<string, ExportEntry> };
const entryFiles = new Set(
  Object.values(pkg.exports)
    .map((entry) =>
      typeof entry === "string" ? entry : (entry.bun ?? entry.default ?? entry.import ?? ""),
    )
    .filter(Boolean)
    .map((p) => p.replace(/^\.\//, "")),
);

const sourceFiles = [...new Bun.Glob("src/**/*.{ts,tsx}").scanSync(root)].sort();
const allCode = [
  ...sourceFiles,
  ...new Bun.Glob("test/**/*.{ts,tsx}").scanSync(root),
  ...new Bun.Glob("native/test/**/*.ts").scanSync(root),
  ...new Bun.Glob("src/**/*.js").scanSync(root),
  ...new Bun.Glob("native/src/**/*.rs").scanSync(root),
].map((file) => [file, read(file)] as const);

function exportedNames(text: string): string[] {
  const names = [
    ...text.matchAll(
      /^export\s+(?:declare\s+)?(?:async\s+)?(?:function\*?|const|let|class|type|interface|enum)\s+([A-Za-z_$][\w$]*)/gm,
    ),
  ].map((m) => m[1]!);
  for (const m of text.matchAll(/^export\s*\{([^}]*)\}\s*;?$/gm)) {
    for (const part of m[1]!.split(",")) {
      const name = part.trim().replace(/^type\s+/, "").split(/\s+as\s+/).pop();
      if (name) names.push(name);
    }
  }
  return names;
}

// Internal modules export only what another module uses. Public entry points
// (package.json "exports") are the package API and are checked separately.
test("internal modules export nothing that only their own file uses", () => {
  const needless: string[] = [];
  for (const file of sourceFiles) {
    if (entryFiles.has(file)) continue;
    const text = read(file);
    for (const name of exportedNames(text)) {
      const word = new RegExp(`\\b${name.replace(/\$/g, "\\$")}\\b`);
      if (!allCode.some(([other, code]) => other !== file && word.test(code))) {
        needless.push(`${file}: ${name}`);
      }
    }
  }
  expect(needless).toEqual([]);
});

const aliasTargets = new Map(
  Object.entries(pkg.exports).map(([key, entry]) => {
    const path =
      typeof entry === "string" ? entry : (entry.bun ?? entry.default ?? entry.import ?? "");
    return [`@jiku-lang/jiku${key.slice(1)}`, path.replace(/^\.\//, "")];
  }),
);
const sourceSet = new Set(
  [...new Bun.Glob("src/**/*.{ts,tsx,js}").scanSync(root)].map((f) => f),
);

function resolveImport(from: string, spec: string): string | null {
  if (aliasTargets.has(spec)) return aliasTargets.get(spec)!;
  if (!spec.startsWith(".")) return null;
  const base = resolve(root, from, "..", spec).slice(root.length + 1);
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`])
    if (sourceSet.has(candidate)) return candidate;
  return null;
}

function importsOf(file: string, { runtimeOnly = false } = {}): string[] {
  let text = read(file);
  if (runtimeOnly) text = text.replace(/^import\s+type\b[\s\S]*?;$/gm, "");
  const specs = [
    ...text.matchAll(/^\s*(?:import|export)\b[^"';]*?from\s*["']([^"']+)["']/gm),
    ...text.matchAll(/^\s*import\s*["']([^"']+)["']/gm),
  ].map((m) => m[1]!);
  return specs.flatMap((spec) => resolveImport(file, spec) ?? []);
}

test("each layer imports only the layers below it", () => {
  const violations: string[] = [];
  for (const file of sourceFiles) {
    const from = layerOf(file);
    for (const target of importsOf(file)) {
      const to = layerOf(target);
      if (to !== from && !allowedDependencies[from].includes(to))
        violations.push(`${file} (${from}) -> ${target} (${to})`);
    }
  }
  expect(violations).toEqual([]);
});

test("source modules have no circular runtime imports", () => {
  const graph = new Map(
    sourceFiles.map((file) => [file, importsOf(file, { runtimeOnly: true })]),
  );
  const state = new Map<string, "visiting" | "done">();
  const cycles: string[] = [];
  const visit = (file: string, path: string[]) => {
    if (state.get(file) === "done") return;
    if (state.get(file) === "visiting") {
      cycles.push([...path.slice(path.indexOf(file)), file].join(" -> "));
      return;
    }
    state.set(file, "visiting");
    for (const next of graph.get(file) ?? []) visit(next, [...path, file]);
    state.set(file, "done");
  };
  for (const file of sourceFiles) visit(file, []);
  expect(cycles).toEqual([]);
});

// Public entry points stay because downstream packages may use them, so every
// exported function must at least be exercised by a test in this repository.
test("every function exported from a public entry point is used by code or tests", () => {
  const untested: string[] = [];
  for (const file of entryFiles) {
    if (!/\.(ts|tsx)$/.test(file)) continue;
    const text = read(file);
    const functions = [
      ...text.matchAll(/^export\s+(?:async\s+)?function\*?\s+([A-Za-z_$][\w$]*)/gm),
      ...text.matchAll(/^export\s+const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(/gm),
    ].map((m) => m[1]!);
    for (const name of functions) {
      const word = new RegExp(`\\b${name.replace(/\$/g, "\\$")}\\b`);
      if (!allCode.some(([other, code]) => other !== file && word.test(code)))
        untested.push(`${file}: ${name}`);
    }
  }
  expect(untested).toEqual([]);
});
