#!/usr/bin/env bun
/**
 * Stages a self-contained npm package from `dist/` (rewriting exports so Node.js 22+,
 * Bun, and browser bundlers all resolve `./dist/*` with zero `src/` dependency) and
 * packs `jiku-lang-jiku-<version>.tgz` + `jiku-lang-jiku.tgz` + `jiku_wasm.wasm`.
 *
 * Pass `--verify` to smoke-test installing and executing the packed tarball in an
 * isolated temporary directory with Node.js 22+.
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");

function parseArgs(argv: string[]): { outDir: string; stageDir: string; verify: boolean } {
  let outDir = resolve(root, ".work", "release");
  let stageDir = resolve(root, ".work", "npm-stage");
  let verify = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === "--out" && argv[i + 1]) {
      outDir = resolve(root, argv[++i]!);
    } else if (arg === "--stage-dir" && argv[i + 1]) {
      stageDir = resolve(root, argv[++i]!);
    } else if (arg === "--verify") {
      verify = true;
    }
  }
  return { outDir, stageDir, verify };
}

type ExportTarget =
  | string
  | {
      bun?: string;
      node?: { types?: string; import?: string };
      types?: string;
      import?: string;
      default?: string;
    };

function toPublishedExports(
  rawExports: Record<string, ExportTarget>,
): Record<string, string | { types: string; import: string; default: string }> {
  const published: Record<string, string | { types: string; import: string; default: string }> = {};
  for (const [subpath, val] of Object.entries(rawExports)) {
    if (subpath === "./native/Cargo.toml" || subpath === "./examples/*") {
      continue;
    }
    if (subpath === "./wasm/jiku_wasm.wasm") {
      published[subpath] = "./dist/jiku_wasm.wasm";
      continue;
    }
    if (subpath.startsWith("./grammars/")) {
      published[subpath] = `./dist/grammars/${subpath.slice("./grammars/".length)}`;
      continue;
    }
    if (typeof val === "string") {
      if (val.startsWith("./src/") && val.endsWith(".ts")) {
        const rel = val.slice("./src/".length, -".ts".length);
        published[subpath] = {
          types: `./dist/${rel}.d.ts`,
          import: `./dist/${rel}.js`,
          default: `./dist/${rel}.js`,
        };
      } else {
        published[subpath] = val;
      }
      continue;
    }

    const srcTarget = val.bun ?? val.default ?? "";
    if (srcTarget.startsWith("./src/") && srcTarget.endsWith(".ts")) {
      const rel = srcTarget.slice("./src/".length, -".ts".length);
      published[subpath] = {
        types: `./dist/${rel}.d.ts`,
        import: `./dist/${rel}.js`,
        default: `./dist/${rel}.js`,
      };
    } else if (val.node?.import) {
      published[subpath] = {
        types: val.node.types ?? val.node.import.replace(/\.js$/, ".d.ts"),
        import: val.node.import,
        default: val.node.import,
      };
    }
  }
  return published;
}

function runOrThrow(cmd: string[], cwd: string, env?: Record<string, string>): string {
  const proc = Bun.spawnSync(cmd, {
    cwd,
    env: env ? { ...process.env, ...env } : process.env,
    stdout: "pipe",
    stderr: "pipe",
  });
  const stdout = new TextDecoder().decode(proc.stdout);
  const stderr = new TextDecoder().decode(proc.stderr);
  if (proc.exitCode !== 0) {
    throw new Error(
      `Command failed (${proc.exitCode}): ${cmd.join(" ")}\nstdout:\n${stdout}\nstderr:\n${stderr}`,
    );
  }
  return stdout;
}

function verifyTarball(tarballPath: string): void {
  const tempRoot = mkdtempSync(join(tmpdir(), "jiku-pack-verify-"));
  try {
    writeFileSync(
      join(tempRoot, "package.json"),
      JSON.stringify({ name: "jiku-pack-smoke", private: true, type: "module" }, null, 2),
      "utf8",
    );
    // Install with --offline fallback awareness: copy local node_modules dependencies so verification works without registry access if needed.
    const installProc = Bun.spawnSync(
      ["npm", "install", "--no-audit", "--no-fund", tarballPath],
      { cwd: tempRoot, stdout: "pipe", stderr: "pipe" },
    );
    if (installProc.exitCode !== 0) {
      const stderr = new TextDecoder().decode(installProc.stderr);
      throw new Error(`npm install tarball failed:\n${stderr}`);
    }

    const sampleMd = join(tempRoot, "sample.md");
    writeFileSync(
      sampleMd,
      [
        "# Sample Spec",
        "",
        "```jiku",
        '[[decision_table #fee]] "Shipping"',
        "hit_policy = unique",
        '| "Tier" => "Fee" |',
        "| --- => --- |",
        '| "pro" => "0" |',
        "```",
        "",
      ].join("\n"),
      "utf8",
    );

    const cliBin = join(tempRoot, "node_modules", ".bin", "jiku");
    const installed = join(tempRoot, "node_modules", "@jiku-lang", "jiku");
    const skill = "skills/jiku-spec-verification/SKILL.md";
    if (readFileSync(join(installed, skill), "utf8") !== readFileSync(join(root, skill), "utf8")) {
      throw new Error("Published agent instructions differ from the reviewed skill");
    }
    const review = join(installed, "examples/review");
    const diff = JSON.parse(runOrThrow([
      cliBin, "diff", join(review, "approved/shipping.md"), join(review, "proposed/shipping.md"),
      "--format", "json",
    ], tempRoot));
    if (!diff.hasChanges || !diff.pages[0]?.behavior?.decisionTables[0]?.comparable) {
      throw new Error("The installed CLI could not compare the packaged review example");
    }
    const versionOut = runOrThrow([cliBin, "--version"], tempRoot).trim();
    const expected = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
    if (versionOut !== `jiku ${expected}`) throw new Error(`Installed CLI version mismatch: ${versionOut}`);
    runOrThrow(["node", join(root, "test/mcp-stdio.mjs"), join(installed, "dist/cli.js")], root);
    const lintOut = runOrThrow([cliBin, "lint", sampleMd], tempRoot).trim();
    const validJiku = JSON.stringify(
      '[spec S-1] "Ok"\nversion = 1\n\n[[decision_table #fee]] "Fee"\nhit_policy = unique\n| "Tier" => "Fee" |\n| --- => --- |\n| "pro" => "0" |\n',
    );
    const apiOut = runOrThrow(
      [
        "node",
        "--input-type=module",
        "-e",
        [
          'import { parseSpecJiku } from "@jiku-lang/jiku";',
          'import { validateJikuWasm } from "@jiku-lang/jiku/wasm";',
          'import { analyzeStateMachine } from "@jiku-lang/jiku/logic";',
          'import { specKeyPattern } from "@jiku-lang/jiku/spec-uri";',
          'import { highlightJikuInlineHtml } from "@jiku-lang/jiku/highlight";',
          `const src = ${validJiku};`,
          "const res = validateJikuWasm(src, false);",
          "const doc = parseSpecJiku(src);",
          'const hl = highlightJikuInlineHtml(src);',
          'if (!res.valid || doc.blocks.length !== 1 || typeof analyzeStateMachine !== "function" || !(specKeyPattern instanceof RegExp) || !hl.includes("jk-hdr")) process.exit(1);',
          'console.log("node-esm-ok");',
        ].join(" "),
      ],
      tempRoot,
    ).trim();

    if (apiOut !== "node-esm-ok") {
      throw new Error(`Unexpected Node ESM smoke output: ${apiOut}`);
    }

    // Also verify Bun resolves published dist/* exports cleanly (no missing src/ paths).
    const bunOut = runOrThrow(
      [
        "bun",
        "-e",
        [
          'import { parseSpecJiku } from "@jiku-lang/jiku";',
          'import { validateJikuWasm } from "@jiku-lang/jiku/wasm";',
          `const src = ${validJiku};`,
          "const res = validateJikuWasm(src, false);",
          "const doc = parseSpecJiku(src);",
          'if (!res.valid || doc.blocks.length !== 1) process.exit(1);',
          'console.log("bun-esm-ok");',
        ].join(" "),
      ],
      tempRoot,
    ).trim();

    if (bunOut !== "bun-esm-ok") {
      throw new Error(`Unexpected Bun ESM smoke output: ${bunOut}`);
    }

    console.log(
      `[jiku pack:npm] Verified tarball (${versionOut}): ${lintOut} | Node 22 ESM + Bun ESM OK`,
    );
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

function main(): void {
  const { outDir, stageDir, verify } = parseArgs(process.argv.slice(2));
  const distDir = resolve(root, "dist");
  const distWasm = resolve(distDir, "jiku_wasm.wasm");
  if (!existsSync(resolve(distDir, "cli.js")) || !existsSync(distWasm)) {
    throw new Error('Missing dist/ build artifacts. Run "bun run build" first.');
  }

  const rawPkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")) as Record<
    string,
    unknown
  >;
  const version = String(rawPkg.version ?? "0.0.0");
  const publishedExports = toPublishedExports(
    (rawPkg.exports ?? {}) as Record<string, ExportTarget>,
  );

  // Validate every published export target exists in dist/ or spec/.
  for (const [subpath, target] of Object.entries(publishedExports)) {
    const paths =
      typeof target === "string" ? [target] : [target.types, target.import, target.default];
    for (const rel of paths) {
      const full = resolve(root, rel.replace(/^\.\//, ""));
      if (!existsSync(full)) {
        throw new Error(`Published export "${subpath}" points to missing file: ${rel}`);
      }
    }
  }

  rmSync(stageDir, { recursive: true, force: true });
  mkdirSync(stageDir, { recursive: true });
  mkdirSync(outDir, { recursive: true });

  cpSync(distDir, join(stageDir, "dist"), { recursive: true });
  for (const folder of ["skills", "examples/review"]) {
    cpSync(resolve(root, folder), join(stageDir, folder), { recursive: true });
  }
  mkdirSync(join(stageDir, "spec"), { recursive: true });
  cpSync(
    resolve(root, "spec", "document.schema.json"),
    join(stageDir, "spec", "document.schema.json"),
  );
  cpSync(resolve(root, "README.md"), join(stageDir, "README.md"));
  cpSync(resolve(root, "LICENSE"), join(stageDir, "LICENSE"));

  const stagedPkg: Record<string, unknown> = {
    name: rawPkg.name,
    version: rawPkg.version,
    description: rawPkg.description,
    license: rawPkg.license,
    homepage: rawPkg.homepage,
    repository: rawPkg.repository,
    bugs: rawPkg.bugs,
    keywords: rawPkg.keywords,
    publishConfig: rawPkg.publishConfig,
    type: rawPkg.type,
    sideEffects: rawPkg.sideEffects,
    engines: rawPkg.engines,
    files: rawPkg.files,
    bin: rawPkg.bin,
    exports: publishedExports,
    dependencies: rawPkg.dependencies,
  };
  writeFileSync(join(stageDir, "package.json"), `${JSON.stringify(stagedPkg, null, 2)}\n`, "utf8");

  const packOut = runOrThrow(["npm", "pack", "--pack-destination", outDir], stageDir).trim();
  const tarballName = packOut.split(/\r?\n/).pop()!.trim();
  if (!tarballName.endsWith(".tgz") || !statSync(join(outDir, tarballName), { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`npm pack did not produce a tarball: ${packOut || "(no output)"}`);
  }
  const versionedTarball = join(outDir, tarballName);
  const stableTarball = join(outDir, "jiku-lang-jiku.tgz");
  const standaloneWasm = join(outDir, "jiku_wasm.wasm");

  cpSync(versionedTarball, stableTarball);
  cpSync(distWasm, standaloneWasm);

  const sizeKb = (statSync(versionedTarball).size / 1024).toFixed(1);
  console.log(
    `[jiku pack:npm] Packed ${versionedTarball} (${sizeKb} KiB) + jiku-lang-jiku.tgz + jiku_wasm.wasm (v${version})`,
  );

  if (verify) {
    verifyTarball(versionedTarball);
  }
}

main();
