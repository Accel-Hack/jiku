import { lstat, open, readlink, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, sep } from "node:path";
import { parseSpecDocument, type SpecDocument } from "@jiku-lang/jiku/document";
import { formatSpecJiku, parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { writeAtomicRegularFile } from "./atomic-write";
import { readUtf8File } from "./inputs";

type Block = SpecDocument["blocks"][number];

const stripBom = (text: string) => text.replace(/^\uFEFF/, "");

async function blockFileTarget(file: string) {
  let path = file;
  const visited = new Set<string>();
  while ((await lstat(path)).isSymbolicLink()) {
    const parent = dirname(path);
    const directory = await stat(parent, { bigint: true });
    const entry = `${directory.dev}:${directory.ino}:${basename(path)}`;
    if (visited.has(entry))
      throw new Error("シンボリックリンクが循環しています。");
    visited.add(entry);
    const next = await readlink(path);
    path = isAbsolute(next) ? next : `${parent}${sep}${next}`;
  }
  return path;
}

async function readPage(file: string) {
  try {
    const target = await blockFileTarget(file);
    return { target, page: parseSpecJiku(await readUtf8File(target)) };
  } catch (error) {
    throw new Error(
      `${file}: ${error instanceof Error ? error.message : error}`,
    );
  }
}

async function writePage(file: string, page: unknown) {
  const jiku = formatSpecJiku(parseSpecDocument(page));
  parseSpecJiku(jiku);
  const original = await open(file, "r+");
  await original.close();
  await writeAtomicRegularFile(file, jiku);
}

function findBlock(file: string, page: SpecDocument, id: string): number {
  const index = page.blocks.findIndex((block) => block.id === id);
  if (index < 0) {
    throw new Error(
      `${file}: ブロック ${id} が見つかりません（ある ID: ${page.blocks.map((block) => block.id).join(", ")}）。`,
    );
  }
  return index;
}

export async function listBlocks(file: string) {
  const { page } = await readPage(file);
  return page.blocks.map((block, index) => ({
    index,
    id: block.id,
    type: block.type,
    title: block.title,
  }));
}

/** Returns the block serialized as formatted JSON. */
export async function getBlock(
  file: string,
  id: string,
  _options: { json?: boolean } = {},
): Promise<string> {
  const { page } = await readPage(file);
  const block = page.blocks[findBlock(file, page, id)] as Block;
  return `${JSON.stringify(block, null, 2)}\n`;
}

export type BlockArgumentNames = {
  sources: string;
  body: string;
  json: string;
  title: string;
  after: string;
  before: string;
};

export const cliBlockArgumentNames: BlockArgumentNames = {
  sources: "--json",
  body: "--body",
  json: "--json",
  title: "--title",
  after: "--after",
  before: "--before",
};

export type SetBlockOptions = {
  jsonFile?: string;
  block?: unknown;
  after?: string;
  before?: string;
  names?: BlockArgumentNames;
};

export async function setBlock(
  file: string,
  id: string,
  options: SetBlockOptions,
): Promise<"added" | "replaced"> {
  const sources = [options.jsonFile, options.block].filter(
    (source) => source !== undefined,
  ).length;
  const names = options.names ?? cliBlockArgumentNames;
  if (sources !== 1) {
    throw new Error(
      `内容は ${names.sources} のうち 1 つだけで指定してください（${sources === 0 ? "指定がありません" : `${sources} つ指定されています`}）。`,
    );
  }
  if (options.after !== undefined && options.before !== undefined) {
    throw new Error(
      `${names.after} と ${names.before} は同時に指定できません。`,
    );
  }
  const { page, target } = await readPage(file);
  const existing = page.blocks.findIndex((block) => block.id === id);
  const source = options.jsonFile ?? "block";
  let next: unknown;
  if (options.jsonFile !== undefined) {
    try {
      next = JSON.parse(stripBom(await readUtf8File(options.jsonFile)));
    } catch (error) {
      throw new Error(
        `${options.jsonFile}: JSON として読み取れません（${error instanceof Error ? error.message : error}）。`,
      );
    }
  } else {
    next = options.block;
  }
  const jsonId = (next as { id?: unknown } | null)?.id;
  if (jsonId !== id) {
    throw new Error(
      `${source}: ブロックの id（${typeof jsonId === "string" ? jsonId : "未指定"}）が、指定した ${id} と違います。`,
    );
  }
  const blocks: unknown[] = [...page.blocks];
  const anchor = options.after ?? options.before;
  if (existing >= 0 && anchor === undefined) {
    blocks[existing] = next;
  } else {
    if (existing >= 0) blocks.splice(existing, 1);
    if (anchor === undefined) {
      blocks.push(next);
    } else {
      if (anchor === id) {
        throw new Error(
          `${names.after} / ${names.before} に同じブロックは指定できません。`,
        );
      }
      const at = (blocks as Block[]).findIndex((block) => block.id === anchor);
      if (at < 0) {
        throw new Error(`${file}: ブロック ${anchor} が見つかりません。`);
      }
      blocks.splice(options.after !== undefined ? at + 1 : at, 0, next);
    }
  }
  try {
    await writePage(target, { ...page, blocks });
  } catch (error) {
    throw new Error(
      `${file}: ${error instanceof Error ? error.message : error}`,
    );
  }
  return existing >= 0 ? "replaced" : "added";
}

export async function removeBlock(file: string, id: string) {
  const { page, target } = await readPage(file);
  const index = findBlock(file, page, id);
  try {
    await writePage(target, {
      ...page,
      blocks: page.blocks.filter((_, at) => at !== index),
    });
  } catch (error) {
    throw new Error(
      `${file}: ${error instanceof Error ? error.message : error}`,
    );
  }
}
