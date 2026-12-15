import * as v from "valibot";
import {
  base,
  baseWithDisplay,
  entries,
  extendedRef,
  htmlMockSource,
  id,
  markdownBody,
  noReservedRecordKeys,
  nonemptyStrings,
  percent,
  positiveInteger,
  reservedObjectKeys,
  specAssetFilename,
  text,
  unique,
} from "./block-fields";

const maxDiagramSourceLength = 20_000;
const maxGlossaryPhrases = 20;
const maxChecklistItems = 100;
const maxCodeTabs = 10;

export const markdown = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("markdown"),
    body: v.pipe(
      markdownBody,
      v.description(
        "Markdown 本文（段落・箇条書き・コード・spec:// リンク・asset: 画像に対応）。",
      ),
    ),
  }),
  v.description("文章・手順・背景説明を記述する Markdown ブロック。"),
);
export const table = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("table"),
    columns: v.pipe(nonemptyStrings, v.description("列見出し一覧。")),
    rows: v.pipe(
      v.array(v.array(v.string())),
      v.description("各行のセル配列（各行の長さは columns と一致させる）。"),
    ),
    caption: v.optional(v.pipe(text, v.description("表の補足キャプション。"))),
  }),
  v.description(
    "比較表・一覧表ブロック（セル内インライン Markdown・リンク対応）。",
  ),
  v.check(
    (b) => b.rows.every((row) => row.length === b.columns.length),
    "表の各行のセル数を列数に合わせてください。",
  ),
);
export const calloutTones = ["info", "warning", "danger"] as const;
export type CalloutTone = (typeof calloutTones)[number];
export const callout = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("callout"),
    tone: v.pipe(
      v.picklist(calloutTones),
      v.description(
        "強調トーン（info: 補足 / warning: 注意 / danger: 重要）。",
      ),
    ),
    body: v.pipe(
      markdownBody,
      v.description("注意書き本文（Markdown 対応）。"),
    ),
  }),
  v.description("補足・注意・重要な制約を強調表示するコールアウト。"),
);
export const links = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("links"),
    items: v.pipe(
      v.array(
        v.strictObject({
          title: text,
          href: extendedRef,
          description: v.optional(text),
        }),
      ),
      v.minLength(1),
      v.description("関連資料・外部 URL・コード参照のリンク一覧。"),
    ),
  }),
  v.description("関連仕様・参考資料・ソースコードへのリンク集。"),
);


export const image = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("image"),
    asset: specAssetFilename,
    alt: v.pipe(text, v.description("画像の代替テキスト。")),
    annotations: v.optional(
      v.pipe(
        entries(
          v.strictObject({
            number: positiveInteger,
            x: percent,
            y: percent,
            title: text,
            ref: extendedRef,
          }),
        ),
        v.description(
          "画像上の座標（0〜100%）に配置する番号付き注釈ピン一覧。",
        ),
        v.check(
          (marks) => unique(marks.map((m) => m.number)),
          "注釈番号が重複しています。",
        ),
      ),
    ),
    caption: v.optional(
      v.pipe(text, v.description("画像の補足キャプション。")),
    ),
  }),
  v.description(
    "アップロード済み画像アセットと座標注釈ピンを表示するブロック。",
  ),
);
export const html = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("html"),
    fields: v.optional(
      v.pipe(
        id,
        v.description(
          "同一ページ内の field_definitions ブロック ID（data-field-id の自動採番・照合元）。",
        ),
      ),
    ),
    source: htmlMockSource,
    description: v.optional(
      v.pipe(text, v.description("HTML モックの補足説明。")),
    ),
  }),
  v.description(
    "UI パーツやレイアウト試作を隔離 iframe で表示する HTML モック。",
  ),
);

const diagramAnnotationKey = v.pipe(
  text,
  v.check(
    (value) => !reservedObjectKeys.has(value),
    "予約キー（__proto__・prototype・constructor）は使用できません。",
  ),
);

const diagramAnnotation = v.strictObject({
  summary: text,
  badge: v.optional(text),
  status: v.optional(
    v.picklist(["current", "planned", "deprecated", "warning", "danger"]),
  ),
  ref: v.optional(extendedRef),
  details: v.optional(markdownBody),
});

const diagramAnnotationRecord = v.intersect([
  v.pipe(
    v.record(diagramAnnotationKey, diagramAnnotation),
    v.minEntries(1),
    v.maxEntries(200),
  ),
  noReservedRecordKeys,
]);

import {
  defaultDiagramTonePrefix,
  type DiagramToneName,
  diagramToneNames,
  diagramTonePrefixMaxLength,
  diagramTonePrefixPattern,
} from "./diagram-tones";
export {
  defaultDiagramTonePrefix,
  type DiagramToneName,
  diagramToneNames,
  diagramTonePrefixMaxLength,
  diagramTonePrefixPattern,
};

