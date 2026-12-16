import * as v from "valibot";
import {
  base,
  noReservedRecordKeys,
  nonemptyStrings,
  text,
  unique,
} from "./block-fields";

const decisionConditionCell = v.union([
  text,
  v.pipe(
    v.array(text),
    v.minLength(
      2,
      "複数値セルには 2 件以上の値を指定してください（単一値は文字列で記述してください）。",
    ),
    v.check(unique, "複数値セル内で値が重複しています。"),
    v.check(
      (items) => items.every((item) => item !== "*"),
      '複数値セルには "*" を含められません（全件一致は "*" 単独で記述してください）。',
    ),
    v.metadata({ uniqueItems: true }),
  ),
]);

const decisionDomainValues = v.pipe(
  nonemptyStrings,
  v.check(unique, "条件ドメイン内で値が重複しています。"),
  v.check(
    (items) => items.every((item) => item !== "*"),
    '条件ドメインに "*" は指定できません。',
  ),
  v.metadata({ uniqueItems: true }),
);

const decisionRule = v.strictObject({
  values: v.pipe(
    v.array(decisionConditionCell),
    v.minLength(1),
    v.description(
      '各条件列の一致値（単一文字列・"*"・比較述語/範囲・または 2 件以上の列挙配列）。',
    ),
  ),
  outcomes: nonemptyStrings,
  reason: v.optional(text),
});

export const decisionHitPolicies = [
  "first",
  "unique",
  "any",
  "collect",
] as const;
export type DecisionHitPolicy = (typeof decisionHitPolicies)[number];

export const decisionTable = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("decision_table"),
    description: v.optional(
      v.pipe(text, v.description("判定ルールの補足説明。")),
    ),
    hit_policy: v.optional(
      v.pipe(
        v.picklist(decisionHitPolicies),
        v.description("評価ポリシー（first / unique / any / collect）。"),
      ),
    ),
    condition_domains: v.optional(
      v.intersect([
        v.pipe(
          v.record(text, decisionDomainValues),
          v.minEntries(1),
          v.description("条件列ごとの取り得る有限値ドメイン定義。"),
        ),
        noReservedRecordKeys,
      ]),
    ),
    conditions: v.pipe(
      nonemptyStrings,
      v.description("判定に使う条件列の見出し一覧。"),
    ),
    outcome_columns: v.optional(
      v.pipe(
        nonemptyStrings,
        v.description("結果列が複数ある場合の見出し一覧（省略時は結果1列）。"),
      ),
    ),
    rules: v.pipe(
      v.array(decisionRule),
      v.minLength(1),
      v.description("条件値の組（values）と結果配列（outcomes）のルール一覧。"),
    ),
  }),
  v.description(
    "デシジョンテーブル（条件の組み合わせと結果を網羅する判定表）。",
  ),
  v.check(
    (b) => b.rules.every((rule) => rule.values.length === b.conditions.length),
    "判定表の条件数と各ルールの値の数を合わせてください。",
  ),
  v.check((b) => {
    const expectedOutcomes = b.outcome_columns?.length ?? 1;
    return b.rules.every((rule) => rule.outcomes.length === expectedOutcomes);
  }, "判定表の結果列数（省略時は 1）と各ルールの outcomes の数を合わせてください。"),
  v.check((b) => {
    if (!b.condition_domains) return true;
    const condSet = new Set(b.conditions);
    return Object.keys(b.condition_domains).every((col) => condSet.has(col));
  }, "condition_domains のキーには判定表の条件列名を指定してください。"),
  v.check((b) => {
    if (!b.condition_domains) return true;
    const numberRe = /^-?\d+(?:\.\d+)?$/;
    const numPredOrRangeRe =
      /^(?:(?:<=|>=|<|>|!=)\s*-?\d+(?:\.\d+)?|-?\d+(?:\.\d+)?\.\.<?-?\d+(?:\.\d+)?|-?\d+(?:\.\d+)?)$/;
    const neqStringRe =
      /^!=\s*(?:"((?:[^"\\]|\\.)*)"|([A-Za-z_][A-Za-z0-9_.-]*))$/;
    const isCellAllowed = (
      item: string,
      allowed: ReadonlySet<string>,
      numericDomain: boolean,
      finiteNumbers: boolean,
    ): boolean => {
      const trimmed = item.trim();
      if (trimmed === "*" || allowed.has(trimmed)) return true;
      if (numericDomain && numPredOrRangeRe.test(trimmed)) return true;
      if (finiteNumbers && numPredOrRangeRe.test(trimmed) && !numberRe.test(trimmed)) return true;
      const neqMatch = neqStringRe.exec(trimmed);
      if (neqMatch) {
        let target: string;
        if (neqMatch[1] !== undefined) {
          try {
            target = JSON.parse(`"${neqMatch[1]}"`) as string;
          } catch {
            return false;
          }
        } else {
          target = neqMatch[2]!;
        }
        return allowed.has(target);
      }
      return false;
    };
    for (let i = 0; i < b.conditions.length; i += 1) {
      const domain = b.condition_domains[b.conditions[i]!];
      if (!domain) continue;
      const allowed = new Set(domain);
      const finiteNumbers = domain.every((d) => numberRe.test(d.trim()));
      const numericDomain = domain.some((d) =>
        /^(?:(?:<=|>=|<|>|!=)\s*-?\d+(?:\.\d+)?|-?\d+(?:\.\d+)?\.\.<?-?\d+(?:\.\d+)?)$/.test(
          d.trim(),
        ),
      );
      for (const rule of b.rules) {
        const cell = rule.values[i];
        if (cell === undefined) continue;
        if (Array.isArray(cell)) {
          if (!cell.every((item) => isCellAllowed(item, allowed, numericDomain, finiteNumbers)))
            return false;
        } else if (!isCellAllowed(cell, allowed, numericDomain, finiteNumbers)) {
          return false;
        }
      }
    }
    return true;
  }, 'condition_domains が定義された列には、ドメイン内の値または "*" のみを指定してください。'),
);
