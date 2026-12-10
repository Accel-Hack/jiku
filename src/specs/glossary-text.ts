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

type CompiledGlossaryAutomaton<T extends { term: string }> = {
  entries: T[];
  transitions: Map<number, number>[];
  fail: number[];
  outputs: number[][];
};

const compiledMatcherCache = new WeakMap<
  readonly { term: string }[],
  CompiledGlossaryAutomaton<{ term: string }> | null
>();

function compileGlossaryAutomaton<T extends { term: string }>(
  entries: readonly T[],
): CompiledGlossaryAutomaton<T> | null {
  if (compiledMatcherCache.has(entries)) {
    return compiledMatcherCache.get(entries) as CompiledGlossaryAutomaton<T> | null;
  }
  const sorted = [...entries]
    .filter((entry) => entry.term.length >= minGlossaryUsagePhraseLength)
    .sort((a, b) => b.term.length - a.term.length);
  if (!sorted.length) {
    compiledMatcherCache.set(entries, null);
    return null;
  }

  // Deduplicate identical terms keeping first entry (matching original order).
  const uniqueEntries: T[] = [];
  const seen = new Set<string>();
  const transitions: Map<number, number>[] = [new Map()];
  const fail: number[] = [0];
  const outputs: number[][] = [[]];

  for (const entry of sorted) {
    if (seen.has(entry.term)) continue;
    seen.add(entry.term);
    const entryIndex = uniqueEntries.length;
    uniqueEntries.push(entry);
    let state = 0;
    for (let i = 0; i < entry.term.length; i++) {
      const code = entry.term.charCodeAt(i);
      let next = transitions[state]!.get(code);
      if (next === undefined) {
        next = transitions.length;
        transitions[state]!.set(code, next);
        transitions.push(new Map());
        fail.push(0);
        outputs.push([]);
      }
      state = next;
    }
    outputs[state]!.push(entryIndex);
  }

  const queue: number[] = [];
  for (const next of transitions[0]!.values()) {
    fail[next] = 0;
    queue.push(next);
  }
  for (let head = 0; head < queue.length; head++) {
    const state = queue[head]!;
    for (const [code, next] of transitions[state]!) {
      queue.push(next);
      let fallback = fail[state]!;
      while (fallback !== 0 && !transitions[fallback]!.has(code)) {
        fallback = fail[fallback]!;
      }
      const target = transitions[fallback]!.get(code) ?? 0;
      fail[next] = target;
      const targetOutputs = outputs[target]!;
      if (targetOutputs.length > 0) {
        outputs[next]!.push(...targetOutputs);
      }
    }
  }

  const compiled: CompiledGlossaryAutomaton<T> = {
    entries: uniqueEntries,
    transitions,
    fail,
    outputs,
  };
  compiledMatcherCache.set(entries, compiled);
  return compiled;
}

/**
 * Finds greedy left-to-right non-overlapping matches (longest match wins ties)
 * using the same ASCII word-boundary rules as glossary usage scanning.
 */
export function findNonOverlappingTermMatches<T extends { term: string }>(
  text: string,
  entries: readonly T[],
): GlossaryTextMatch<T>[] {
  if (!entries.length || !text) return [];
  const automaton = compileGlossaryAutomaton(entries);
  if (!automaton) return [];

  // Single-pass scan recording best (longest) valid match at each start index.
  const bestAtStart = new Map<number, T>();
  let state = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    while (state !== 0 && !automaton.transitions[state]!.has(code)) {
      state = automaton.fail[state]!;
    }
    state = automaton.transitions[state]!.get(code) ?? 0;
    const matched = automaton.outputs[state]!;
    if (matched.length === 0) continue;
    const end = i + 1;
    for (let m = 0; m < matched.length; m++) {
      const entry = automaton.entries[matched[m]!]!;
      const start = end - entry.term.length;
      if (!hasAsciiWordBoundary(text, start, end, entry.term)) continue;
      const prev = bestAtStart.get(start);
      if (!prev || entry.term.length > prev.term.length) {
        bestAtStart.set(start, entry);
      }
    }
  }
  if (bestAtStart.size === 0) return [];

  const starts = [...bestAtStart.keys()].sort((a, b) => a - b);
  const matches: GlossaryTextMatch<T>[] = [];
  let cursor = 0;
  for (const start of starts) {
    if (start < cursor) continue;
    const entry = bestAtStart.get(start)!;
    const end = start + entry.term.length;
    matches.push({ start, end, entry });
    cursor = end;
  }
  return matches;
}
