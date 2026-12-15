#!/usr/bin/env bun
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import {
  exportSpecToOpenApi,
  exportSpecToSqlDdl,
  type SqlDdlDialect,
} from "@jiku-lang/jiku/exporters";
import {
  importMarkdownToSpec,
  importOpenApiToSpec,
  importSqlDdlToSpec,
} from "@jiku-lang/jiku/importers";
import { parseJikuInput } from "@jiku-lang/jiku/spec-blocks";
import { specKeyPattern } from "@jiku-lang/jiku/spec-uri";
import packageJson from "../package.json";
import { buildSpecDiffHtml } from "./diff-report";
import { writePlaygroundFile } from "./playground";
import { renderFile } from "./render";
import { buildSpecSite } from "./site";
import { getBlock, listBlocks, removeBlock, setBlock } from "./tools/block";
import { checkCodeReferences } from "./tools/code-refs";
import {
  findJikuConfig,
  JIKU_CONFIG_FILENAME,
  loadJikuConfig,
} from "./tools/config";
import { convertSpec, convertSpecFile } from "./tools/convert";
import {
  formatToolDiagnosticText,
  formatToolReportJson,
} from "./tools/diagnostics";
import {
  diffSpecSources,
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

const HELP_TEXT = `jiku ${packageJson.version} — Jiku 仕様言語 統合 CLI

使い方:
  jiku <command> [options] [args...]

コマンド:
  lint [--partial] [--check-code-refs] [--format text|json] [paths...]  仕様ページの検証・参照検査・設計品質 lint
  fmt [--check] [--format text|json] [paths...]                         Layer 2 正規形への整形（--check で差分検証）
  diff <before> <after> [--format text|markdown|json|html] [-o <file>]  ファイル／ディレクトリ間の意味・行動・ビジュアル差分
  diff --git <base>..<head> [paths...] [--format ...] [-o <file>]       Git リビジョン間の意味・行動・ビジュアル差分
  tbd [--strict] [--format text|json] [paths...]                        未確定の ? リテラルと未決質問の一覧（--strict で CI ゲート）
  import [markdown|openapi|sql] <file> [--spec-key <KEY>] [-o <file>]   Markdown（埋め込み jiku 含む）/ OpenAPI / SQL DDL から取り込み
  export <openapi|sql> [paths...] [-o <file>] [--format json|yaml]      OpenAPI 3.1 / SQL DDL 契約エクスポート
  drift <--openapi <file>|--sql <file>> [paths...] [--format text|json] 外部 OpenAPI / SQL DDL との契約ドリフト検出
  build [paths...] [--out <dir>] [--title <title>]                      複数ページの静的ドキュメントサイト生成
  playground [-o <file>] [--title <title>]                              オフライン動作する単体ブラウザ Playground HTML を生成
  render <in.jiku> <out.html> [--show-source]                           単体 HTML 出力
  convert <file.jiku|file.json> [-o <out>]                              .jiku ⇔ SpecDocument JSON 変換
  export-cases [--format json] [paths...]                               実装テスト用テストオラクル JSON 抽出
  block <list|get|set|remove> ...                                       ブロック単位の参照・更新・削除
  init [dir]                                                            jiku.json と雛形仕様ページを生成
  lsp                                                                   Language Server Protocol サーバー起動

共通オプション:
  -h, --help      このヘルプを表示して終了（終了ステータス 0）
  -v, --version   バージョンを表示して終了（終了ステータス 0）
`;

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
  const [command, ...rest] = argv;

  if (!command || command === "-h" || command === "--help" || command === "help") {
    if (!command) {
      io.stderr(`${HELP_TEXT}`);
      return 2;
    }
    io.stdout(HELP_TEXT);
    return 0;
  }
  if (command === "-v" || command === "--version") {
    io.stdout(`jiku ${packageJson.version}\n`);
    return 0;
  }

  try {
    switch (command) {
      case "lint": {
        let partial = false;
        let checkCodeRefsFlag: boolean | undefined;
        let codeRootFlag: string | undefined;
        let format: "text" | "json" = "text";
        const positional: string[] = [];
        for (let i = 0; i < rest.length; i += 1) {
          const arg = rest[i]!;
          if (arg === "--partial") {
            partial = true;
          } else if (arg === "--check-code-refs") {
            checkCodeRefsFlag = true;
          } else if (arg === "--code-root") {
            codeRootFlag = rest[++i];
            if (!codeRootFlag) {
              io.stderr("--code-root にはディレクトリを指定してください。\n");
              return 2;
            }
          } else if (arg.startsWith("--code-root=")) {
            codeRootFlag = arg.slice("--code-root=".length);
          } else if (arg === "--format") {
            const next = rest[++i];
            if (next !== "text" && next !== "json") {
              io.stderr(`不正な --format 値です: ${next ?? "(未指定)"}\n`);
              return 2;
            }
            format = next;
          } else if (arg.startsWith("--format=")) {
            const val = arg.slice("--format=".length);
            if (val !== "text" && val !== "json") {
              io.stderr(`不正な --format 値です: ${val}\n`);
              return 2;
            }
            format = val;
          } else if (arg === "--") {
            positional.push(...rest.slice(i + 1));
            break;
          } else if (arg.startsWith("-")) {
            io.stderr(`未知のオプションです: ${arg}\n`);
            return 2;
          } else {
            positional.push(arg);
          }
        }
        const resolved = resolveDefaultInputs(positional, cwd);
        if (!resolved) {
          io.stderr("入力ファイルまたはディレクトリを指定するか、jiku.json を配置してください。\n");
          return 2;
        }
        const res = await lintSpecs(resolved.inputs, { partial });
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
        if (format === "json") {
          io.stdout(
            `${formatToolReportJson({ version: 1, files: res.files, diagnostics })}\n`,
          );
        } else {
          for (const d of diagnostics) {
            io.stderr(`${formatToolDiagnosticText(d)}\n`);
          }
          io.stdout(
            `${res.files} ファイル、エラー ${errors.length} 件、警告 ${warnings.length} 件\n`,
          );
        }
        return errors.length > 0 ? 1 : 0;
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
              io.stderr(`不正な --format 値です: ${next ?? "(未指定)"}\n`);
              return 2;
            }
            format = next;
          } else if (arg.startsWith("--format=")) {
            const val = arg.slice("--format=".length);
            if (val !== "text" && val !== "json") {
              io.stderr(`不正な --format 値です: ${val}\n`);
              return 2;
            }
            format = val;
          } else if (arg === "--") {
            positional.push(...rest.slice(i + 1));
            break;
          } else if (arg.startsWith("-")) {
            io.stderr(`未知のオプションです: ${arg}\n`);
            return 2;
          } else {
            positional.push(arg);
          }
        }
        const resolved = resolveDefaultInputs(positional, cwd);
        if (!resolved) {
          io.stderr("入力ファイルまたはディレクトリを指定するか、jiku.json を配置してください。\n");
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
              `${res.files} ファイル確認（未整形 ${res.unformatted.length} 件、エラー ${res.errors.length} 件）\n`,
            );
          } else {
            io.stdout(
              `${res.files} ファイル処理（更新 ${res.changed.length} 件、変更なし ${res.unchanged} 件、エラー ${res.errors.length} 件）\n`,
            );
          }
        }
        return res.errors.length > 0 || (check && res.unformatted.length > 0)
          ? 1
          : 0;
      }

      case "diff": {
        let gitRange: string | undefined;
        let format: "text" | "markdown" | "json" | "html" = "text";
        let outFile: string | undefined;
        let title: string | undefined;
        const positional: string[] = [];
        for (let i = 0; i < rest.length; i += 1) {
          const arg = rest[i]!;
          if (arg === "--git") {
            gitRange = rest[++i];
            if (!gitRange) {
              io.stderr("--git にはリビジョン範囲（例: main..HEAD）を指定してください。\n");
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
              next !== "html"
            ) {
              io.stderr(`不正な --format 値です: ${next ?? "(未指定)"}\n`);
              return 2;
            }
            format = next;
          } else if (arg.startsWith("--format=")) {
            const val = arg.slice("--format=".length);
            if (
              val !== "text" &&
              val !== "markdown" &&
              val !== "json" &&
              val !== "html"
            ) {
              io.stderr(`不正な --format 値です: ${val}\n`);
              return 2;
            }
            format = val;
          } else if (arg === "-o" || arg === "--out") {
            outFile = rest[++i];
            if (!outFile) {
              io.stderr("-o には出力ファイルパスを指定してください。\n");
              return 2;
            }
          } else if (arg.startsWith("--out=")) {
            outFile = arg.slice("--out=".length);
          } else if (arg === "--title") {
            title = rest[++i];
            if (!title) {
              io.stderr("--title にはタイトルを指定してください。\n");
              return 2;
            }
          } else if (arg.startsWith("--title=")) {
            title = arg.slice("--title=".length);
          } else if (arg === "--") {
            positional.push(...rest.slice(i + 1));
            break;
          } else if (arg.startsWith("-")) {
            io.stderr(`未知のオプションです: ${arg}\n`);
            return 2;
          } else {
            positional.push(arg);
          }
        }
        const loaded = gitRange
          ? (() => {
              const resolved = resolveDefaultInputs(positional, cwd);
              if (!resolved) {
                throw new Error(
                  "diff --git の対象ディレクトリまたはファイルを指定するか、jiku.json を配置してください。",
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
            "使い方: jiku diff <before> <after> [--format text|markdown|json|html] [-o <file>]\n",
          );
          return 2;
        }
        const diff = diffSpecSources(loaded.before, loaded.after);
        let output: string;
        if (format === "json") {
          output = `${formatSpecDiffJson(diff)}\n`;
        } else if (format === "markdown") {
          output = formatSpecDiffMarkdown(diff);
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
          output = formatSpecDiffText(diff);
        }
        if (outFile) {
          const outPath = resolve(cwd, outFile);
          await mkdir(dirname(outPath), { recursive: true });
          await writeFile(outPath, output, "utf8");
          io.stdout(
            `差分レポート（${format}）を ${outPath} に出力しました（変更ページ ${diff.pages.length} 件）。\n`,
          );
        } else {
          io.stdout(output);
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
              io.stderr(`不正な --format 値です: ${next ?? "(未指定)"}\n`);
              return 2;
            }
            format = next;
          } else if (arg.startsWith("--format=")) {
            const val = arg.slice("--format=".length);
            if (val !== "text" && val !== "json") {
              io.stderr(`不正な --format 値です: ${val}\n`);
              return 2;
            }
            format = val;
          } else if (arg.startsWith("-")) {
            io.stderr(`未知のオプションです: ${arg}\n`);
            return 2;
          } else {
            positional.push(arg);
          }
        }
        const resolved = resolveDefaultInputs(positional, cwd);
        if (!resolved) {
          io.stderr("入力ファイルまたはディレクトリを指定するか、jiku.json を配置してください。\n");
          return 2;
        }
        const report = await collectProjectTbds(resolved.inputs);
        for (const err of report.errors) io.stderr(`エラー: ${err}\n`);
        if (format === "json") {
          io.stdout(`${formatTbdReportJson(report)}\n`);
        } else {
          io.stdout(formatTbdReportText(report));
        }
        if (report.errors.length > 0) return 1;
        return strict && report.totalCount > 0 ? 1 : 0;
      }

      case "build": {
        let outDir: string | undefined;
        let title: string | undefined;
        let showSource = false;
        const positional: string[] = [];
        for (let i = 0; i < rest.length; i += 1) {
          const arg = rest[i]!;
          if (arg === "--out" || arg === "-o") {
            outDir = rest[++i];
            if (!outDir) {
              io.stderr("--out には出力ディレクトリを指定してください。\n");
              return 2;
            }
          } else if (arg.startsWith("--out=")) {
            outDir = arg.slice("--out=".length);
          } else if (arg === "--title") {
            title = rest[++i];
            if (!title) {
              io.stderr("--title にはサイト名を指定してください。\n");
              return 2;
            }
          } else if (arg.startsWith("--title=")) {
            title = arg.slice("--title=".length);
          } else if (arg === "--show-source") {
            showSource = true;
          } else if (arg.startsWith("-")) {
            io.stderr(`未知のオプションです: ${arg}\n`);
            return 2;
          } else {
            positional.push(arg);
          }
        }
        const resolved = resolveDefaultInputs(positional, cwd);
        if (!resolved) {
          io.stderr("入力ファイルまたはディレクトリを指定するか、jiku.json を配置してください。\n");
          return 2;
        }
        const targetOutDir = outDir
          ? resolve(cwd, outDir)
          : resolved.outDir ?? resolve(cwd, "dist");
        const built = await buildSpecSite(resolved.inputs, targetOutDir, {
          title,
          showSource,
        });
        io.stdout(
          `${built.pages.length} ページを ${built.outDir} にビルドしました（index: ${built.indexHtml}）。\n`,
        );
        return 0;
      }

      case "render": {
        let showSource = false;
        let diagramTonePrefix: string | undefined;
        const positional: string[] = [];
        for (let i = 0; i < rest.length; i += 1) {
          const arg = rest[i]!;
          if (arg === "--show-source") {
            showSource = true;
          } else if (arg === "--tone-prefix") {
            diagramTonePrefix = rest[++i];
            if (!diagramTonePrefix) {
              io.stderr("--tone-prefix には接頭辞を指定してください。\n");
              return 2;
            }
          } else if (arg.startsWith("--tone-prefix=")) {
            diagramTonePrefix = arg.slice("--tone-prefix=".length);
          } else if (arg.startsWith("-")) {
            io.stderr(`未知のオプションです: ${arg}\n`);
            return 2;
          } else {
            positional.push(arg);
          }
        }
        if (positional.length !== 2) {
          io.stderr("使い方: jiku render <input.jiku> <output.html> [--show-source] [--tone-prefix <prefix>]\n");
          return 2;
        }
        await renderFile(resolve(cwd, positional[0]!), resolve(cwd, positional[1]!), {
          showSource,
          diagramTonePrefix,
        });
        return 0;
      }

      case "convert": {
        let outFile: string | undefined;
        const positional: string[] = [];
        for (let i = 0; i < rest.length; i += 1) {
          const arg = rest[i]!;
          if (arg === "-o" || arg === "--out") {
            outFile = rest[++i];
            if (!outFile) {
              io.stderr("-o には出力ファイルパスを指定してください。\n");
              return 2;
            }
          } else if (arg.startsWith("-")) {
            io.stderr(`未知のオプションです: ${arg}\n`);
            return 2;
          } else {
            positional.push(arg);
          }
        }
        if (positional.length !== 1) {
          io.stderr("使い方: jiku convert <file.jiku|file.json> [-o <output>]\n");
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
              io.stderr(`不正な --format 値です: ${next ?? "(未指定)"}\n`);
              return 2;
            }
          } else if (arg === "--format=json") {
            // Default and only format.
          } else if (arg.startsWith("-")) {
            io.stderr(`未知のオプションです: ${arg}\n`);
            return 2;
          } else {
            positional.push(arg);
          }
        }
        const resolved = resolveDefaultInputs(positional, cwd);
        if (!resolved) {
          io.stderr("入力ファイルまたはディレクトリを指定するか、jiku.json を配置してください。\n");
          return 2;
        }
        const bundle = await exportCases(resolved.inputs);
        io.stdout(`${formatTestOracleJson(bundle)}\n`);
        return bundle.diagnostics.some((d) => d.severity === "error") ? 1 : 0;
      }

      case "block": {
        const [sub, fileArg, idArg, sourceArg] = rest;
        if (!sub || !fileArg) {
          io.stderr("使い方: jiku block <list|get|set|remove> <file.jiku> [blockId] [blockJiku]\n");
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
            io.stderr("使い方: jiku block get <file.jiku> <blockId>\n");
            return 2;
          }
          const out = await getBlock(file, idArg);
          io.stdout(typeof out === "string" ? out : `${JSON.stringify(out, null, 2)}\n`);
          return 0;
        }
        if (sub === "set") {
          if (!idArg || !sourceArg) {
            io.stderr("使い方: jiku block set <file.jiku> <blockId> <blockJiku>\n");
            return 2;
          }
          await setBlock(file, idArg, { body: sourceArg });
          return 0;
        }
        if (sub === "remove") {
          if (!idArg) {
            io.stderr("使い方: jiku block remove <file.jiku> <blockId>\n");
            return 2;
          }
          await removeBlock(file, idArg);
          return 0;
        }
        io.stderr(`未知の block サブコマンドです: ${sub}\n`);
        return 2;
      }

      case "init": {
        if (rest.some((a) => a.startsWith("-"))) {
          io.stderr(`未知のオプションです: ${rest.find((a) => a.startsWith("-"))}\n`);
          return 2;
        }
        const targetDir = resolve(cwd, rest[0] ?? ".");
        const specsDir = join(targetDir, "specs");
        const configPath = join(targetDir, JIKU_CONFIG_FILENAME);
        const samplePath = join(specsDir, "SPEC-001.jiku");
        await mkdir(specsDir, { recursive: true });
        const created: string[] = [];
        if (!existsSync(configPath)) {
          await writeFile(
            configPath,
            `${JSON.stringify({ inputs: ["./specs"], outDir: "./dist" }, null, 2)}\n`,
            "utf8",
          );
          created.push(configPath);
        }
        if (!existsSync(samplePath)) {
          await writeFile(
            samplePath,
            `[spec SPEC-001] "サンプル仕様"
version = 1
doc_status = draft

[[markdown #overview]] "概要"
body = """markdown
Jiku 仕様プロジェクトの最初のページです。
"""

[[decision_table #rules]] "判定ルール例"
hit_policy = unique
condition_domains."会員区分" = ["有料", "無料"]
| "会員区分" => "送料" |
| --- => --- |
| "有料" => "無料" |
| "無料" => "550円" |
`,
            "utf8",
          );
          created.push(samplePath);
        }
        io.stdout(
          created.length > 0
            ? `初期化しました:\n${created.map((p) => `  - ${p}`).join("\n")}\n`
            : "すでに初期化済みです（既存ファイルは上書きしませんでした）。\n",
        );
        return 0;
      }

      case "import": {
        let kind: "markdown" | "openapi" | "sql" | undefined;
        let outFile: string | undefined;
        let specKey: string | undefined;
        let title: string | undefined;
        let extractJikuBlocks = true;
        const positional: string[] = [];

        const firstArg = rest[0];
        let startIdx = 0;
        if (firstArg === "markdown" || firstArg === "md") {
          kind = "markdown";
          startIdx = 1;
        } else if (firstArg === "openapi") {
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
              io.stderr("-o には出力ファイルパスを指定してください。\n");
              return 2;
            }
          } else if (arg.startsWith("--out=")) {
            outFile = arg.slice("--out=".length);
          } else if (arg === "--spec-key") {
            specKey = rest[++i];
            if (!specKey) {
              io.stderr("--spec-key には仕様キーを指定してください。\n");
              return 2;
            }
          } else if (arg.startsWith("--spec-key=")) {
            specKey = arg.slice("--spec-key=".length);
          } else if (arg === "--title") {
            title = rest[++i];
            if (!title) {
              io.stderr("--title にはタイトルを指定してください。\n");
              return 2;
            }
          } else if (arg.startsWith("--title=")) {
            title = arg.slice("--title=".length);
          } else if (arg === "--extract-jiku-blocks") {
            extractJikuBlocks = true;
          } else if (arg === "--no-extract-jiku-blocks") {
            extractJikuBlocks = false;
          } else if (arg === "--") {
            positional.push(...rest.slice(i + 1));
            break;
          } else if (arg.startsWith("-")) {
            io.stderr(`未知のオプションです: ${arg}\n`);
            return 2;
          } else {
            positional.push(arg);
          }
        }

        if (positional.length !== 1) {
          io.stderr(
            "使い方: jiku import [markdown|openapi|sql] <file> [--spec-key <KEY>] [--title <title>] [--no-extract-jiku-blocks] [-o <out.jiku>]\n",
          );
          return 2;
        }
        if (specKey !== undefined && !specKeyPattern.test(specKey)) {
          io.stderr(
            `不正な --spec-key 値です（英字始まりの英数字・ハイフン・下線）: ${specKey}\n`,
          );
          return 2;
        }
        const inputPath = resolve(cwd, positional[0]!);
        const ext = extname(inputPath).toLowerCase();
        if (!kind) {
          if (ext === ".md" || ext === ".markdown") kind = "markdown";
          else if (ext === ".sql" || ext === ".ddl") kind = "sql";
          else if (ext === ".yaml" || ext === ".yml" || ext === ".json") kind = "openapi";
          else {
            io.stderr(
              `拡張子「${ext || "(なし)"}」から形式を判別できません。markdown / openapi / sql を明示してください。\n`,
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
          kind === "markdown"
            ? importMarkdownToSpec(source, {
                specKey: effectiveSpecKey,
                title,
                extractJikuBlocks,
              })
            : kind === "openapi"
              ? importOpenApiToSpec(source, {
                  specKey: effectiveSpecKey,
                  title,
                })
              : importSqlDdlToSpec(source, {
                  specKey: effectiveSpecKey,
                  title,
                });

        for (const w of imported.warnings) {
          io.stderr(`警告: ${w}\n`);
        }
        if (outFile) {
          const outPath = resolve(cwd, outFile);
          await mkdir(dirname(outPath), { recursive: true });
          await writeFile(outPath, imported.jiku, "utf8");
          io.stdout(
            `${imported.document.blocks.length} ブロックを ${outPath} に取り込みました（spec_key: ${imported.document.spec_key}）。\n`,
          );
        } else {
          io.stdout(imported.jiku);
        }
        return 0;
      }

      case "export": {
        const [target, ...exportRest] = rest;
        if (target !== "openapi" && target !== "sql") {
          io.stderr("使い方: jiku export <openapi|sql> [paths...] [-o <file>] [--format json|yaml] [--dialect postgres|mysql|sqlite]\n");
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
              io.stderr("-o には出力ファイルパスを指定してください。\n");
              return 2;
            }
          } else if (arg === "--format") {
            const next = exportRest[++i];
            if (next !== "json" && next !== "yaml") {
              io.stderr(`不正な --format 値です: ${next ?? "(未指定)"}\n`);
              return 2;
            }
            format = next;
          } else if (arg === "--dialect") {
            const next = exportRest[++i];
            if (next !== "postgres" && next !== "mysql" && next !== "sqlite") {
              io.stderr(`不正な --dialect 値です: ${next ?? "(未指定)"}\n`);
              return 2;
            }
            dialect = next;
          } else if (arg === "--title") {
            title = exportRest[++i];
          } else if (arg.startsWith("-")) {
            io.stderr(`未知のオプションです: ${arg}\n`);
            return 2;
          } else {
            positional.push(arg);
          }
        }
        const resolved = resolveDefaultInputs(positional, cwd);
        if (!resolved) {
          io.stderr("入力ファイルまたはディレクトリを指定するか、jiku.json を配置してください。\n");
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
              io.stderr("--openapi には OpenAPI ファイルパスを指定してください。\n");
              return 2;
            }
          } else if (arg === "--sql") {
            sqlFile = rest[++i];
            if (!sqlFile) {
              io.stderr("--sql には SQL DDL ファイルパスを指定してください。\n");
              return 2;
            }
          } else if (arg === "--format") {
            const next = rest[++i];
            if (next !== "text" && next !== "json") {
              io.stderr(`不正な --format 値です: ${next ?? "(未指定)"}\n`);
              return 2;
            }
            format = next;
          } else if (arg.startsWith("-")) {
            io.stderr(`未知のオプションです: ${arg}\n`);
            return 2;
          } else {
            positional.push(arg);
          }
        }
        if (Boolean(openApiFile) === Boolean(sqlFile)) {
          io.stderr("使い方: jiku drift <--openapi <file>|--sql <file>> [paths...] [--format text|json]\n");
          return 2;
        }
        const resolved = resolveDefaultInputs(positional, cwd);
        if (!resolved) {
          io.stderr("入力ファイルまたはディレクトリを指定するか、jiku.json を配置してください。\n");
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

      case "playground": {
        let outFile = "jiku-playground.html";
        let title: string | undefined;
        for (let i = 0; i < rest.length; i += 1) {
          const arg = rest[i]!;
          if (arg === "-o" || arg === "--out") {
            const next = rest[++i];
            if (!next) {
              io.stderr("-o には出力ファイルパスを指定してください。\n");
              return 2;
            }
            outFile = next;
          } else if (arg === "--title") {
            title = rest[++i];
            if (!title) {
              io.stderr("--title にはタイトルを指定してください。\n");
              return 2;
            }
          } else if (arg.startsWith("-")) {
            io.stderr(`未知のオプションです: ${arg}\n`);
            return 2;
          } else {
            outFile = arg;
          }
        }
        const built = await writePlaygroundFile(resolve(cwd, outFile), { title });
        io.stdout(
          `Playground を生成しました: ${built.outFile} (${built.bundleBytes} bytes)\n`,
        );
        return 0;
      }

      case "lsp": {
        runLanguageServer();
        return 0;
      }

      default:
        io.stderr(`未知のコマンドです: ${command}\n`);
        return 2;
    }
  } catch (error) {
    io.stderr(`エラー: ${errorMessage(error)}\n`);
    return 1;
  }
}

if (import.meta.main) {
  const code = await runCli(process.argv.slice(2));
  process.exit(code);
}
