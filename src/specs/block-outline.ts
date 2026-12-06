/** One entry of a page's table of contents: enough to pick a block without reading it. */
export type BlockOutlineEntry = {
  id: string;
  title: string;
  type: string;
  /** Length of the block serialized as JSON; a size hint, not an exact byte count. */
  chars: number;
};

const maxHintBlocks = 50;
const maxHintTitleLength = 30;

function outlineBlocks(blocks: unknown): Record<string, unknown>[] {
  return Array.isArray(blocks)
    ? blocks.filter(
        (block): block is Record<string, unknown> =>
          block !== null && typeof block === "object",
      )
    : [];
}

/** Blocks of a page in page order, without their bodies. */
export function blockOutline(doc: { blocks?: unknown }): BlockOutlineEntry[] {
  return outlineBlocks(doc.blocks).map((block) => ({
    id: typeof block.id === "string" ? block.id : "",
    title: typeof block.title === "string" ? block.title : "",
    type: typeof block.type === "string" ? block.type : "",
    chars: JSON.stringify(block).length,
  }));
}

/**
 * Sentence appended to "block not found" errors so the caller can pick an
 * existing block without fetching the page.
 */
export function availableBlocksHint(blocks: unknown): string {
  const entries = blockOutline({ blocks }).filter((entry) => entry.id);
  if (entries.length === 0) return "";
  const shown = entries.slice(0, maxHintBlocks).map((entry) => {
    // Code points, so an emoji is never cut in half; one line per title.
    const characters = Array.from(entry.title.replace(/\s+/g, " ").trim());
    const title =
      characters.length > maxHintTitleLength
        ? `${characters.slice(0, maxHintTitleLength).join("")}…`
        : characters.join("");
    return title ? `${entry.id}（${title}）` : entry.id;
  });
  const rest = entries.length - shown.length;
  return ` ページ内のブロック: ${shown.join("、")}${rest > 0 ? ` ほか ${rest} 個` : ""}`;
}
