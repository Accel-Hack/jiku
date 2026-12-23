#!/usr/bin/env bun
/**
 * Builds the Node.js 22+ & Bun ESM npm distribution into `dist/`.
 * Bundles all public entry points cleanly with shared chunks and emits TypeScript declarations.
 */
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const distDir = resolve(root, "dist");
const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")) as {
  name: string;
  exports: Record<string, string | { bun?: string; node?: { import?: string }; default?: string }>;
};

const exportToSource = new Map<string, string>();
const entrySet = new Set<string>(["src/cli.ts", "src/visual/preview.ts"]);
for (const [subpath, val] of Object.entries(pkg.exports)) {
  const target = typeof val === "string" ? val : (val.bun ?? val.default ?? "");
  const clean = target.replace(/^\.\//, "");
  if (clean.startsWith("src/") && clean.endsWith(".ts")) {
    entrySet.add(clean);
    const specifier = subpath === "." ? pkg.name : `${pkg.name}/${subpath.slice(2)}`;
    exportToSource.set(specifier, resolve(root, clean));
  }
}

const entrypoints = [...entrySet].sort().map((p) => resolve(root, p));

rmSync(distDir, { recursive: true, force: true });

const buildResult = await Bun.build({
  entrypoints,
  outdir: distDir,
  root: resolve(root, "src"),
  target: "node",
  format: "esm",
  splitting: true,
  sourcemap: "external",
  external: ["valibot", "@valibot/to-json-schema", "yaml"],
  plugins: [
    {
      name: "resolve-self-exports-to-src",
      setup(build) {
        build.onResolve({ filter: /^@jiku-lang\/jiku(?:\/.*)?$/ }, (args) => {
          const mapped = exportToSource.get(args.path);
          if (mapped) return { path: mapped };
          return undefined;
        });
      },
    },
  ],
});

if (!buildResult.success) {
  for (const log of buildResult.logs) {
    console.error(log);
  }
  process.exit(1);
}

const wasmSrc = resolve(root, "wasm", "jiku_wasm.wasm");
if (!existsSync(wasmSrc)) {
  console.error(`[jiku build] Missing ${wasmSrc}. Run "bun run build:wasm" first.`);
  process.exit(1);
}
copyFileSync(wasmSrc, resolve(distDir, "jiku_wasm.wasm"));

const studioAsset = resolve(root, "assets", "studio", "studio.js");
if (!existsSync(studioAsset)) {
  console.error(`[jiku build] Missing ${studioAsset}. Run "bun run build:studio" first.`);
  process.exit(1);
}
const studioDistDir = resolve(distDir, "studio");
mkdirSync(studioDistDir, { recursive: true });
copyFileSync(studioAsset, resolve(studioDistDir, "studio.js"));

const grammarsDistDir = resolve(distDir, "grammars");
mkdirSync(grammarsDistDir, { recursive: true });
for (const [subpath, val] of Object.entries(pkg.exports)) {
  if (!subpath.startsWith("./grammars/") || typeof val !== "string") continue;
  const srcFile = resolve(root, val.replace(/^\.\//, ""));
  if (!existsSync(srcFile)) {
    console.error(`[jiku build] Missing grammar export target: ${srcFile}`);
    process.exit(1);
  }
  copyFileSync(srcFile, resolve(grammarsDistDir, subpath.slice("./grammars/".length)));
}

for (const binFile of ["cli.js", "tools/lsp.js", "visual/preview.js"]) {
  const full = resolve(distDir, binFile);
  const content = readFileSync(full, "utf8");
  const normalized = content.startsWith("#!")
    ? content.replace(/^#!.*\n/, "#!/usr/bin/env node\n")
    : `#!/usr/bin/env node\n${content}`;
  writeFileSync(full, normalized, "utf8");
  chmodSync(full, 0o755);
}

const dtsProc = Bun.spawnSync(
  ["bunx", "tsc", "-p", "tsconfig.build.json", "--emitDeclarationOnly"],
  { cwd: root, stdout: "inherit", stderr: "inherit" },
);
if (dtsProc.exitCode !== 0) {
  process.exit(dtsProc.exitCode ?? 1);
}

console.log(`[jiku build] Built ${entrypoints.length} Node.js 22+ ESM entrypoints + jiku_wasm.wasm + .d.ts into dist/`);
