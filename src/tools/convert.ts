import { writeFile } from "node:fs/promises";
import { extname } from "node:path";
import { parseSpecDocument } from "@jiku-lang/jiku/document";
import { formatSpecJiku, parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";

import { readUtf8File } from "./inputs";

/**
 * Converts one page between Jiku and its SpecDocument JSON. The direction is
 * decided by the input extension: `.jiku` → JSON, `.json` → canonical Jiku.
 */
export async function convertSpec(input: string): Promise<string> {
  const extension = extname(input).toLowerCase();
  if (extension !== ".jiku" && extension !== ".json")
    throw new Error(
      `${input}: 入力には .jiku または .json ファイルを指定してください。`,
    );
  try {
    const source = await readUtf8File(input);
    if (extension === ".jiku")
      return `${JSON.stringify(parseSpecJiku(source), null, 2)}\n`;
    let json: unknown;
    try {
      json = JSON.parse(source.replace(/^\uFEFF/, ""));
    } catch (error) {
      throw new Error(
        `JSON として読み取れません（${error instanceof Error ? error.message : error}）。`,
      );
    }
    const jiku = formatSpecJiku(parseSpecDocument(json));
    // Guarantee that the emitted Jiku passes the same strict check as `fmt`.
    parseSpecJiku(jiku);
    return jiku;
  } catch (error) {
    throw new Error(
      `${input}: ${error instanceof Error ? error.message : error}`,
    );
  }
}

export async function convertSpecFile(input: string, output?: string) {
  const converted = await convertSpec(input);
  if (output === undefined) process.stdout.write(converted);
  else await writeFile(output, converted, "utf8");
}
