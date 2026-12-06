export function noControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return false;
  }
  return true;
}

const invisibleCharacterNames: ReadonlyMap<number, string> = new Map([
  [0x00ad, "ソフトハイフン"],
  [0x200b, "ゼロ幅スペース"],
  [0x2060, "ワードジョイナー"],
  [0xfeff, "BOM"],
  [0x202a, "双方向制御文字"],
  [0x202b, "双方向制御文字"],
  [0x202c, "双方向制御文字"],
  [0x202d, "双方向制御文字"],
  [0x202e, "双方向制御文字"],
  [0x2066, "双方向制御文字"],
  [0x2067, "双方向制御文字"],
  [0x2068, "双方向制御文字"],
  [0x2069, "双方向制御文字"],
]);

// ZWJ (U+200D) and ZWNJ (U+200C) are intentionally excluded: emoji sequences
// and several scripts need them.
const invisibleCharacterPattern =
  /[\u00AD\u200B\u2060\uFEFF\u202A-\u202E\u2066-\u2069]/g;

export type InvisibleCharacterHit = {
  /** `U+XXXX` notation. */
  codePoint: string;
  name: string;
  /** 0-based UTF-16 offset of the first occurrence. */
  index: number;
  count: number;
};

/**
 * Finds invisible characters that usually slip in by accident (for example an
 * escape notation an LLM turned into the real character). One hit per code
 * point, in order of first occurrence.
 */
export function findInvisibleCharacters(
  value: string,
): InvisibleCharacterHit[] {
  const hits = new Map<number, InvisibleCharacterHit>();
  for (const match of value.matchAll(invisibleCharacterPattern)) {
    const code = match[0].charCodeAt(0);
    const hit = hits.get(code);
    if (hit) {
      hit.count += 1;
      continue;
    }
    hits.set(code, {
      codePoint: `U+${code.toString(16).toUpperCase().padStart(4, "0")}`,
      name: invisibleCharacterNames.get(code) ?? "不可視文字",
      index: match.index,
      count: 1,
    });
  }
  return [...hits.values()];
}

export function formatInvisibleCharacterHit(hit: InvisibleCharacterHit) {
  return `${hit.codePoint}（${hit.name}）が ${hit.count} 箇所あります（最初の位置: ${hit.index + 1} 文字目）`;
}

/**
 * Builds non-blocking warnings for free-text fields saved outside spec pages
 * (issues, comments, minutes). Fields without a value are skipped.
 */
export function invisibleCharacterWarnings(
  fields: Readonly<Record<string, string | null | undefined>>,
): string[] {
  const warnings: string[] = [];
  for (const [field, value] of Object.entries(fields)) {
    if (!value) continue;
    for (const hit of findInvisibleCharacters(value)) {
      warnings.push(
        `${field} に不可視文字 ${formatInvisibleCharacterHit(hit)}。エスケープ表記が実体の文字に置き換わっていないか確認してください（保存内容は変更していません）。`,
      );
    }
  }
  return warnings;
}
