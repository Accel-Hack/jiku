#!/usr/bin/env bun
/**
 * Builds the zero-React self-contained browser bundle for `jiku studio`
 * into `assets/studio/studio.js` (embedded by Pure Rust native CLI) and
 * optionally into `dist/studio/studio.js` (used by Node/npm CLI).
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")) as {
  name: string;
  exports: Record<string, string | { bun?: string; default?: string }>;
};

const exportToSource = new Map<string, string>();
for (const [subpath, val] of Object.entries(pkg.exports)) {
  const target = typeof val === "string" ? val : (val.bun ?? val.default ?? "");
  const clean = target.replace(/^\.\//, "");
  if (clean.startsWith("src/") && clean.endsWith(".ts")) {
    const specifier = subpath === "." ? pkg.name : `${pkg.name}/${subpath.slice(2)}`;
    exportToSource.set(specifier, resolve(root, clean));
  }
}

const result = await Bun.build({
  entrypoints: [resolve(root, "src/editor/studio-client.ts")],
  target: "browser",
  format: "esm",
  minify: true,
  sourcemap: "none",
  plugins: [
    {
      name: "resolve-self-exports-to-src",
      setup(build) {
        build.onResolve({ filter: /^@jiku-lang\/jiku(?:\/.*)?$/ }, (args) => {
          const mapped = exportToSource.get(args.path);
          return mapped ? { path: mapped } : undefined;
        });
      },
    },
  ],
});

if (!result.success || result.outputs.length === 0) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

const js = await result.outputs[0]!.text();
const assetsDir = resolve(root, "assets", "studio");
mkdirSync(assetsDir, { recursive: true });
const assetPath = resolve(assetsDir, "studio.js");
writeFileSync(assetPath, js, "utf8");

if (process.argv.includes("--with-dist")) {
  const distStudioDir = resolve(root, "dist", "studio");
  mkdirSync(distStudioDir, { recursive: true });
  copyFileSync(assetPath, resolve(distStudioDir, "studio.js"));
}

const kb = (Buffer.byteLength(js, "utf8") / 1024).toFixed(1);
console.log(`[jiku build:studio] Built assets/studio/studio.js (${kb} KiB)`);