const diagramTonePrefix = v.pipe(
  text,
  v.maxLength(
    diagramTonePrefixMaxLength,
    `tone_prefix は ${diagramTonePrefixMaxLength} 文字以内で指定してください。`,
  ),
  v.regex(
    diagramTonePrefixPattern,
    "tone_prefix は英字で始まる英数字・ハイフン・下線で指定してください。",
  ),
  v.description(
    "Mermaid のテーマ適応クラス接頭辞（既定: jiku → jiku-info / jiku-warning 等）。",
  ),
);

export const diagram = v.pipe(
  v.strictObject({
    ...baseWithDisplay({
      tone_prefix: v.optional(diagramTonePrefix),
    }),
    type: v.literal("diagram"),
    source: v.pipe(
      text,
      v.description(
        "Mermaid 記法の図定義（flowchart / graph / sequenceDiagram / erDiagram / gantt）。",
      ),
      v.maxLength(maxDiagramSourceLength),
      v.check(
        (s) =>
          /^(?:flowchart|graph|sequenceDiagram|erDiagram|gantt)\b/.test(
            s.trimStart(),
          ) && !/%%\{/.test(s),
        "フロー・シーケンス・ER・ガント図を指定してください。",
      ),
    ),
    description: v.optional(v.pipe(text, v.description("図の補足説明。"))),
    nodes: v.optional(
      v.pipe(
        diagramAnnotationRecord,
        v.description("ノード ID ごとのインスペクター詳細注釈。"),
      ),
    ),
    edges: v.optional(
      v.pipe(
        diagramAnnotationRecord,
        v.description("エッジ ID ごとのインスペクター詳細注釈。"),
      ),
    ),
  }),
  v.description(
    "自由記述の Mermaid 図ブロック（フロー・シーケンス・ER・ガント図＋詳細注釈）。",
  ),
);

export const openQuestionStatuses = [
  "open",
  "in_progress",
  "resolved",
] as const;
export type OpenQuestionStatusValue = (typeof openQuestionStatuses)[number];
export const questions = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("open_questions"),
    items: v.pipe(
      v.array(
        v.strictObject({
          question: text,
          context: v.optional(text),
          interim: v.optional(text),
          owner: v.optional(text),
          status: v.picklist(openQuestionStatuses),
        }),
      ),
      v.minLength(1),
      v.description("未決事項・論点の一覧。"),
    ),
  }),
  v.description(
    "未決事項・確認待ち論点の一覧ブロック（暫定方針・担当者・ステータス管理）。",
  ),
);
const glossaryPhrases = entries(text, maxGlossaryPhrases);
export const glossary = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("glossary_items"),
    items: v.pipe(
      entries(
        v.pipe(
          v.strictObject({
            id: v.optional(id),
            term: text,
            definition: text,
            code_names: v.optional(glossaryPhrases),
            aliases: v.optional(glossaryPhrases),
            avoid: v.optional(glossaryPhrases),
            avoid_notes: v.optional(
              v.pipe(v.record(text, text), v.minEntries(1)),
            ),
          }),
          v.check((item) => {
            if (!item.avoid_notes) return true;
            const avoidSet = new Set(item.avoid ?? []);
            return Object.keys(item.avoid_notes).every((key) =>
              avoidSet.has(key),
            );
          }, "avoid_notes のキーには同じ項目の avoid に含まれる表記を指定してください。"),
        ),
      ),
      v.description("用語・定義・コード名・別名・禁止表記の一覧。"),
    ),
  }),
  v.description(
    "用語定義ブロック（本文中の用語ヒントや禁止表記チェックの正本）。",
  ),
  v.check(
    (b) => unique(b.items.flatMap((item) => (item.id ? [item.id] : []))),
    "同じ用語集内で用語 ID が重複しています。",
  ),
);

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
      "各条件列の一致値（単一文字列・\"*\"・または 2 件以上の列挙配列）。",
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
    const numPredOrRangeRe =
      /^(?:(?:<=|>=|<|>|!=)\s*-?\d+(?:\.\d+)?|-?\d+(?:\.\d+)?\.\.<?-?\d+(?:\.\d+)?|-?\d+(?:\.\d+)?)$/;
    const neqStringRe = /^!=\s*(?:"((?:[^"\\]|\\.)*)"|([A-Za-z_][A-Za-z0-9_.-]*))$/;
    const isCellAllowed = (
      item: string,
      allowed: ReadonlySet<string>,
      numericDomain: boolean,
    ): boolean => {
      const trimmed = item.trim();
      if (trimmed === "*" || allowed.has(trimmed)) return true;
      if (numericDomain && numPredOrRangeRe.test(trimmed)) return true;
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
      const numericDomain = domain.some((d) =>
        /^(?:(?:<=|>=|<|>|!=)\s*-?\d+(?:\.\d+)?|-?\d+(?:\.\d+)?\.\.<?-?\d+(?:\.\d+)?)$/.test(
          d.trim(),
        ),
      );
      for (const rule of b.rules) {
        const cell = rule.values[i];
        if (cell === undefined) continue;
        if (Array.isArray(cell)) {
          if (!cell.every((item) => isCellAllowed(item, allowed, numericDomain)))
            return false;
        } else if (!isCellAllowed(cell, allowed, numericDomain)) {
          return false;
        }
      }
    }
    return true;
  }, "condition_domains が定義された列には、ドメイン内の値または \"*\" のみを指定してください。"),
);

