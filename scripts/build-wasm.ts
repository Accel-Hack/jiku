#!/usr/bin/env bun
/**
 * Builds the single-source-of-truth Rust+WASM engine (`native/jiku-wasm`)
 * into `wasm/jiku_wasm.wasm` (zero QuickJS, zero wasm-bindgen).
 */
import { copyFileSync, mkdirSync, statSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const manifest = resolve(root, "native", "Cargo.toml");
const outDir = resolve(root, "wasm");
const outPath = resolve(outDir, "jiku_wasm.wasm");
const builtPath = resolve(
  root,
  "native",
  "target",
  "wasm32-unknown-unknown",
  "release",
  "jiku_wasm.wasm",
);

const args = [
  "build",
  "--manifest-path",
  manifest,
  "--target",
  "wasm32-unknown-unknown",
  "--release",
  "-p",
  "jiku-wasm",
];
if (process.argv.includes("--offline")) {
  args.push("--offline");
}

const proc = Bun.spawnSync(["cargo", ...args], {
  cwd: root,
  stdout: "inherit",
  stderr: "inherit",
});
if (proc.exitCode !== 0) {
  process.exit(proc.exitCode ?? 1);
}

mkdirSync(outDir, { recursive: true });
copyFileSync(builtPath, outPath);
const sizeKb = (statSync(outPath).size / 1024).toFixed(1);
console.log(`[jiku build:wasm] Built ${outPath} (${sizeKb} KiB)`);
