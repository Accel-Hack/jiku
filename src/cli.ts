#!/usr/bin/env node
import { blockedRules } from "./tools/review-policy.mjs";
import starter from "./tools/starter.json";
import { realpathSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  exportSpecToOpenApi,
  exportSpecToSqlDdl,
  type SqlDdlDialect,
} from "@jiku-lang/jiku/exporters";
import {
  importOpenApiToSpec,
  importSqlDdlToSpec,
} from "@jiku-lang/jiku/importers";
import { parseJikuInput } from "@jiku-lang/jiku/spec-blocks";
import { specKeyPattern } from "@jiku-lang/jiku/spec-uri";
import packageJson from "../package.json";
import { buildSpecDiffHtml } from "./diff-report";
import {
  cliHelpText,
  formatCliMessage,
  isSupportedLocale,
  type JikuLocale,
  localizeDiagnosticMessage,
  resolveLocale,
} from "./i18n";
import { getBlock, listBlocks, removeBlock, setBlock } from "./tools/block";
import { checkCodeReferences } from "./tools/code-refs";
import {
  findJikuConfig,
  loadJikuConfig,
} from "./tools/config";
import { convertSpec, convertSpecFile } from "./tools/convert";
import {
  formatToolDiagnosticText,
  formatToolReportJson,
} from "./tools/diagnostics";
import {
  diffSpecSources,
  formatRegressionTests,
  untestedFindings,
  formatSpecDiffJson,
  formatSpecDiffMarkdown,
  formatSpecDiffText,
  loadGitDiffSources,
  loadSpecDiffSources,
} from "./tools/diff";
import {
  detectOpenApiDrift,
  detectSqlDdlDrift,
  formatDriftReportJson,
  formatDriftReportText,
} from "./tools/drift";
import { exportCases, formatTestOracleJson } from "./tools/export-cases";
import { formatSpecs } from "./tools/fmt";
import { listJikuInputs, readUtf8File } from "./tools/inputs";
import { lintSpecs } from "./tools/lint";
import { runLanguageServer } from "./tools/lsp";
import { runMcpServer } from "./tools/mcp";
import { startStudioServer } from "./tools/studio";
import {
  verifySpecCertificate,
  verifySpecProjectCertificates,
  type VerificationCertificate,
} from "./specs/formal";
import {
  collectProjectTbds,
  formatTbdReportJson,
  formatTbdReportText,
} from "./tools/tbd";

export type CliIo = {
  stdout: (chunk: string) => void;
  stderr: (chunk: string) => void;
  cwd?: string;
};

const defaultIo: CliIo = {
  stdout: (chunk) => process.stdout.write(chunk),
  stderr: (chunk) => process.stderr.write(chunk),
};