export const splitView = v.pipe(
  v.strictObject({
    ...baseWithDisplay({
      ratio: v.optional(
        v.pipe(
          v.picklist(["equal", "wide_left", "wide_right"]),
          v.description("左右の幅比率（equal / wide_left / wide_right）。"),
        ),
      ),
      link_by: v.optional(
        v.pipe(
          v.picklist(["annotation_number", "field_id", "none"]),
          v.description(
            "左右ペイン間のハイライト連動方式（annotation_number / field_id / none）。",
          ),
        ),
      ),
    }),
    type: v.literal("split_view"),
    left: v.pipe(
      id,
      v.description("左ペインに表示する同一ページ内の別ブロック ID。"),
    ),
    right: v.pipe(
      id,
      v.description("右ペインに表示する同一ページ内の別ブロック ID。"),
    ),
    description: v.optional(
      v.pipe(text, v.description("2カラム比較の補足説明。")),
    ),
  }),
  v.description(
    "同一ページ内の2ブロック（画像＋項目定義など）を横並びで連動表示する分割ビュー。",
  ),
  v.check(
    (b) => b.left !== b.right,
    "split_view の left と right には別のブロック ID を指定してください。",
  ),
);
export const disclosure = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("disclosure"),
    items: v.pipe(
      entries(
        v.strictObject({
          title: text,
          body: markdownBody,
          open: v.optional(v.boolean()),
        }),
      ),
      v.description(
        "折りたたみ項目一覧（1件=独立開閉、複数件=排他アコーディオン）。",
      ),
    ),
  }),
  v.description(
    "開閉パネル／FAQ アコーディオンブロック（1件で単体開閉、複数件で排他開閉）。",
  ),
);

export const checklistKinds = ["verify", "todo"] as const;
export type ChecklistKind = (typeof checklistKinds)[number];

export const checklist = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("checklist"),
    kind: v.optional(
      v.pipe(
        v.picklist(checklistKinds),
        v.description(
          "用途（verify: QA/確認チェックリスト［既定］ / todo: 作業 TODO 一覧）。",
        ),
      ),
    ),
    items: v.pipe(
      entries(
        v.strictObject({
          id: v.optional(id),
          title: text,
          done: v.optional(v.boolean()),
          category: v.optional(text),
          required: v.optional(v.boolean()),
          evidence: v.optional(text),
          ref: v.optional(extendedRef),
        }),
        maxChecklistItems,
      ),
      v.description("確認項目またはタスクの一覧。"),
    ),
  }),
  v.description(
    "チェックリスト／TODO 一覧（確認チェックと作業タスクを kind で切り替え）。",
  ),
  v.check(
    ({ items }) => unique(items.flatMap((item) => (item.id ? [item.id] : []))),
    "チェック項目の ID が重複しています。",
  ),
);

const compareSide = v.strictObject({
  title: text,
  body: markdownBody,
});

export const compare = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("compare"),
    mode: v.pipe(
      v.picklist(["before_after", "do_dont", "side_by_side"]),
      v.description("比較形式（before_after / do_dont / side_by_side）。"),
    ),
    left: v.pipe(compareSide, v.description("左ペイン（変更前・推奨・案A）。")),
    right: v.pipe(
      compareSide,
      v.description("右ペイン（変更後・非推奨・案B）。"),
    ),
  }),
  v.description("2案比較ブロック（Before/After・Do/Don't・並列比較）。"),
);

const codeLanguage = v.pipe(
  text,
  v.regex(
    /^[A-Za-z0-9_+#.-]+$/,
    "言語名は英数字と _ + # . - で指定してください。",
  ),
);

export const codeTabs = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("code_tabs"),
    tabs: v.pipe(
      entries(
        v.strictObject({
          title: text,
          language: v.optional(codeLanguage),
          code: text,
          caption: v.optional(text),
        }),
        maxCodeTabs,
      ),
      v.description("言語・形式別に切り替えるコードタブ一覧。"),
    ),
  }),
  v.description("複数言語・CLI 例をタブ切り替えで並べるコードブロック。"),
  v.check(
    ({ tabs }) => unique(tabs.map((tab) => tab.title)),
    "コードタブのタイトルが重複しています。",
  ),
);
