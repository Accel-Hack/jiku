import { validatePolicy } from "./review-policy.mjs";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";

export const JIKU_CONFIG_FILENAME = "jiku.json";

/**
 * Thin, explicit, non-recursive project manifest (rationale.md §2.7).
 *
 * `inputs` lists `.jiku` files or directories explicitly; directory entries are
 * expanded non-recursively following tooling.md §4.1.
 */
export type ReviewPolicy = Partial<Record<
  "failOnBreaking" | "failOnEscalation" | "failOnProtectionChange" |
  "failOnConditionChange" | "requireComparable", boolean
>>;

export type JikuProjectConfig = {
  reviewPolicy?: ReviewPolicy;
  inputs: string[];
  outDir?: string;
  codeRoot?: string;
  checkCodeRefs?: boolean;
  packs?: string[];
};

export type LoadedJikuConfig = {
  configPath: string;
  configDir: string;
  config: JikuProjectConfig;
  resolvedInputs: string[];
  resolvedOutDir?: string;
  resolvedCodeRoot?: string;
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

const allowedKeys = new Set([
  "$schema",
  "reviewPolicy",
  "inputs",
  "outDir",
  "codeRoot",
  "checkCodeRefs",
  "packs",
]);

function validateConfigObject(
  raw: unknown,
  configPath: string,
): JikuProjectConfig {
  if (!isPlainObject(raw)) {
    throw new Error(`${configPath}: jiku.json は JSON オブジェクトで指定してください。`);
  }
  for (const key of Object.keys(raw)) {
    if (!allowedKeys.has(key)) {
      throw new Error(`${configPath}: 未知のキー "${key}" は指定できません。`);
    }
  }
  if (!Array.isArray(raw.inputs) || raw.inputs.length === 0) {
    throw new Error(`${configPath}: "inputs" は 1 件以上の文字列配列で指定してください。`);
  }
  const inputs: string[] = [];
  for (const item of raw.inputs) {
    if (typeof item !== "string" || item.trim().length === 0) {
      throw new Error(`${configPath}: "inputs" の要素は空でない文字列で指定してください。`);
    }
    if (item.includes("*") || item.includes("?")) {
      throw new Error(
        `${configPath}: "inputs" にグロブパターン（"${item}"）は使用できません。ファイルまたはディレクトリを明示してください。`,
      );
    }
    inputs.push(item);
  }
  const out: JikuProjectConfig = { inputs };
  if (raw.reviewPolicy !== undefined) out.reviewPolicy = validatePolicy(raw.reviewPolicy);
  if (raw.outDir !== undefined) {
    if (typeof raw.outDir !== "string" || raw.outDir.trim().length === 0) {
      throw new Error(`${configPath}: "outDir" は空でない文字列で指定してください。`);
    }
    out.outDir = raw.outDir;
  }
  if (raw.codeRoot !== undefined) {
    if (typeof raw.codeRoot !== "string" || raw.codeRoot.trim().length === 0) {
      throw new Error(`${configPath}: "codeRoot" は空でない文字列で指定してください。`);
    }
    out.codeRoot = raw.codeRoot;
  }
  if (raw.checkCodeRefs !== undefined) {
    if (typeof raw.checkCodeRefs !== "boolean") {
      throw new Error(`${configPath}: "checkCodeRefs" は真偽値で指定してください。`);
    }
    out.checkCodeRefs = raw.checkCodeRefs;
  }
  if (raw.packs !== undefined) {
    if (!Array.isArray(raw.packs)) {
      throw new Error(`${configPath}: "packs" は文字列配列で指定してください。`);
    }
    const packs: string[] = [];
    for (const item of raw.packs) {
      if (typeof item !== "string" || item.trim().length === 0) {
        throw new Error(`${configPath}: "packs" の要素は空でない文字列で指定してください。`);
      }
      packs.push(item);
    }
    out.packs = packs;
  }
  return out;
}

/** Walks up ancestor directories from `startDir` looking for `jiku.json`. */
export function findJikuConfig(startDir: string): string | undefined {
  let cursor = resolve(startDir);
  for (;;) {
    const candidate = join(cursor, JIKU_CONFIG_FILENAME);
    if (existsSync(candidate)) {
      try {
        if (statSync(candidate).isFile()) return candidate;
      } catch {
        // Ignore unreadable stat and continue upwards.
      }
    }
    const parent = dirname(cursor);
    if (parent === cursor) return undefined;
    cursor = parent;
  }
}

/** Loads and validates a `jiku.json` project manifest. */
export function loadJikuConfig(configPath: string): LoadedJikuConfig {
  const absPath = resolve(configPath);
  const configDir = dirname(absPath);
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(absPath, "utf8"));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`${absPath}: JSON の読み込みに失敗しました（${reason}）。`);
  }
  const config = validateConfigObject(parsed, absPath);
  const resolveRel = (p: string) => (isAbsolute(p) ? p : resolve(configDir, p));
  return {
    configPath: absPath,
    configDir,
    config,
    resolvedInputs: config.inputs.map(resolveRel),
    ...(config.outDir ? { resolvedOutDir: resolveRel(config.outDir) } : {}),
    ...(config.codeRoot ? { resolvedCodeRoot: resolveRel(config.codeRoot) } : {}),
  };
}

function safeRealpath(target: string): string {
  try {
    return realpathSync(target);
  } catch {
    return resolve(target);
  }
}

function configCoversFile(loaded: LoadedJikuConfig, filePath: string): boolean {
  const fileReal = safeRealpath(filePath);
  const fileDirReal = safeRealpath(dirname(filePath));
  for (const input of loaded.resolvedInputs) {
    const inputReal = safeRealpath(input);
    if (inputReal === fileReal) return true;
    try {
      if (statSync(input).isDirectory() && inputReal === fileDirReal) return true;
    } catch {
      // Missing input directory does not cover this file.
    }
  }
  return false;
}

export type ResolvedProjectInputs = {
  configPath?: string;
  config?: LoadedJikuConfig;
  inputRoots: string[];
};

/**
 * Resolves the input roots for an edited `.jiku` file. If an ancestor
 * `jiku.json` explicitly includes this file or its parent directory in
 * `inputs`, returns all manifest `resolvedInputs`; otherwise falls back to
 * the file's own directory (tooling.md §7).
 */
export function resolveProjectInputPaths(filePath: string): ResolvedProjectInputs {
  const fileDir = dirname(resolve(filePath));
  const configPath = findJikuConfig(fileDir);
  if (configPath) {
    try {
      const loaded = loadJikuConfig(configPath);
      if (configCoversFile(loaded, filePath)) {
        return {
          configPath: loaded.configPath,
          config: loaded,
          inputRoots: loaded.resolvedInputs,
        };
      }
    } catch {
      // Fall back to the single directory if jiku.json is invalid while editing.
    }
  }
  return { inputRoots: [fileDir] };
}