function resolveDefaultInputs(
  positional: readonly string[],
  cwd: string,
): {
  inputs: string[];
  outDir?: string;
  codeRoot?: string;
  checkCodeRefs?: boolean;
} | null {
  const cfgPath = findJikuConfig(cwd);
  const loaded = cfgPath ? loadJikuConfig(cfgPath) : undefined;
  if (positional.length > 0) {
    return {
      inputs: positional.map((p) => resolve(cwd, p)),
      ...(loaded?.resolvedOutDir ? { outDir: loaded.resolvedOutDir } : {}),
      ...(loaded?.resolvedCodeRoot ? { codeRoot: loaded.resolvedCodeRoot } : {}),
      ...(loaded?.config.checkCodeRefs !== undefined
        ? { checkCodeRefs: loaded.config.checkCodeRefs }
        : {}),
    };
  }
  if (!loaded) return null;
  return {
    inputs: loaded.resolvedInputs,
    ...(loaded.resolvedOutDir ? { outDir: loaded.resolvedOutDir } : {}),
    ...(loaded.resolvedCodeRoot ? { codeRoot: loaded.resolvedCodeRoot } : {}),
    ...(loaded.config.checkCodeRefs !== undefined
      ? { checkCodeRefs: loaded.config.checkCodeRefs }
      : {}),
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function extractLocaleFlag(argv: readonly string[]): {
  locale: JikuLocale;
  args: string[];
  invalidLocale?: string;
} {
  let explicit: string | undefined;
  const filtered: string[] = [];
  let passthrough = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (passthrough) {
      filtered.push(arg);
      continue;
    }
    if (arg === "--") {
      passthrough = true;
      filtered.push(arg);
      continue;
    }
    if (arg === "--locale") {
      const next = argv[++i];
      if (!next || !isSupportedLocale(next)) {
        return {
          locale: resolveLocale(),
          args: filtered,
          invalidLocale: next ?? "(missing)",
        };
      }
      explicit = next;
    } else if (arg.startsWith("--locale=")) {
      const val = arg.slice("--locale=".length);
      if (!isSupportedLocale(val)) {
        return {
          locale: resolveLocale(),
          args: filtered,
          invalidLocale: val,
        };
      }
      explicit = val;
    } else {
      filtered.push(arg);
    }
  }
  return { locale: resolveLocale(explicit), args: filtered };
}

/**
 * Executes the unified `jiku` CLI following `spec/tooling.md` exit codes:
 * - `0`: success (including warnings only, `--help`, `--version`)
 * - `1`: failure (errors found, `--check` / `--strict` violations, I/O error)
 * - `2`: CLI usage error (writes nothing to stdout, per T-3)
 */
export async function runCli(
  argv: readonly string[],
  io: CliIo = defaultIo,
): Promise<number> {
  const cwd = io.cwd ?? process.cwd();
  const parsedLocale = extractLocaleFlag(argv);
  if (parsedLocale.invalidLocale !== undefined) {
    io.stderr(
      `${formatCliMessage("invalid_locale", parsedLocale.locale, { value: parsedLocale.invalidLocale })}\n`,
    );
    return 2;
  }
  const locale = parsedLocale.locale;
  const ja = locale === "ja";
  const helpText = cliHelpText(packageJson.version, locale);
  const [command, ...rest] = parsedLocale.args;

  if (!command || command === "-h" || command === "--help" || command === "help") {
    if (!command) {
      io.stderr(`${helpText}`);
      return 2;
    }
    io.stdout(helpText);
    return 0;
  }
  if (command === "-v" || command === "--version") {
    io.stdout(`jiku ${packageJson.version}\n`);
    return 0;
  }

  try {
    switch (command) {
      case "demo": {
        if (rest.length) {
          io.stderr(ja ? "使い方: jiku demo [--locale ja]\n" : "Usage: jiku demo [--locale en]\n");
          return 2;
        }
        for (const file of ["shipping.md", "payment.md"]) {
          const sample = async (side: string) => [{
            file, source: await readFile(new URL(`../examples/review/${side}/${file}`, import.meta.url), "utf8"),
          }];
          const diff = diffSpecSources(await sample("approved"), await sample("proposed"));
          io.stdout(`--- ${file} ---\n${formatSpecDiffText(diff, locale)}`);
        }
        return 0;
      }

      case "lint": {
        let partial = false;
        let failOnWarnings = false;
        let checkCodeRefsFlag: boolean | undefined;
        let codeRootFlag: string | undefined;
        let format: "text" | "json" = "text";
        const positional: string[] = [];
        for (let i = 0; i < rest.length; i += 1) {
          const arg = rest[i]!;
          if (arg === "--partial") {
            partial = true;
          } else if (arg === "--fail-on-warnings") {
            failOnWarnings = true;
          } else if (arg === "--check-code-refs") {
            checkCodeRefsFlag = true;
          } else if (arg === "--code-root") {
            codeRootFlag = rest[++i];
            if (!codeRootFlag) {
              io.stderr(ja ? "--code-root にはディレクトリを指定してください。\n" : "--code-root requires a directory.\n");
              return 2;
            }
          } else if (arg.startsWith("--code-root=")) {
            codeRootFlag = arg.slice("--code-root=".length);
          } else if (arg === "--format") {
            const next = rest[++i];
            if (next !== "text" && next !== "json") {
              io.stderr(ja ? `不正な --format 値です: ${next ?? "(未指定)"}\n` : `Invalid --format value: ${next ?? "(missing)"}\n`);
              return 2;
            }
            format = next;
          } else if (arg.startsWith("--format=")) {
            const val = arg.slice("--format=".length);
            if (val !== "text" && val !== "json") {
              io.stderr(ja ? `不正な --format 値です: ${val}\n` : `Invalid --format value: ${val}\n`);
              return 2;
            }
            format = val;
          } else if (arg === "--") {
            positional.push(...rest.slice(i + 1));
            break;
          } else if (arg.startsWith("-")) {
            io.stderr(ja ? `未知のオプションです: ${arg}\n` : `Unknown option: ${arg}\n`);
            return 2;
          } else {
            positional.push(arg);
          }
        }
        const resolved = resolveDefaultInputs(positional, cwd);
        if (!resolved) {
          io.stderr(ja ? "入力ファイルまたはディレクトリを指定するか、jiku.json を配置してください。\n" : "Specify input files or directories, or create jiku.json.\n");
          return 2;
        }
        const res = await lintSpecs(resolved.inputs, { partial, locale });
        const shouldCheckCode = checkCodeRefsFlag ?? resolved.checkCodeRefs ?? false;
        const diagnostics = [...res.diagnostics];
        const errors = [...res.errors];
        const warnings = [...res.warnings];
        if (shouldCheckCode) {
          const files = await listJikuInputs(resolved.inputs);
          const loadedSources: { file: string; source: string }[] = [];
          for (const file of files) {
            try {
              loadedSources.push({ file, source: await readUtf8File(file) });
            } catch {
              // Read errors are already reported by lintSpecs.
            }
          }
          const codeRoot = codeRootFlag
            ? resolve(cwd, codeRootFlag)
            : resolved.codeRoot ?? cwd;
          const codeDiags = checkCodeReferences(loadedSources, { codeRoot });
          for (const d of codeDiags) {
            diagnostics.push(d);
            if (d.severity === "error") errors.push(`${d.file}: ${d.message}`);
            else warnings.push(`${d.file}: ${d.message}`);
          }
        }
        const localizedDiagnostics = diagnostics.map((d) => ({
          ...d,
          message: localizeDiagnosticMessage(d.code, d.message, locale),
        }));
        if (format === "json") {
          io.stdout(
            `${formatToolReportJson({ version: 1, files: res.files, diagnostics: localizedDiagnostics })}\n`,
          );
        } else {
          for (const d of localizedDiagnostics) {
            io.stderr(`${formatToolDiagnosticText(d)}\n`);
          }
          io.stdout(
            `${formatCliMessage("lint_summary", locale, {
              files: res.files,
              errors: errors.length,
              warnings: warnings.length,
            })}\n`,
          );
        }
        return errors.length > 0 || (failOnWarnings && warnings.length > 0) ? 1 : 0;
      }

      case "fmt": {
        let check = false;
        let format: "text" | "json" = "text";
        const positional: string[] = [];
        for (let i = 0; i < rest.length; i += 1) {
          const arg = rest[i]!;
          if (arg === "--check") {
            check = true;
          } else if (arg === "--format") {
            const next = rest[++i];
            if (next !== "text" && next !== "json") {
              io.stderr(ja ? `不正な --format 値です: ${next ?? "(未指定)"}\n` : `Invalid --format value: ${next ?? "(missing)"}\n`);
              return 2;
            }
            format = next;
          } else if (arg.startsWith("--format=")) {
            const val = arg.slice("--format=".length);
            if (val !== "text" && val !== "json") {
              io.stderr(ja ? `不正な --format 値です: ${val}\n` : `Invalid --format value: ${val}\n`);
              return 2;
            }
            format = val;
          } else if (arg === "--") {
            positional.push(...rest.slice(i + 1));
            break;
          } else if (arg.startsWith("-")) {
            io.stderr(ja ? `未知のオプションです: ${arg}\n` : `Unknown option: ${arg}\n`);
            return 2;
          } else {
            positional.push(arg);
          }
        }
        const resolved = resolveDefaultInputs(positional, cwd);
        if (!resolved) {
          io.stderr(ja ? "入力ファイルまたはディレクトリを指定するか、jiku.json を配置してください。\n" : "Specify input files or directories, or create jiku.json.\n");
          return 2;
        }
        const res = await formatSpecs(resolved.inputs, { check });
        if (format === "json") {
          io.stdout(
            `${formatToolReportJson({ version: 1, files: res.files, diagnostics: res.diagnostics })}\n`,
          );
        } else {
          for (const d of res.diagnostics) {
            io.stderr(`${formatToolDiagnosticText(d)}\n`);
          }
          if (check) {
            io.stdout(
              ja ? `${res.files} ファイル確認（未整形 ${res.unformatted.length} 件、エラー ${res.errors.length} 件）\n` : `${res.files} files checked (unformatted ${res.unformatted.length}, errors ${res.errors.length})\n`,
            );
          } else {
            io.stdout(
              ja ? `${res.files} ファイル処理（更新 ${res.changed.length} 件、変更なし ${res.unchanged} 件、エラー ${res.errors.length} 件）\n` : `${res.files} files processed (updated ${res.changed.length} unchanged ${res.unchanged}, errors ${res.errors.length})\n`,
            );
          }
        }
        return res.errors.length > 0 || (check && res.unformatted.length > 0)
          ? 1
          : 0;
      }

      case "diff": {
        let gitRange: string | undefined;
        let requireAll = false;
        let enforce = false;
        let format: "text" | "markdown" | "json" | "html" | "test" = "text";
        let outFile: string | undefined;
        let title: string | undefined;
        const positional: string[] = [];
        for (let i = 0; i < rest.length; i += 1) {
          const arg = rest[i]!;
          if (arg === "--policy") {
            enforce = true;
          } else if (arg === "--require-all") {
            requireAll = true;
          } else if (arg === "--git") {
            gitRange = rest[++i];
            if (!gitRange) {
              io.stderr(ja ? "--git にはリビジョン範囲（例: main..HEAD）を指定してください。\n" : "--git requires a revision range (e.g. main..HEAD).\n");
              return 2;
            }
          } else if (arg.startsWith("--git=")) {
            gitRange = arg.slice("--git=".length);
          } else if (arg === "--format") {
            const next = rest[++i];
            if (
              next !== "text" &&
              next !== "markdown" &&
              next !== "json" &&
              next !== "test" &&
              next !== "html"
            ) {
              io.stderr(ja ? `不正な --format 値です: ${next ?? "(未指定)"}\n` : `Invalid --format value: ${next ?? "(missing)"}\n`);
              return 2;
            }
            format = next;
          } else if (arg.startsWith("--format=")) {
            const val = arg.slice("--format=".length);
            if (
              val !== "text" &&
              val !== "markdown" &&
              val !== "json" &&
              val !== "test" &&
              val !== "html"
            ) {
              io.stderr(ja ? `不正な --format 値です: ${val}\n` : `Invalid --format value: ${val}\n`);
              return 2;
            }
            format = val;
          } else if (arg === "-o" || arg === "--out") {
            outFile = rest[++i];
            if (!outFile) {
              io.stderr(ja ? "-o には出力ファイルパスを指定してください。\n" : "-o requires an output file.\n");
              return 2;
            }
          } else if (arg.startsWith("--out=")) {
            outFile = arg.slice("--out=".length);
          } else if (arg === "--title") {
            title = rest[++i];
            if (!title) {
              io.stderr(ja ? "--title にはタイトルを指定してください。\n" : "--title requires a title.\n");
              return 2;
            }
          } else if (arg.startsWith("--title=")) {
            title = arg.slice("--title=".length);
          } else if (arg === "--") {
            positional.push(...rest.slice(i + 1));
            break;
          } else if (arg.startsWith("-")) {
            io.stderr(ja ? `未知のオプションです: ${arg}\n` : `Unknown option: ${arg}\n`);
            return 2;
          } else {
            positional.push(arg);
          }
        }
        if (requireAll && format !== "test") {
          io.stderr(ja ? "--require-all には --format test が必要です。\n" : "--require-all requires --format test.\n");
          return 2;
        }
        const loaded = gitRange
          ? (() => {
              const resolved = resolveDefaultInputs(positional, cwd);
              if (!resolved) {
                throw new Error(
                  ja ? "diff --git の対象ディレクトリまたはファイルを指定するか、jiku.json を配置してください。" : "Specify inputs for diff --git or create jiku.json.",
                );
              }
              return loadGitDiffSources(gitRange, resolved.inputs, cwd);
            })()
          : await (async () => {
              if (positional.length !== 2) {
                return null;
              }
              return loadSpecDiffSources(
                resolve(cwd, positional[0]!),
                resolve(cwd, positional[1]!),
              );
            })();
        if (!loaded) {
          io.stderr(
            ja ? "使い方: jiku diff <before> <after> [--format text|markdown|json|html|test] [-o <file>]\n" : "Usage: jiku diff <before> <after> [--format text|markdown|json|html|test] [-o <file>]\n",
          );
          return 2;
        }
        const diff = diffSpecSources(loaded.before, loaded.after);
        const config = enforce && findJikuConfig(cwd);
        const policy = config ? loadJikuConfig(config).config.reviewPolicy : undefined;
        if (enforce && !policy) {
          io.stderr(ja ? "jiku.json に reviewPolicy を指定してください。\n" : "Set reviewPolicy in jiku.json first.\n");
          return 2;
        }
        const blocked = blockedRules(diff.review, policy ?? {});
        let output: string;
        if (format === "json") {
          output = `${formatSpecDiffJson(diff)}\n`;
        } else if (format === "test") {
          for (const f of requireAll ? [] : untestedFindings(diff)) {
            io.stderr(`${ja ? "テスト未生成" : "No generated test"} · ${f.file} · ${f.blockId ?? "—"} · ${f.reason}\n`);
          }
          output = formatRegressionTests(diff, locale, requireAll);
        } else if (format === "markdown") {
          output = formatSpecDiffMarkdown(diff, locale);
        } else if (format === "html") {
          const subtitle = gitRange
            ? `git ${gitRange}`
            : `${positional[0]} → ${positional[1]}`;
          const built = await buildSpecDiffHtml(
            diff,
            loaded.before,
            loaded.after,
            { title, subtitle },
          );
          output = built.html;
        } else {
          output = formatSpecDiffText(diff, locale);
        }
        if (outFile) {
          const outPath = resolve(cwd, outFile);
          await mkdir(dirname(outPath), { recursive: true });
          await writeFile(outPath, output, "utf8");
          io.stdout(
            `${formatCliMessage("diff_written", locale, {
              format,
              outPath,
              pages: diff.pages.length,
            })}\n`,
          );
        } else {
          io.stdout(output);
        }
        if (blocked.length) {
          io.stderr(`${ja ? "ポリシー違反" : "Blocked by policy"} · ${blocked.join(", ")}\n`);
          return 1;
        }
        return 0;
      }

      case "tbd": {
        let strict = false;
        let format: "text" | "json" = "text";
        const positional: string[] = [];
        for (let i = 0; i < rest.length; i += 1) {
          const arg = rest[i]!;
          if (arg === "--strict") {
            strict = true;
          } else if (arg === "--format") {
            const next = rest[++i];
            if (next !== "text" && next !== "json") {
              io.stderr(ja ? `不正な --format 値です: ${next ?? "(未指定)"}\n` : `Invalid --format value: ${next ?? "(missing)"}\n`);
              return 2;
            }
            format = next;
          } else if (arg.startsWith("--format=")) {
            const val = arg.slice("--format=".length);
            if (val !== "text" && val !== "json") {
              io.stderr(ja ? `不正な --format 値です: ${val}\n` : `Invalid --format value: ${val}\n`);
              return 2;
            }
            format = val;
          } else if (arg.startsWith("-")) {
            io.stderr(ja ? `未知のオプションです: ${arg}\n` : `Unknown option: ${arg}\n`);
            return 2;
          } else {
            positional.push(arg);
          }
        }
        const resolved = resolveDefaultInputs(positional, cwd);
        if (!resolved) {
          io.stderr(ja ? "入力ファイルまたはディレクトリを指定するか、jiku.json を配置してください。\n" : "Specify input files or directories, or create jiku.json.\n");
          return 2;
        }
        const report = await collectProjectTbds(resolved.inputs);
        for (const err of report.errors) io.stderr(ja ? `エラー: ${err}\n` : `Error: ${err}\n`);
        if (format === "json") {
          io.stdout(`${formatTbdReportJson(report)}\n`);
        } else {
          io.stdout(formatTbdReportText(report, locale));
        }
        if (report.errors.length > 0) return 1;
        return strict && report.totalCount > 0 ? 1 : 0;
      }

      case "convert": {
        let outFile: string | undefined;
        const positional: string[] = [];
        for (let i = 0; i < rest.length; i += 1) {
          const arg = rest[i]!;
          if (arg === "-o" || arg === "--out") {
            outFile = rest[++i];
            if (!outFile) {
              io.stderr(ja ? "-o には出力ファイルパスを指定してください。\n" : "-o requires an output file.\n");
              return 2;
            }
          } else if (arg.startsWith("-")) {
            io.stderr(ja ? `未知のオプションです: ${arg}\n` : `Unknown option: ${arg}\n`);
            return 2;
          } else {
            positional.push(arg);
          }
        }
        if (positional.length !== 1) {
          io.stderr(ja ? "使い方: jiku convert <file.jiku|file.json> [-o <output>]\n" : "Usage: jiku convert <file.jiku|file.json> [-o <output>]\n");
          return 2;
        }
        const input = resolve(cwd, positional[0]!);
        if (outFile) {
          await convertSpecFile(input, resolve(cwd, outFile));
        } else {
          io.stdout(await convertSpec(input));
        }
        return 0;
      }

      case "export-cases": {
        const positional: string[] = [];
        for (let i = 0; i < rest.length; i += 1) {
          const arg = rest[i]!;
          if (arg === "--format") {
            const next = rest[++i];
            if (next !== "json") {
              io.stderr(ja ? `不正な --format 値です: ${next ?? "(未指定)"}\n` : `Invalid --format value: ${next ?? "(missing)"}\n`);
              return 2;
            }
          } else if (arg === "--format=json") {
            // Default and only format.
          } else if (arg.startsWith("-")) {
            io.stderr(ja ? `未知のオプションです: ${arg}\n` : `Unknown option: ${arg}\n`);
            return 2;
          } else {
            positional.push(arg);
          }
        }
        const resolved = resolveDefaultInputs(positional, cwd);
        if (!resolved) {
          io.stderr(ja ? "入力ファイルまたはディレクトリを指定するか、jiku.json を配置してください。\n" : "Specify input files or directories, or create jiku.json.\n");
          return 2;
        }
        const bundle = await exportCases(resolved.inputs);
        io.stdout(`${formatTestOracleJson(bundle)}\n`);
        return bundle.diagnostics.some((d) => d.severity === "error") ? 1 : 0;
      }

      case "block": {
        const [sub, fileArg, idArg, sourceArg] = rest;
        if (!sub || !fileArg) {
          io.stderr(ja ? "使い方: jiku block <list|get|set|remove> <file.jiku> [blockId] [blockJson]\n" : "Usage: jiku block <list|get|set|remove> <file.jiku> [blockId] [blockJson]\n");
          return 2;
        }
        const file = resolve(cwd, fileArg);
        if (sub === "list") {
          const outline = await listBlocks(file);
          io.stdout(`${JSON.stringify(outline, null, 2)}\n`);
          return 0;
        }
        if (sub === "get") {
          if (!idArg) {
            io.stderr(ja ? "使い方: jiku block get <file.jiku> <blockId>\n" : "Usage: jiku block get <file.jiku> <blockId>\n");
            return 2;
          }
          const out = await getBlock(file, idArg);
          io.stdout(typeof out === "string" ? out : `${JSON.stringify(out, null, 2)}\n`);
          return 0;
        }
        if (sub === "set") {
          if (!idArg || !sourceArg) {
            io.stderr(ja ? "使い方: jiku block set <file.jiku> <blockId> <blockJson>\n" : "Usage: jiku block set <file.jiku> <blockId> <blockJson>\n");
            return 2;
          }
          await setBlock(file, idArg, { block: JSON.parse(sourceArg) });
          return 0;
        }
        if (sub === "remove") {
          if (!idArg) {
            io.stderr(ja ? "使い方: jiku block remove <file.jiku> <blockId>\n" : "Usage: jiku block remove <file.jiku> <blockId>\n");
            return 2;
          }
          await removeBlock(file, idArg);
          return 0;
        }
        io.stderr(ja ? `未知の block サブコマンドです: ${sub}\n` : `Unknown block command: ${sub}\n`);
        return 2;
      }

      case "init": {
        const review = rest.includes("--review");
        const args = rest.filter(a => a !== "--review");
        if (args.some((a) => a.startsWith("-"))) {
          io.stderr(ja ? `未知のオプションです: ${args.find((a) => a.startsWith("-"))}\n` : `Unknown option: ${args.find((a) => a.startsWith("-"))}\n`);
          return 2;
        }
        const targetDir = resolve(cwd, args[0] ?? ".");
        if (args.length > 1) return 2;
        const files: [string, string][] = [
          ["jiku.json", review ? starter.reviewConfig : starter["jiku.json"]],
          ["specs/SPEC-001.jiku", starter.sample[locale]],
        ];
        if (review) files.push(...Object.entries(starter.reviewFiles));
        const created: string[] = [];
        for (const [path, content] of files) {
          const file = join(targetDir, path);
          await mkdir(dirname(file), { recursive: true });
          try {
            await writeFile(file, content, { flag: "wx" });
            created.push(file);
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
          }
        }
        io.stdout(
          created.length > 0
            ? `${ja ? "初期化しました" : "Initialized"}:\n${created.map((p) => `  - ${p}`).join("\n")}\n`
            : ja ? "すでに初期化済みです（既存ファイルは上書きしませんでした）。\n" : "Already initialized. Existing files were preserved.\n",
        );
        return 0;
      }

      case "import": {
        let kind: "openapi" | "sql" | undefined;
        let outFile: string | undefined;
        let specKey: string | undefined;
        let title: string | undefined;
        const positional: string[] = [];

        const firstArg = rest[0];
        let startIdx = 0;
        if (firstArg === "openapi") {
          kind = "openapi";
          startIdx = 1;
        } else if (firstArg === "sql") {
          kind = "sql";
          startIdx = 1;
        }

        for (let i = startIdx; i < rest.length; i += 1) {
          const arg = rest[i]!;
          if (arg === "-o" || arg === "--out") {
            outFile = rest[++i];
            if (!outFile) {
              io.stderr(ja ? "-o には出力ファイルパスを指定してください。\n" : "-o requires an output file.\n");
              return 2;
            }
          } else if (arg.startsWith("--out=")) {
            outFile = arg.slice("--out=".length);
          } else if (arg === "--spec-key") {
            specKey = rest[++i];
            if (!specKey) {
              io.stderr(ja ? "--spec-key には仕様キーを指定してください。\n" : "--spec-key requires a spec key.\n");
              return 2;
            }
          } else if (arg.startsWith("--spec-key=")) {
            specKey = arg.slice("--spec-key=".length);
          } else if (arg === "--title") {
            title = rest[++i];
            if (!title) {
              io.stderr(ja ? "--title にはタイトルを指定してください。\n" : "--title requires a title.\n");
              return 2;
            }
          } else if (arg.startsWith("--title=")) {
            title = arg.slice("--title=".length);
          } else if (arg === "--") {
            positional.push(...rest.slice(i + 1));
            break;
          } else if (arg.startsWith("-")) {
            io.stderr(ja ? `未知のオプションです: ${arg}\n` : `Unknown option: ${arg}\n`);
            return 2;
          } else {
            positional.push(arg);
          }
        }

        if (positional.length !== 1) {
          io.stderr(
            ja ? "使い方: jiku import [openapi|sql] <file> [--spec-key <KEY>] [--title <title>] [-o <out.jiku>]\n" : "Usage: jiku import [openapi|sql] <file> [--spec-key <KEY>] [--title <title>] [-o <out.jiku>]\n",
          );
          return 2;
        }
        if (specKey !== undefined && !specKeyPattern.test(specKey)) {
          io.stderr(
            ja ? `不正な --spec-key 値です（英字始まりの英数字・ハイフン・下線）: ${specKey}\n` : `Invalid --spec-key (start with a letter and use letters, digits, hyphens or underscores): ${specKey}\n`,
          );
          return 2;
        }
        const inputPath = resolve(cwd, positional[0]!);
        const ext = extname(inputPath).toLowerCase();
        if (!kind) {
          if (ext === ".sql" || ext === ".ddl") kind = "sql";
          else if (ext === ".yaml" || ext === ".yml" || ext === ".json") kind = "openapi";
          else {
            io.stderr(
              ja ? `拡張子「${ext || "(なし)"}」から形式を判別できません。openapi / sql を明示してください。\n` : `Cannot infer format from ${ext || "(none)"}. Specify openapi or sql.\n`,
            );
            return 2;
          }
        }

        const derivedKey = basename(inputPath, ext)
          .replace(/[^A-Za-z0-9_-]+/g, "-")
          .replace(/^[^A-Za-z]+/, "")
          .replace(/-+$/, "")
          .toUpperCase();
        const effectiveSpecKey = specKey ?? (derivedKey || "SPEC-IMPORT");
        const source = await readUtf8File(inputPath);
        const imported =
          kind === "openapi"
            ? importOpenApiToSpec(source, {
                specKey: effectiveSpecKey,
                title,
              })
            : importSqlDdlToSpec(source, {
                specKey: effectiveSpecKey,
                title,
              });

        for (const w of imported.warnings) {
          io.stderr(ja ? `警告: ${w}\n` : `Warning: ${w}\n`);
        }
        if (outFile) {
          const outPath = resolve(cwd, outFile);
          await mkdir(dirname(outPath), { recursive: true });
          await writeFile(outPath, imported.jiku, "utf8");
          io.stdout(
            ja ? `${imported.document.blocks.length} ブロックを ${outPath} に取り込みました（spec_key: ${imported.document.spec_key}）。\n` : `${imported.document.blocks.length} blocks imported into ${outPath} (spec_key: ${imported.document.spec_key}).\n`,
          );
        } else {
          io.stdout(imported.jiku);
        }
        return 0;
      }

      case "export": {
        const [target, ...exportRest] = rest;
        if (target !== "openapi" && target !== "sql") {
          io.stderr(ja ? "使い方: jiku export <openapi|sql> [paths...] [-o <file>] [--format json|yaml] [--dialect postgres|mysql|sqlite]\n" : "Usage: jiku export <openapi|sql> [paths...] [-o <file>] [--format json|yaml] [--dialect postgres|mysql|sqlite]\n");
          return 2;
        }
        let outFile: string | undefined;
        let format: "json" | "yaml" = "json";
        let dialect: SqlDdlDialect = "postgres";
        let title: string | undefined;
        const positional: string[] = [];
        for (let i = 0; i < exportRest.length; i += 1) {
          const arg = exportRest[i]!;
          if (arg === "-o" || arg === "--out") {
            outFile = exportRest[++i];
            if (!outFile) {
              io.stderr(ja ? "-o には出力ファイルパスを指定してください。\n" : "-o requires an output file.\n");
              return 2;
            }
          } else if (arg === "--format") {
            const next = exportRest[++i];
            if (next !== "json" && next !== "yaml") {
              io.stderr(ja ? `不正な --format 値です: ${next ?? "(未指定)"}\n` : `Invalid --format value: ${next ?? "(missing)"}\n`);
              return 2;
            }
            format = next;
          } else if (arg === "--dialect") {
            const next = exportRest[++i];
            if (next !== "postgres" && next !== "mysql" && next !== "sqlite") {
              io.stderr(ja ? `不正な --dialect 値です: ${next ?? "(未指定)"}\n` : `Invalid --dialect value: ${next ?? "(missing)"}\n`);
              return 2;
            }
            dialect = next;
          } else if (arg === "--title") {
            title = exportRest[++i];
          } else if (arg.startsWith("-")) {
            io.stderr(ja ? `未知のオプションです: ${arg}\n` : `Unknown option: ${arg}\n`);
            return 2;
          } else {
            positional.push(arg);
          }
        }
        const resolved = resolveDefaultInputs(positional, cwd);
        if (!resolved) {
          io.stderr(ja ? "入力ファイルまたはディレクトリを指定するか、jiku.json を配置してください。\n" : "Specify input files or directories, or create jiku.json.\n");
          return 2;
        }
        const files = await listJikuInputs(resolved.inputs);
        const docs = await Promise.all(
          files.map(async (f) =>
            parseJikuInput(await readUtf8File(f), { filePath: f }),
          ),
        );
        const output =
          target === "openapi"
            ? exportSpecToOpenApi(docs, { format, title }).text
            : exportSpecToSqlDdl(docs, { dialect }).sql;
        if (outFile) {
          await writeFile(resolve(cwd, outFile), output, "utf8");
        } else {
          io.stdout(output);
        }
        return 0;
      }

      case "drift": {
        let openApiFile: string | undefined;
        let sqlFile: string | undefined;
        let format: "text" | "json" = "text";
        const positional: string[] = [];
        for (let i = 0; i < rest.length; i += 1) {
          const arg = rest[i]!;
          if (arg === "--openapi") {
            openApiFile = rest[++i];
            if (!openApiFile) {
              io.stderr(ja ? "--openapi には OpenAPI ファイルパスを指定してください。\n" : "--openapi requires an OpenAPI path.\n");
              return 2;
            }
          } else if (arg === "--sql") {
            sqlFile = rest[++i];
            if (!sqlFile) {
              io.stderr(ja ? "--sql には SQL DDL ファイルパスを指定してください。\n" : "--sql requires a SQL DDL path.\n");
              return 2;
            }
          } else if (arg === "--format") {
            const next = rest[++i];
            if (next !== "text" && next !== "json") {
              io.stderr(ja ? `不正な --format 値です: ${next ?? "(未指定)"}\n` : `Invalid --format value: ${next ?? "(missing)"}\n`);
              return 2;
            }
            format = next;
          } else if (arg.startsWith("-")) {
            io.stderr(ja ? `未知のオプションです: ${arg}\n` : `Unknown option: ${arg}\n`);
            return 2;
          } else {
            positional.push(arg);
          }
        }
        if (Boolean(openApiFile) === Boolean(sqlFile)) {
          io.stderr(ja ? "使い方: jiku drift <--openapi <file>|--sql <file>> [paths...] [--format text|json]\n" : "Usage: jiku drift <--openapi <file>|--sql <file>> [paths...] [--format text|json]\n");
          return 2;
        }
        const resolved = resolveDefaultInputs(positional, cwd);
        if (!resolved) {
          io.stderr(ja ? "入力ファイルまたはディレクトリを指定するか、jiku.json を配置してください。\n" : "Specify input files or directories, or create jiku.json.\n");
          return 2;
        }
        const files = await listJikuInputs(resolved.inputs);
        const docs = await Promise.all(
          files.map(async (f) =>
            parseJikuInput(await readUtf8File(f), { filePath: f }),
          ),
        );
        const report = openApiFile
          ? detectOpenApiDrift(docs, await readFile(resolve(cwd, openApiFile), "utf8"))
          : detectSqlDdlDrift(docs, await readFile(resolve(cwd, sqlFile!), "utf8"));
        if (format === "json") {
          io.stdout(`${formatDriftReportJson(report)}\n`);
        } else {
          io.stdout(formatDriftReportText(report));
        }
        return report.hasDrift ? 1 : 0;
      }

      case "verify": {
        let format: "text" | "json" = "text";
        let allowTbd = false;
        let certOut: string | undefined;
        const positional: string[] = [];
        for (let i = 0; i < rest.length; i += 1) {
          const arg = rest[i]!;
          if (arg === "--format") {
            const next = rest[++i];
            if (next !== "text" && next !== "json") {
              io.stderr(
                ja
                  ? `不正な --format 値です: ${next ?? "(未指定)"}\n`
                  : `Invalid --format value: ${next ?? "(missing)"}\n`,
              );
              return 2;
            }
            format = next;
          } else if (arg.startsWith("--format=")) {
            const val = arg.slice("--format=".length);
            if (val !== "text" && val !== "json") {
              io.stderr(
                ja
                  ? `不正な --format 値です: ${val}\n`
                  : `Invalid --format value: ${val}\n`,
              );
              return 2;
            }
            format = val;
          } else if (arg === "--certificate") {
            const next = rest[++i];
            if (!next) {
              io.stderr(
                ja
                  ? "--certificate には出力ファイルパスを指定してください。\n"
                  : "--certificate requires an output file path.\n",
              );
              return 2;
            }
            certOut = next;
          } else if (arg.startsWith("--certificate=")) {
            const val = arg.slice("--certificate=".length);
            if (!val) {
              io.stderr(
                ja
                  ? "--certificate には出力ファイルパスを指定してください。\n"
                  : "--certificate requires an output file path.\n",
              );
              return 2;
            }
            certOut = val;
          } else if (arg === "--allow-tbd") {
            allowTbd = true;
          } else if (arg === "--") {
            positional.push(...rest.slice(i + 1));
            break;
          } else if (arg.startsWith("-")) {
            io.stderr(
              ja ? `未知のオプションです: ${arg}\n` : `Unknown option: ${arg}\n`,
            );
            return 2;
          } else {
            positional.push(arg);
          }
        }
        const resolved = resolveDefaultInputs(positional, cwd);
        if (!resolved) {
          io.stderr(`${formatCliMessage("missing_inputs", locale)}\n`);
          return 2;
        }
        const files = await listJikuInputs(resolved.inputs);
        if (files.length === 0) {
          io.stderr(
            ja
              ? "検証対象の .jiku または Markdown 埋め込みファイルが見つかりません。\n"
              : "No .jiku or embedded-jiku Markdown files found.\n",
          );
          return 1;
        }
        const loaded: Array<{ file: string; source: string }> = [];
        for (const file of files) {
          loaded.push({ file, source: await readUtf8File(file) });
        }
        const certs: VerificationCertificate[] =
          loaded.length === 1
            ? [
                verifySpecCertificate(loaded[0]!.source, {
                  filename: loaded[0]!.file,
                  allowTbd,
                }),
              ]
            : verifySpecProjectCertificates(
                loaded.map((l) => ({ source: l.source, filename: l.file })),
                { allowTbd },
              );
        const entries: Array<{
          file: string;
          certificate: VerificationCertificate;
        }> = loaded.map((l, idx) => ({ file: l.file, certificate: certs[idx]! }));
        const anyFailed = entries.some((e) => e.certificate.verdict === "failed");
        const allComplete = entries.every((e) => e.certificate.complete);
        const overallVerdict: "verified" | "failed" | "incomplete" = anyFailed
          ? "failed"
          : !allComplete
            ? "incomplete"
            : "verified";
        const payloadObj =
          entries.length === 1
            ? entries[0]!.certificate
            : {
                certificate_version: 1,
                verdict: overallVerdict,
                complete: allComplete,
                files: entries,
              };
        const jsonPayload = JSON.stringify(payloadObj, null, 2);

        if (certOut) {
          const outPath = resolve(cwd, certOut);
          await mkdir(dirname(outPath), { recursive: true });
          await writeFile(outPath, `${jsonPayload}\n`, "utf8");
        }

        if (format === "json") {
          io.stdout(`${jsonPayload}\n`);
        } else {
          for (const entry of entries) {
            const c = entry.certificate;
            const key = c.spec_key ?? "-";
            const status = c.verdict.toUpperCase();
            io.stdout(
              ja
                ? `${entry.file} [${status}] spec=${key} complete=${c.complete} 判定表=${c.decision_tables.length} 状態機械=${c.state_machines.length} クロスブロック違反=${c.cross_block_findings} cert=${c.certificate_sha256.slice(0, 12)}\n`
                : `${entry.file} [${status}] spec=${key} complete=${c.complete} decision_tables=${c.decision_tables.length} state_machines=${c.state_machines.length} cross_block_findings=${c.cross_block_findings} cert=${c.certificate_sha256.slice(0, 12)}\n`,
            );
            if (c.unchecked.length > 0) {
              io.stdout(
                ja
                  ? `  未検証: ${c.unchecked.join(", ")}\n`
                  : `  unchecked: ${c.unchecked.join(", ")}\n`,
              );
            }
          }
          if (certOut) {
            io.stdout(
              ja
                ? `検証証明書を ${certOut} に出力しました。\n`
                : `Wrote verification certificate to ${certOut}\n`,
            );
          }
          io.stdout(
            ja
              ? `形式検証完了: ${entries.length} ファイル、総合判定=${overallVerdict}、完全性=${allComplete}\n`
              : `Verified ${entries.length} file(s): verdict=${overallVerdict}, complete=${allComplete}\n`,
          );
        }
        return overallVerdict === "verified" ? 0 : 1;
      }

      case "lsp": {
        runLanguageServer();
        return 0;
      }

      case "mcp": {
        await runMcpServer({ version: packageJson.version });
        return 0;
      }

      case "studio": {
        let port = 4310;
        let noOpen = false;
        let targetDir: string | undefined;
        for (let i = 0; i < rest.length; i += 1) {
          const arg = rest[i]!;
          if (arg === "--port" || arg === "-p") {
            const val = rest[++i];
            const parsed = val !== undefined ? Number(val) : Number.NaN;
            if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
              io.stderr(
                ja
                  ? `不正な --port 値です: ${val ?? "(未指定)"}（0〜65535 の整数）\n`
                  : `Invalid --port value: ${val ?? "(missing)"} (expected integer 0-65535)\n`,
              );
              return 2;
            }
            port = parsed;
          } else if (arg.startsWith("--port=")) {
            const val = arg.slice("--port=".length);
            const parsed = Number(val);
            if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
              io.stderr(
                ja
                  ? `不正な --port 値です: ${val}（0〜65535 の整数）\n`
                  : `Invalid --port value: ${val} (expected integer 0-65535)\n`,
              );
              return 2;
            }
            port = parsed;
          } else if (arg === "--no-open") {
            noOpen = true;
          } else if (arg.startsWith("-")) {
            io.stderr(
              ja ? `不明なオプションです: ${arg}\n` : `Unknown option: ${arg}\n`,
            );
            return 2;
          } else if (!targetDir) {
            targetDir = arg;
          } else {
            io.stderr(
              ja
                ? "jiku studio には 1 つのワークスペースディレクトリのみ指定できます。\n"
                : "jiku studio accepts at most one workspace directory.\n",
            );
            return 2;
          }
        }
        const rootDir = resolve(cwd, targetDir ?? ".");
        const handle = await startStudioServer({ rootDir, port, locale, noOpen });
        io.stdout(
          ja
            ? `Jiku Studio 起動中: ${handle.url}\n  ワークスペース: ${handle.rootDir} (${handle.filesCount} 件の仕様ファイル)\n  Ctrl+C で終了します。\n`
            : `Jiku Studio running at ${handle.url}\n  Workspace: ${handle.rootDir} (${handle.filesCount} spec file(s))\n  Press Ctrl+C to stop.\n`,
        );
        await new Promise<void>((resolveWait) => {
          const shutdown = () => {
            process.off("SIGINT", shutdown);
            process.off("SIGTERM", shutdown);
            void handle.close().then(resolveWait);
          };
          process.on("SIGINT", shutdown);
          process.on("SIGTERM", shutdown);
        });
        return 0;
      }

      default:
        io.stderr(`${formatCliMessage("unknown_command", locale, { command })}\n`);
        return 2;
    }
  } catch (error) {
    io.stderr(`${formatCliMessage("runtime_error", locale, { message: errorMessage(error) })}\n`);
    return 1;
  }
}

function isDirectEntry(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolve(entry));
  } catch {
    return fileURLToPath(import.meta.url) === resolve(entry);
  }
}

if (isDirectEntry()) {
  const code = await runCli(process.argv.slice(2));
  // Let Node flush buffered CLI and MCP replies before closing stdout.
  process.exitCode = code;
}
