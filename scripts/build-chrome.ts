#!/usr/bin/env bun
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildZip } from "./zip";

const root = resolve(import.meta.dir, "..");
const chrome = join(root, "editors/chrome");
const out = join(root, ".work/release/jiku-chrome");
const { version: engineVersion } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
// Chrome's fourth version component identifies extension-only updates.
const version = `${engineVersion}.3`;
const manifest = JSON.parse(readFileSync(join(chrome, "manifest.json"), "utf8"));

const files = new Map([
  ["manifest.json", Buffer.from(JSON.stringify({ ...manifest, version }, null, 2))],
  ["github.css", readFileSync(join(chrome, "github.css"))],
  ["icon.png", readFileSync(join(chrome, "icon.png"))],
  ["jiku_wasm.wasm", readFileSync(join(root, "wasm/jiku_wasm.wasm"))],
  ["LICENSE.txt", readFileSync(join(root, "LICENSE"))],
  ["valibot-LICENSE.txt", readFileSync(join(root, "node_modules/valibot/LICENSE.md"))],
]);

for (const entry of ["content", "worker"]) {
  const result = await Bun.build({
    entrypoints: [join(chrome, entry + ".ts")],
    target: "browser",
    format: entry === "content" ? "iife" : "esm",
    minify: true,
  });
  if (!result.success) throw new AggregateError(result.logs, "Chrome extension build failed");
  files.set(entry + ".js", Buffer.from(await result.outputs[0]!.arrayBuffer()));
}

mkdirSync(out, { recursive: true });
for (const [name, data] of files) writeFileSync(join(out, name), data);
writeFileSync(out + ".zip", buildZip(Array.from(files, ([name, data]) => ({ name, data }))));
console.log(`Jiku for GitHub ${version} → ${out} and ${out}.zip`);
