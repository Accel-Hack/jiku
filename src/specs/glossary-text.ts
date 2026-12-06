const GLOSSARY_ANCHOR_PREFIX = "term:";
export const glossaryTermAnchorPrefix = `#${GLOSSARY_ANCHOR_PREFIX}`;
export const minGlossaryUsagePhraseLength = 2;

export function glossaryAnchor(blockId: string, termId: string): string {
  return `${GLOSSARY_ANCHOR_PREFIX}${blockId}:${termId}`;
}

const asciiWordChar = /[A-Za-z0-9_]/;

export function hasAsciiWordBoundary(
  text: string,
  start: number,
  end: number,
  phrase: string,
): boolean {
  const checkStart = asciiWordChar.test(phrase[0] ?? "");
  const checkEnd = asciiWordChar.test(phrase[phrase.length - 1] ?? "");
  if (!checkStart && !checkEnd) return true;
  const prev = start > 0 ? (text[start - 1] ?? "") : "";
  const next = text[end] ?? "";
  return (
    (!checkStart || !asciiWordChar.test(prev)) &&
    (!checkEnd || !asciiWordChar.test(next))
  );
}

export type GlossaryTextMatch<T> = {
  start: number;
  end: number;
  entry: T;
};

/**
 * Finds greedy left-to-right non-overlapping matches (longest match wins ties)
 * using the same ASCII word-boundary rules as glossary usage scanning.
 */
export function findNonOverlappingTermMatches<T extends { term: string }>(
  text: string,
  entries: readonly T[],
): GlossaryTextMatch<T>[] {
  if (!entries.length || !text) return [];
  const sorted = [...entries]
    .filter((entry) => entry.term.length >= minGlossaryUsagePhraseLength)
    .sort((a, b) => b.term.length - a.term.length);
  if (!sorted.length) return [];

  const matches: GlossaryTextMatch<T>[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    let bestIndex = -1;
    let bestEntry: T | null = null;
    for (const entry of sorted) {
      let searchFrom = cursor;
      while (searchFrom < text.length) {
        const idx = text.indexOf(entry.term, searchFrom);
        if (idx === -1) break;
        const end = idx + entry.term.length;
        if (!hasAsciiWordBoundary(text, idx, end, entry.term)) {
          searchFrom = idx + 1;
          continue;
        }
        if (bestIndex === -1 || idx < bestIndex) {
          bestIndex = idx;
          bestEntry = entry;
        }
        break;
      }
    }
    if (bestIndex === -1 || !bestEntry) break;
    const end = bestIndex + bestEntry.term.length;
    matches.push({ start: bestIndex, end, entry: bestEntry });
    cursor = end;
  }
  return matches;
}
