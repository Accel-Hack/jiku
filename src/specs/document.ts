import { embeddedDiagram } from "./embedded";
import * as v from "valibot";
import { specGroupKeySchema } from "./group-key";
import {
  base,
  baseWithDisplay,
  distinctIds,
  entries,
  extendedRef,
  groupDefinition,
  hasValidGroupRefs,
  id,
  itemScope,
  markdownBody,
  nonemptyStrings,
  positiveInteger,
  specAssetFilename,
  text,
  unique,
} from "./block-fields";
import { eventContract, runbook, sloTargets, useCase } from "./catalog-blocks";
import {
  apiOperation,
  dataModel,
  errorDefinition,
  jsonValue,
} from "./contracts";
import {
  architecture,
  crudMatrix,
  dataFlow,
  impactAnalysis,
  jobFlow,
  recordLayout,
  reportLayout,
  requirements,
  swimlane,
} from "./design-blocks";
import {
  checklist,
  codeTabs,
  compare,
  configDefinitions,
  decisionRecord,
  permissionMatrix,
} from "./patterns";
import { docStatuses, sourceCommitSchema } from "./spec-metadata";

export { noControlChars } from "../text";
export { type ItemScope, itemScopes } from "./block-fields";
export {
  type CloudServiceCategory,
  type CloudServiceId,
  type CloudServiceMeta,
  type CloudServiceProvider,
  type ConnectionTransport,
  cloudServiceCatalog,
  cloudServiceIds,
  connectionTransportLabels,
  connectionTransports,
  type InfraNodeKind,
  infraNodeKindLabels,
  infraNodeKinds,
  type JobKind,
  jobKindLabels,
  jobKinds,
  tableScopeLabels,
} from "./cloud-services";
export {
  extractApiPathParams,
  maxDataModelGroups,
  maxDataModelTables,
  unconditionalUniqueKeys,
} from "./contracts";
export { maxJobFlowGroups } from "./design-blocks";
export {
  specAssetFilenamePattern,
  specAssetMaxFilenameLength,
} from "./markdown-images";
export { type ChecklistKind, checklistKinds } from "./patterns";
export {
  type DocStatus,
  docStatuses,
  docStatusLabels,
  sourceCommitMaxLength,
} from "./spec-metadata";
export { specReference } from "./spec-uri";

export const specTypeMaxLength = 100;
export const defaultSpecType = "spec";
/** The `version` every document carries (governance.md 2.1). */
export const specDocumentVersion = 1;

/**
 * Optional page metadata in canonical `.jiku` order. The `.jiku` conversion,
 * three-way merge and page patches all derive their field lists from here.
 * - `form`: how the value is written in `.jiku`.
 * - `default`: the value an omitted field compares as in merge. A field with a
 *   default may be `null`; a field without one is removed by a `null` patch.
 */
export const pageMetadataFields = {
  type: { form: "symbol", default: defaultSpecType },
  group_key: { form: "symbol", default: null },
  parent_key: { form: "symbol", default: null },
  sort_order: { form: "number", default: 0 },
  doc_status: { form: "symbol", default: null },
  source_commit: { form: "string", default: null },
  description: { form: "string" },
  lang: { form: "string" },
} as const satisfies Record<
  string,
  { form: "symbol" | "string" | "number"; default?: string | number | null }
>;
export type PageMetadataKey = keyof typeof pageMetadataFields;
export const pageMetadataKeys = Object.keys(
  pageMetadataFields,
) as PageMetadataKey[];
/** Metadata keys that have a merge default. */
export type DefaultedPageMetadataKey = {
  [K in PageMetadataKey]: (typeof pageMetadataFields)[K] extends {
    default: unknown;
  }
    ? K
    : never;
}[PageMetadataKey];
export function hasPageMetadataDefault(
  key: PageMetadataKey,
): key is DefaultedPageMetadataKey {
  return "default" in pageMetadataFields[key];
}
export const constitutionSpecType = "constitution";
export const glossarySpecType = "glossary";
export const maxSpecJikuLength = 1_000_000;
export const contextSpecTypes = [
  constitutionSpecType,
  glossarySpecType,
] as const;
export const baseBlockFieldKeys = [
  "type",
  ...(Object.keys(base) as (keyof typeof base)[]),
] as const;

const maxDiagramSourceLength = 20_000;
const maxGlossaryPhrases = 20;
export const maxScreenFlowScreens = 300;
export const maxScreenFlowTransitions = 1000;
export const maxScreenFlowGroups = 50;

const disallowedHtmlMockTagSource = "(?:meta|base)";
const disallowedHtmlMockTagCheckPattern = new RegExp(
  `<\\s*${disallowedHtmlMockTagSource}\\b`,
  "i",
);
const disallowedHtmlMockTagStripPattern = new RegExp(
  `<\\s*${disallowedHtmlMockTagSource}\\b[^>]*>`,
  "gi",
);

export function sanitizeHtmlMockSource(source: string): string {
  let sanitized = source;
  while (true) {
    const next = sanitized.replace(disallowedHtmlMockTagStripPattern, "");
    if (next === sanitized) return sanitized;
    sanitized = next;
  }
}

const markdown = v.pipe(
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
const table = v.pipe(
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
const callout = v.pipe(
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
const links = v.pipe(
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

const percent = v.pipe(v.number(), v.minValue(0), v.maxValue(100));
const image = v.pipe(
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
const html = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("html"),
    source: v.pipe(
      text,
      v.description(
        "sandbox 付き iframe 内で描画する HTML / CSS モックソース（meta / base タグ不可）。",
      ),
      v.check(
        (s) => !disallowedHtmlMockTagCheckPattern.test(s),
        "html ブロックに meta / base タグは記述できません。",
      ),
    ),
    description: v.optional(
      v.pipe(text, v.description("HTML モックの補足説明。")),
    ),
  }),
  v.description(
    "UI パーツやレイアウト試作を隔離 iframe で表示する HTML モック。",
  ),
);
const reservedObjectKeys = new Set(["__proto__", "prototype", "constructor"]);

function hasNoReservedOwnKeys(raw: unknown): boolean {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    return true;
  const proto = Object.getPrototypeOf(raw);
  if (proto !== Object.prototype && proto !== null) return false;
  return !Object.getOwnPropertyNames(raw).some((key) =>
    reservedObjectKeys.has(key),
  );
}

const noReservedRecordKeys = v.pipe(
  v.unknown(),
  v.check(
    hasNoReservedOwnKeys,
    "予約キー（__proto__・prototype・constructor）は使用できません。",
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

export const defaultDiagramTonePrefix = "jiku";
export const diagramTonePrefixMaxLength = 32;
export const diagramTonePrefixPattern = /^[A-Za-z][A-Za-z0-9_-]*$/;
export const diagramToneNames = [
  "info",
  "success",
  "warning",
  "danger",
  "muted",
  "accent",
] as const;
export type DiagramToneName = (typeof diagramToneNames)[number];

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

const diagram = v.pipe(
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
const questions = v.pipe(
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
const glossary = v.pipe(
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

const acceptanceCriteria = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("acceptance_criteria"),
    scenarios: v.pipe(
      v.array(
        v.strictObject({
          title: text,
          cases: v.optional(
            v.pipe(
              entries(
                v.strictObject({
                  id,
                  inputs: v.pipe(
                    entries(
                      v.strictObject({
                        name: text,
                        value: jsonValue,
                      }),
                    ),
                    v.check(
                      (fields) => unique(fields.map((f) => f.name)),
                      "テスト入力名が重複しています。",
                    ),
                  ),
                  expected: text,
                  requirement_ref: v.optional(extendedRef),
                }),
              ),
              v.check(
                (rows) => distinctIds(rows),
                "ケース ID が重複しています。",
              ),
            ),
          ),
          given: text,
          when: text,
          // biome-ignore lint/suspicious/noThenProperty: Given/When/Then uses a string-valued spec field.
          then: text,
          ref: v.optional(extendedRef),
        }),
      ),
      v.minLength(1),
      v.description(
        "Given / When / Then 形式の受け入れシナリオとテストケース表一覧。",
      ),
    ),
  }),
  v.description(
    "受け入れ条件（BDD Given/When/Then シナリオと具体テストケース表）。",
  ),
);
const fieldDefinitions = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("field_definitions"),
    fields: v.pipe(
      v.array(
        v.strictObject({
          name: text,
          type: text,
          id: v.optional(id),
          region: v.optional(text),
          example: v.optional(text),
          visible_when: v.optional(text),
          editable_when: v.optional(text),
          source: v.optional(text),
          action: v.optional(text),
          required: v.boolean(),
          constraint: v.optional(text),
          error: v.optional(text),
          ref: v.optional(extendedRef),
        }),
      ),
      v.minLength(1),
      v.description(
        "画面・フォーム・入力項目ごとの型・必須・制約・エラー定義一覧。",
      ),
    ),
  }),
  v.description(
    "画面項目定義表（型・表示/編集条件・制約・エラー文言・参照）。",
  ),
  v.check(
    (b) => unique(b.fields.flatMap((f) => (f.id ? [f.id] : []))),
    "画面項目 ID が重複しています。",
  ),
);

const decisionRule = v.strictObject({
  values: nonemptyStrings,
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
const decisionTable = v.pipe(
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
);

function allStatesReachableFromStarts(
  initial: string | undefined,
  creations: readonly { to: string }[] | undefined,
  edges: readonly { from: string; to: string }[],
): boolean {
  const starts = new Set<string>([
    ...(initial ? [initial] : []),
    ...(creations ?? []).map((edge) => edge.to),
  ]);
  if (starts.size === 0) return true;
  const adj = new Map<string, string[]>();
  for (const edge of edges) {
    const next = adj.get(edge.from) ?? [];
    next.push(edge.to);
    adj.set(edge.from, next);
  }
  const visited = new Set<string>(starts);
  const queue = [...starts];
  while (queue.length) {
    const current = queue.shift();
    if (current === undefined) break;
    for (const next of adj.get(current) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return edges.every((edge) => visited.has(edge.from) && visited.has(edge.to));
}

const maxStateAxes = 8;
const maxStateFlags = 50;

const safeStateId = v.pipe(
  id,
  v.check(
    (value) => !reservedObjectKeys.has(value),
    "予約キー（__proto__・prototype・constructor）は ID として使用できません。",
  ),
);

const uniqueRequireStates = v.pipe(
  nonemptyStrings,
  v.check(unique, "前提条件の状態名が重複しています。"),
);

const flagRecord = v.intersect([
  v.pipe(v.record(safeStateId, v.boolean()), v.minEntries(1)),
  noReservedRecordKeys,
]);

const singleTransitionRequires = v.strictObject({
  flags: flagRecord,
});

const multiTransitionRequires = v.pipe(
  v.strictObject({
    axes: v.optional(
      v.intersect([
        v.pipe(v.record(safeStateId, uniqueRequireStates), v.minEntries(1)),
        noReservedRecordKeys,
      ]),
    ),
    flags: v.optional(flagRecord),
  }),
  v.check(
    (req) => req.axes !== undefined || req.flags !== undefined,
    "requires には axes または flags の少なくとも一方を指定してください。",
  ),
  v.metadata({
    anyOf: [{ required: ["axes"] }, { required: ["flags"] }],
  }),
);

const stateDefinitionEntry = v.strictObject({
  name: text,
  description: text,
  attributes: v.optional(nonemptyStrings),
});

const singleCreationTransitionEntry = v.strictObject({
  event: text,
  to: text,
  guard: v.optional(text),
  requires: v.optional(singleTransitionRequires),
  ref: v.optional(extendedRef),
});

const singleTransitionEntry = v.strictObject({
  from: text,
  event: text,
  to: text,
  guard: v.optional(text),
  requires: v.optional(singleTransitionRequires),
  ref: v.optional(extendedRef),
});

const multiCreationTransitionEntry = v.strictObject({
  event: text,
  to: text,
  guard: v.optional(text),
  requires: v.optional(multiTransitionRequires),
  ref: v.optional(extendedRef),
});

const multiTransitionEntry = v.strictObject({
  from: text,
  event: text,
  to: text,
  guard: v.optional(text),
  requires: v.optional(multiTransitionRequires),
  ref: v.optional(extendedRef),
});

const stateFlag = v.strictObject({
  id: safeStateId,
  title: text,
  default: v.optional(v.boolean()),
  description: v.optional(text),
  set_when: v.optional(text),
  clear_when: v.optional(text),
  impact: v.optional(text),
});

type StateGraphLike = {
  initial?: string;
  terminal?: readonly string[];
  states?: readonly { name: string }[];
  creation_transitions?: readonly { to: string }[];
  transitions: readonly { from: string; to: string }[];
};

function knownStatesOf(
  graph: Pick<StateGraphLike, "creation_transitions" | "transitions">,
): Set<string> {
  return new Set<string>([
    ...graph.transitions.flatMap((edge) => [edge.from, edge.to]),
    ...(graph.creation_transitions ?? []).map((edge) => edge.to),
  ]);
}

function hasOnlyKnownStates(graph: StateGraphLike): boolean {
  const known = knownStatesOf(graph);
  if (graph.initial && !known.has(graph.initial)) return false;
  if (graph.terminal && !graph.terminal.every((state) => known.has(state)))
    return false;
  if (graph.states && !graph.states.every((s) => known.has(s.name)))
    return false;
  return true;
}

function hasNoOutgoingFromTerminal(
  graph: Pick<StateGraphLike, "terminal" | "transitions">,
): boolean {
  if (!graph.terminal) return true;
  const end = new Set(graph.terminal);
  return graph.transitions.every((edge) => !end.has(edge.from));
}

type TransitionRequiresLike = {
  axes?: Record<string, readonly string[]>;
  flags?: Record<string, boolean>;
};

function hasValidTransitionRequires(block: {
  creation_transitions?: readonly { requires?: TransitionRequiresLike }[];
  transitions?: readonly { requires?: TransitionRequiresLike }[];
  axes?: readonly {
    id: string;
    creation_transitions?: readonly {
      to: string;
      requires?: TransitionRequiresLike;
    }[];
    transitions: readonly {
      from: string;
      to: string;
      requires?: TransitionRequiresLike;
    }[];
  }[];
  flags?: readonly { id: string }[];
}): boolean {
  const flagIds = new Set((block.flags ?? []).map((flag) => flag.id));
  const axisStates = new Map<string, Set<string>>();
  for (const axis of block.axes ?? []) {
    axisStates.set(axis.id, knownStatesOf(axis));
  }
  const validateEdges = (
    edges: readonly { requires?: TransitionRequiresLike }[],
    currentAxisId?: string,
  ): boolean =>
    edges.every((edge) => {
      const req = edge.requires;
      if (!req) return true;
      if (req.flags) {
        for (const flagId of Object.keys(req.flags)) {
          if (!flagIds.has(flagId)) return false;
        }
      }
      if (req.axes) {
        for (const [axisId, states] of Object.entries(req.axes)) {
          if (axisId === currentAxisId) return false;
          const known = axisStates.get(axisId);
          if (!known || !states.every((state) => known.has(state))) {
            return false;
          }
        }
      }
      return true;
    });

  if (block.axes) {
    return block.axes.every(
      (axis) =>
        validateEdges(axis.creation_transitions ?? [], axis.id) &&
        validateEdges(axis.transitions, axis.id),
    );
  }
  return (
    validateEdges(block.creation_transitions ?? []) &&
    validateEdges(block.transitions ?? [])
  );
}

const stateGraphMetaFields = {
  initial: v.optional(text),
  terminal: v.optional(
    v.pipe(nonemptyStrings, v.check(unique, "終端状態が重複しています。")),
  ),
  states: v.optional(
    v.pipe(
      entries(stateDefinitionEntry),
      v.check(
        (rows) => unique(rows.map((s) => s.name)),
        "状態定義の name が重複しています。",
      ),
    ),
  ),
};

const stateFlagsField = v.optional(
  v.pipe(
    entries(stateFlag, maxStateFlags),
    v.check((flags) => distinctIds(flags), "フラグ ID が重複しています。"),
  ),
);

const stateDisplayBase = baseWithDisplay({
  view: v.optional(
    v.pipe(
      v.picklist(["simulator", "diagram", "table"]),
      v.description("初期表示モード（simulator / diagram / table）。"),
    ),
  ),
});

const stateAxis = v.pipe(
  v.strictObject({
    id: safeStateId,
    title: text,
    description: v.optional(text),
    ...stateGraphMetaFields,
    creation_transitions: v.optional(entries(multiCreationTransitionEntry)),
    transitions: v.pipe(v.array(multiTransitionEntry), v.minLength(1)),
  }),
  v.check(
    (axis) => hasOnlyKnownStates(axis),
    "初期状態・終端状態・状態定義には遷移表または作成遷移に現れる状態名を指定してください。",
  ),
  v.check(
    (axis) => hasNoOutgoingFromTerminal(axis),
    "終端状態から出ていく遷移は指定できません。",
  ),
  v.check(
    ({ initial, creation_transitions: creations, transitions: edges }) =>
      allStatesReachableFromStarts(initial, creations, edges),
    "初期状態または作成遷移から到達できない状態が遷移表に含まれています。",
  ),
);

const stateTransitionsSingle = v.pipe(
  v.strictObject({
    ...stateDisplayBase,
    type: v.literal("state_transitions"),
    mode: v.literal("single"),
    ...stateGraphMetaFields,
    creation_transitions: v.optional(
      v.pipe(
        entries(singleCreationTransitionEntry),
        v.description("エンティティ新規作成時の初期遷移一覧。"),
      ),
    ),
    transitions: v.pipe(
      v.array(singleTransitionEntry),
      v.minLength(1),
      v.description(
        "状態間の遷移ルール一覧（from / event / to / guard / requires）。",
      ),
    ),
    flags: stateFlagsField,
  }),
  v.description(
    "単一軸の状態遷移図・シミュレーター（初期/終端状態・作成遷移・補助フラグ）。",
  ),
  v.check(
    (b) => hasOnlyKnownStates(b),
    "初期状態・終端状態・状態定義には遷移表または作成遷移に現れる状態名を指定してください。",
  ),
  v.check(
    (b) => hasNoOutgoingFromTerminal(b),
    "終端状態から出ていく遷移は指定できません。",
  ),
  v.check(
    ({ initial, creation_transitions: creations, transitions: edges }) =>
      allStatesReachableFromStarts(initial, creations, edges),
    "初期状態または作成遷移から到達できない状態が遷移表に含まれています。",
  ),
  v.check(
    (b) => hasValidTransitionRequires(b),
    "遷移の requires に指定したフラグ ID がブロック内の定義と一致しません。",
  ),
);

const stateTransitionsMulti = v.pipe(
  v.strictObject({
    ...stateDisplayBase,
    type: v.literal("state_transitions"),
    mode: v.literal("multi"),
    axes: v.pipe(
      v.array(stateAxis),
      v.minLength(2, "axes には 2 件以上の状態軸を指定してください。"),
      v.maxLength(
        maxStateAxes,
        `axes は最大 ${maxStateAxes} 件まで指定できます。`,
      ),
      v.description("連動して変化する 2〜8 件の独立状態軸定義一覧。"),
      v.check((axes) => distinctIds(axes), "状態軸 ID が重複しています。"),
    ),
    flags: stateFlagsField,
  }),
  v.description(
    "複数軸の状態遷移図・シミュレーター（軸間の前提条件 requires・補助フラグ対応）。",
  ),
  v.check(
    (b) =>
      !b.flags ||
      unique([...b.axes.map((a) => a.id), ...b.flags.map((f) => f.id)]),
    "軸 ID とフラグ ID はブロック内で重複しないように指定してください。",
  ),
  v.check(
    (b) => hasValidTransitionRequires(b),
    "遷移の requires に指定した軸 ID・状態名・フラグ ID がブロック内の定義と一致しません（自軸参照や未定義参照はできません）。",
  ),
);

const transitions = v.variant("mode", [
  stateTransitionsSingle,
  stateTransitionsMulti,
]);

export const screenKinds = ["page", "modal", "drawer", "dialog"] as const;
export type ScreenKind = (typeof screenKinds)[number];
export const screenFlowViews = [
  "overview",
  "interactive",
  "focus",
  "matrix",
] as const;
export type ScreenFlowView = (typeof screenFlowViews)[number];
export const screenTransitionTriggers = [
  "ui",
  "auto",
  "timer",
  "system",
  "external",
  "browser",
] as const;
export type ScreenTransitionTrigger = (typeof screenTransitionTriggers)[number];
const screenKind = v.picklist(screenKinds);
const screenTransitionTrigger = v.picklist(screenTransitionTriggers);
const screenProgress = v.picklist(["todo", "in_progress", "done"]);
const positivePercent = v.pipe(v.number(), v.gtValue(0), v.maxValue(100));
const screenMockAction = v.pipe(
  v.strictObject({
    title: text,
    goto: id,
    tone: v.optional(v.picklist(["primary", "secondary", "danger"])),
    x: v.optional(percent),
    y: v.optional(percent),
  }),
  v.check(
    (a) => (a.x === undefined) === (a.y === undefined),
    "mock_actions の x と y はペアで指定してください。",
  ),
  v.metadata({
    dependentRequired: {
      x: ["y"],
      y: ["x"],
    },
  }),
);
const screenTransitionHotspot = v.pipe(
  v.strictObject({
    x: percent,
    y: percent,
    width: v.optional(positivePercent),
    height: v.optional(positivePercent),
    title: v.optional(text),
  }),
  v.check(
    (h) => (h.width === undefined) === (h.height === undefined),
    "hotspot の width と height はペアで指定してください。",
  ),
  v.metadata({
    dependentRequired: {
      width: ["height"],
      height: ["width"],
    },
  }),
);
const screenJourney = v.strictObject({
  id,
  title: text,
  description: v.optional(text),
  steps: v.pipe(v.array(id), v.minLength(2), v.maxLength(50)),
});
const screenTransition = v.pipe(
  v.strictObject({
    from: id,
    to: v.optional(id),
    to_ref: v.optional(extendedRef),
    to_title: v.optional(text),
    condition: text,
    action: v.optional(text),
    tone: v.optional(v.picklist(["normal", "error", "secondary"])),
    trigger: v.optional(screenTransitionTrigger),
    hotspot: v.optional(screenTransitionHotspot),
  }),
  v.check(
    (t) =>
      Boolean(t.to) !== Boolean(t.to_ref) &&
      (t.to_title === undefined || t.to_ref !== undefined),
    "遷移には同一ブロック内の to または外部参照 to_ref のどちらか一方を指定してください（to_title は to_ref 指定時のみ使用できます）。",
  ),
  v.check(
    (t) =>
      t.hotspot === undefined || t.trigger === undefined || t.trigger === "ui",
    "hotspot は画面操作による遷移（trigger: ui または省略時）のみ指定できます。",
  ),
  v.metadata({
    allOf: [
      {
        oneOf: [
          {
            required: ["to"],
            not: {
              anyOf: [{ required: ["to_ref"] }, { required: ["to_title"] }],
            },
          },
          {
            required: ["to_ref"],
            not: { required: ["to"] },
          },
        ],
      },
      {
        not: {
          required: ["hotspot", "trigger"],
          properties: {
            trigger: {
              enum: ["auto", "timer", "system", "external", "browser"],
            },
          },
        },
      },
    ],
  }),
);
const screenFlow = v.pipe(
  v.strictObject({
    ...baseWithDisplay({
      view: v.optional(
        v.pipe(
          v.picklist(screenFlowViews),
          v.description(
            "初期表示モード（overview / interactive / focus / matrix）。",
          ),
        ),
      ),
    }),
    type: v.literal("screen_flow"),
    initial: v.optional(
      v.pipe(id, v.description("最初に表示される起点画面の ID。")),
    ),
    groups: v.optional(
      v.pipe(
        entries(groupDefinition, maxScreenFlowGroups),
        v.description("画面を業務領域・機能群単位でまとめるグループ定義一覧。"),
        v.check(
          (groups) => distinctIds(groups),
          "グループ ID が重複しています。",
        ),
      ),
    ),
    screens: v.pipe(
      entries(
        v.strictObject({
          id,
          title: text,
          group: v.optional(id),
          scope: v.optional(itemScope),
          path: v.optional(text),
          kind: v.optional(screenKind),
          summary: v.optional(text),
          roles: v.optional(nonemptyStrings),
          ref: v.optional(extendedRef),
          progress: v.optional(screenProgress),
          asset: v.optional(specAssetFilename),
          preview: v.optional(v.strictObject({ heading: text, body: text })),
          mock_actions: v.optional(entries(screenMockAction, 20)),
        }),
        maxScreenFlowScreens,
      ),
      v.description("画面・モーダル・ドロワー・ダイアログの定義一覧。"),
    ),
    transitions: v.pipe(
      v.array(screenTransition),
      v.maxLength(maxScreenFlowTransitions),
      v.description("画面間の遷移条件・トリガー・ホットスポット一覧。"),
    ),
    journeys: v.optional(
      v.pipe(
        entries(screenJourney, 30),
        v.description(
          "代表的なユーザー導線をハイライト再生するジャーニー一覧。",
        ),
        v.check(
          (journeys) => distinctIds(journeys),
          "ジャーニー ID が重複しています。",
        ),
      ),
    ),
  }),
  v.description(
    "画面遷移図・対話型プレビュー（大規模領域マップ・紙芝居・マトリクス対応）。",
  ),
  v.check(({ screens }) => distinctIds(screens), "画面 ID が重複しています。"),
  v.check(
    ({ groups, screens }) => hasValidGroupRefs(groups, screens),
    "画面の group には groups で定義したグループ ID を指定してください。",
  ),
  v.check(({ screens, initial, transitions, journeys }) => {
    const ids = new Set(screens.map((s) => s.id));
    return (
      (!initial || ids.has(initial)) &&
      transitions.every(
        (t) => ids.has(t.from) && (t.to === undefined || ids.has(t.to)),
      ) &&
      screens.every((s) =>
        (s.mock_actions ?? []).every((a) => ids.has(a.goto)),
      ) &&
      (journeys ?? []).every((j) => j.steps.every((step) => ids.has(step)))
    );
  }, "初期画面・遷移・モック操作・ジャーニーの参照先には、このブロック内の画面 ID を指定してください。"),
);
const splitView = v.pipe(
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
const disclosure = v.pipe(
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

export const blockSchema = v.variant("type", [
  markdown,
  table,
  callout,
  links,
  image,
  html,
  diagram,
  embeddedDiagram,
  disclosure,
  checklist,
  questions,
  glossary,
  acceptanceCriteria,
  fieldDefinitions,
  decisionTable,
  apiOperation,
  dataModel,
  errorDefinition,
  eventContract,
  runbook,
  useCase,
  sloTargets,
  permissionMatrix,
  decisionRecord,
  configDefinitions,
  compare,
  codeTabs,
  transitions,
  screenFlow,
  splitView,
  requirements,
  architecture,
  swimlane,
  jobFlow,
  impactAnalysis,
  crudMatrix,
  recordLayout,
  dataFlow,
  reportLayout,
]);
export type Block = v.InferOutput<typeof blockSchema>;
export type BlockOf<T extends Block["type"]> = Extract<Block, { type: T }>;

/** `x-` followed by lowercase dotted segments, e.g. `x-gantt` or `x-acme.gantt`. */
export const extensionBlockTypePattern =
  /^x-[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)*$/;
export type ExtensionBlockType = `x-${string}`;

export function isExtensionBlockType(value: unknown): value is ExtensionBlockType {
  return typeof value === "string" && extensionBlockTypePattern.test(value);
}

const extensionProperties = v.pipe(
  v.record(v.string(), jsonValue),
  v.description("拡張ブロックの属性（検証しない任意の JSON 値）。"),
);

const extensionSection = v.strictObject({
  kind: v.pipe(
    v.string(),
    v.regex(/^[A-Za-z_][A-Za-z0-9_-]*$/),
    v.description("セクションの種類（[kind ...] の kind）。"),
  ),
  id: v.optional(v.pipe(v.string(), v.regex(/^[A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z][A-Za-z0-9_-]*)*$/))),
  key: v.optional(v.string()),
  title: v.optional(text),
  properties: v.optional(extensionProperties),
});

export const extensionBlockSchema = v.pipe(
  v.strictObject({
    type: v.pipe(
      v.custom<ExtensionBlockType>(isExtensionBlockType, "拡張ブロックの type は x- で始まる小文字の名前（例: x-acme.gantt）にしてください。"),
      v.description("拡張ブロックの種別（x- 接頭辞、ドット区切りで名前空間を付けられる）。"),
    ),
    id: base.id,
    title: base.title,
    properties: v.optional(extensionProperties),
    sections: v.optional(
      v.pipe(
        v.array(extensionSection),
        v.description("拡張ブロックの子セクション（記載順）。"),
      ),
    ),
  }),
  v.description(
    "標準 39 種以外の拡張ブロック。内容は検証せず保持し、レンダラーは汎用表示する。",
  ),
);
export type ExtensionBlock = v.InferOutput<typeof extensionBlockSchema>;
export type SpecBlock = Block | ExtensionBlock;

export function isExtensionBlock(block: SpecBlock): block is ExtensionBlock {
  return isExtensionBlockType(block.type);
}

/** Standard blocks are checked by their variant; `x-` types by the extension schema. */
export const specBlockSchema = v.lazy((input: unknown) =>
  input !== null &&
  typeof input === "object" &&
  isExtensionBlockType((input as { type?: unknown }).type)
    ? extensionBlockSchema
    : blockSchema,
);

function hasValidSplitViews(blocks: readonly SpecBlock[]): boolean {
  const byId = new Map(blocks.map((block) => [block.id, block]));
  for (const block of blocks) {
    if (block.type !== "split_view") continue;
    const left = byId.get(block.left);
    const right = byId.get(block.right);
    if (!left || !right) return false;
    if (left.type === "split_view" || right.type === "split_view") return false;
  }
  return true;
}

/**
 * Well-formed BCP 47 language tag (language, optional script, region and
 * variants). Private-use and grandfathered tags are not accepted.
 */
export const specLangPattern =
  /^[A-Za-z]{2,3}(?:-[A-Za-z]{4})?(?:-(?:[A-Za-z]{2}|[0-9]{3}))?(?:-(?:[A-Za-z0-9]{5,8}|[0-9][A-Za-z0-9]{3}))*$/;

const documentEntries = {
  version: v.pipe(
    v.literal(specDocumentVersion),
    v.description("仕様スキーマのバージョン（1 固定）。"),
  ),
  spec_key: v.pipe(
    id,
    v.description(
      "プロジェクト内でページを一意に識別するキー（spec:// 参照に使用）。",
    ),
  ),
  type: v.optional(
    v.pipe(
      v.string(),
      v.trim(),
      v.minLength(1),
      v.maxLength(specTypeMaxLength),
      v.description(
        "ページ種別（通常は spec、共通用語集は glossary、プロジェクト憲法は constitution、その他任意種別）。",
      ),
    ),
  ),
  group_key: v.optional(
    v.pipe(
      v.nullable(specGroupKeySchema),
      v.description(
        "プロジェクトに登録済みの書類の括りキー（未分類へ戻す場合は null）。",
      ),
    ),
  ),
  parent_key: v.optional(
    v.pipe(
      v.nullable(id),
      v.description("親ページの spec_key（ルートへ戻す場合は null）。"),
    ),
  ),
  sort_order: v.optional(
    v.pipe(
      v.number(),
      v.safeInteger(),
      v.description("同じ親配下での並び順（整数、昇順）。"),
    ),
  ),
  doc_status: v.optional(
    v.pipe(
      v.nullable(v.picklist(docStatuses)),
      v.description(
        "仕様書のライフサイクル状態（draft / proposed / active / on_hold / deprecated / rejected、解除は null）。",
      ),
    ),
  ),
  source_commit: v.optional(
    v.pipe(
      v.nullable(sourceCommitSchema),
      v.description(
        "仕様の基準となるコードのコミット SHA またはタグ（最大100文字、解除は null）。",
      ),
    ),
  ),
  title: v.pipe(text, v.description("ページのタイトル。")),
  description: v.optional(
    v.pipe(text, v.description("ページ冒頭に表示する概要説明。")),
  ),
  lang: v.optional(
    v.pipe(
      v.string(),
      v.maxLength(35, "lang は35文字以内で指定してください。"),
      v.regex(
        specLangPattern,
        "lang には BCP 47 の言語タグ（例: ja、en、zh-Hant-TW）を指定してください。",
      ),
      v.description("本文の自然言語（BCP 47 言語タグ）。表示時の言語指定に使う。"),
    ),
  ),
  blocks: v.pipe(
    v.array(specBlockSchema),
    v.minLength(1),
    v.description("ページを構成する本文ブロック一覧（標準 39 種と x- 拡張ブロック、記載順に表示）。"),
    v.check((blocks) => distinctIds(blocks), "ブロック ID が重複しています。"),
    v.check(
      (blocks) => hasValidSplitViews(blocks),
      "split_view の left・right には同一ページ内の split_view 以外のブロック ID を指定してください。",
    ),
  ),
};

/**
 * Only for generating the static JSON Schema: the standard block variant is
 * converted here and the `x-` extension definition is appended afterwards.
 */
export const standardBlocksDocumentSchema = v.pipe(
  v.strictObject({
    ...documentEntries,
    blocks: v.pipe(
      v.array(blockSchema),
      v.minLength(1),
      v.description(
        "ページを構成する本文ブロック一覧（標準 39 種と x- 拡張ブロック、記載順に表示）。",
      ),
    ),
  }),
  v.title("Jiku 仕様スキーマ (v1)"),
  v.description(
    "Jiku の仕様書1ページを定義するスキーマ（version: 1、39 種のコアブロックと x- 拡張ブロック。Jiku .jiku および JSON 表現で共通）。",
  ),
);

export const documentSchema = v.pipe(
  v.strictObject(documentEntries),
  v.title("Jiku 仕様スキーマ (v1)"),
  v.description(
    "Jiku の仕様書1ページを定義するスキーマ（version: 1、39 種のコアブロックと x- 拡張ブロック。Jiku .jiku および JSON 表現で共通）。",
  ),
);
export type SpecDocument = v.InferOutput<typeof documentSchema>;

type RuntimeSchemaNode = {
  type?: string;
  getter?: (input: unknown) => RuntimeSchemaNode;
  pipe?: readonly RuntimeSchemaNode[];
  wrapped?: RuntimeSchemaNode;
  item?: RuntimeSchemaNode;
  value?: RuntimeSchemaNode;
  entries?: Record<string, RuntimeSchemaNode>;
  key?: string;
  literal?: unknown;
  options?: readonly RuntimeSchemaNode[];
};

function unwrapSchemaNode(
  node: RuntimeSchemaNode | undefined,
): RuntimeSchemaNode | undefined {
  let cur = node;
  while (cur) {
    if (cur.pipe && cur.pipe.length > 0) {
      cur = cur.pipe[0];
    } else if (cur.wrapped) {
      cur = cur.wrapped;
    } else {
      break;
    }
  }
  return cur;
}

function variantLiteralValue(
  option: RuntimeSchemaNode,
  discriminatorKey: string,
): unknown {
  const unwrapped = unwrapSchemaNode(option);
  if (!unwrapped) return undefined;
  if (unwrapped.entries?.[discriminatorKey]) {
    return unwrapSchemaNode(unwrapped.entries[discriminatorKey])?.literal;
  }
  if (unwrapped.type === "variant" && unwrapped.options?.[0]) {
    return variantLiteralValue(unwrapped.options[0], discriminatorKey);
  }
  return undefined;
}

function selectVariantOption(
  node: RuntimeSchemaNode,
  value: unknown,
): RuntimeSchemaNode | undefined {
  if (node.type !== "variant" || !node.key || !node.options) return node;
  if (!value || typeof value !== "object") return undefined;
  const disc = (value as Record<string, unknown>)[node.key];
  if (disc === undefined) return undefined;
  for (const opt of node.options) {
    if (variantLiteralValue(opt, node.key) === disc) {
      return unwrapSchemaNode(opt);
    }
  }
  return undefined;
}

function resolveObjectEntriesAtParent(
  rootSchema: RuntimeSchemaNode,
  rawInput: unknown,
  segments: readonly (string | number)[],
): {
  entries?: Record<string, RuntimeSchemaNode>;
  variantKey?: string;
  variantLiterals?: string[];
} {
  const collectIntersectEntries = (
    node: RuntimeSchemaNode,
  ): Record<string, RuntimeSchemaNode> | undefined => {
    if (node.type !== "intersect" || !node.options?.length) return undefined;
    const merged: Record<string, RuntimeSchemaNode> = {};
    for (const opt of node.options) {
      const unwrapped = unwrapSchemaNode(opt);
      if (unwrapped?.entries) {
        Object.assign(merged, unwrapped.entries);
      }
    }
    return Object.keys(merged).length > 0 ? merged : undefined;
  };
  let schema = unwrapSchemaNode(rootSchema);
  let value: unknown = rawInput;
  for (const seg of segments) {
    if (!schema) return {};
    while (schema?.type === "lazy" && schema.getter) {
      schema = unwrapSchemaNode(schema.getter(value));
    }
    while (schema?.type === "variant") {
      const next = selectVariantOption(schema, value);
      if (!next) {
        const literals = (schema.options ?? [])
          .map((opt) => variantLiteralValue(opt, schema?.key ?? ""))
          .filter((val): val is string => typeof val === "string");
        return { variantKey: schema.key, variantLiterals: literals };
      }
      schema = next;
    }
    if (typeof seg === "number") {
      schema = unwrapSchemaNode(schema?.item);
      value = Array.isArray(value) ? value[seg] : undefined;
    } else {
      const entriesMap =
        schema?.entries ??
        (schema ? collectIntersectEntries(schema) : undefined);
      if (entriesMap && Object.hasOwn(entriesMap, seg)) {
        schema = unwrapSchemaNode(entriesMap[seg]);
      } else if (schema?.type === "record" && schema.value) {
        schema = unwrapSchemaNode(schema.value);
      } else {
        schema = undefined;
      }
      value =
        value && typeof value === "object" && Object.hasOwn(value, seg)
          ? (value as Record<string, unknown>)[seg]
          : undefined;
    }
  }
  while (schema?.type === "lazy" && schema.getter) {
    schema = unwrapSchemaNode(schema.getter(value));
  }
  while (schema?.type === "variant") {
    const next = selectVariantOption(schema, value);
    if (!next) {
      const literals = (schema.options ?? [])
        .map((opt) => variantLiteralValue(opt, schema?.key ?? ""))
        .filter((val): val is string => typeof val === "string");
      return { variantKey: schema.key, variantLiterals: literals };
    }
    schema = next;
  }
  const finalEntries =
    schema?.entries ?? (schema ? collectIntersectEntries(schema) : undefined);
  return finalEntries ? { entries: finalEntries } : {};
}

function extractKnownBlockType(
  rawInput: unknown,
  blockIndex: number,
): string | null {
  if (!rawInput || typeof rawInput !== "object") return null;
  const blocks = (rawInput as { blocks?: unknown }).blocks;
  if (!Array.isArray(blocks)) return null;
  const candidate = blocks[blockIndex];
  if (!candidate || typeof candidate !== "object") return null;
  const typeVal = (candidate as { type?: unknown }).type;
  if (typeof typeVal !== "string") return null;
  const blockOptions =
    (blockSchema as unknown as RuntimeSchemaNode).options ?? [];
  const exists = blockOptions.some(
    (opt) => variantLiteralValue(opt, "type") === typeVal,
  );
  return exists ? typeVal : null;
}

export function describeSpecDocumentValidationIssues(
  issues: readonly v.BaseIssue<unknown>[],
  rawInput: unknown,
  schema: RuntimeSchemaNode = documentSchema as unknown as RuntimeSchemaNode,
): { entries: { path: string; message: string }[]; hintLine?: string } {
  const hintedBlockTypes = new Set<string>();
  const entries = issues.map((issue) => {
    const dotPath = v.getDotPath(issue) ?? "document";
    const pathSegments = (issue.path ?? [])
      .map((item) => item.key)
      .filter(
        (key): key is string | number =>
          typeof key === "string" || typeof key === "number",
      );
    if (pathSegments[0] === "blocks" && typeof pathSegments[1] === "number") {
      const bt = extractKnownBlockType(rawInput, pathSegments[1]);
      if (bt) hintedBlockTypes.add(bt);
    }

    let hint = "";
    if (
      pathSegments.length > 0 &&
      (issue.expected === "never" ||
        issue.received === "undefined" ||
        issue.type === "strict_object" ||
        issue.type === "variant")
    ) {
      const parentSegments = pathSegments.slice(0, -1);
      const info = resolveObjectEntriesAtParent(
        schema,
        rawInput,
        parentSegments,
      );
      if (info.entries) {
        const allowedKeys = Object.keys(info.entries);
        if (allowedKeys.length > 0 && allowedKeys.length <= 20) {
          hint = `（許可キー: ${allowedKeys.join(", ")}）`;
        }
      } else if (info.variantKey && info.variantLiterals?.length) {
        hint = `（${info.variantKey} は ${info.variantLiterals.map((l) => `"${l}"`).join(" | ")} のいずれかを指定）`;
      }
    }
    return { path: dotPath, message: `${issue.message}${hint}` };
  });

  const hintLine =
    hintedBlockTypes.size > 0
      ? `ヒント: ブロック定義の詳細は spec/blocks.md または filterDocumentJsonSchema([${[...hintedBlockTypes].map((t) => `"${t}"`).join(", ")}]) で確認できます。`
      : undefined;
  return { entries, hintLine };
}

export function formatSpecDocumentValidationError(
  issues: readonly v.BaseIssue<unknown>[],
  rawInput: unknown,
  schema: RuntimeSchemaNode = documentSchema as unknown as RuntimeSchemaNode,
): string {
  const { entries, hintLine } = describeSpecDocumentValidationIssues(
    issues,
    rawInput,
    schema,
  );
  const lines = entries.map((entry) => `${entry.path}: ${entry.message}`);
  if (hintLine) lines.push(hintLine);
  return lines.join("\n");
}

// Earlier releases allowed arbitrary strings in the stored page type.
const storedDocumentSchema = v.strictObject({
  ...documentEntries,
  type: v.optional(v.string()),
});

export function parseSpecDocument(input: unknown): SpecDocument {
  return v.parse(storedDocumentSchema, input);
}

export function specDocumentIssues(input: unknown) {
  const result = v.safeParse(storedDocumentSchema, input);
  return (
    result.issues?.map((issue) => ({
      path: v.getDotPath(issue) ?? "document",
      message: issue.message,
    })) ?? []
  );
}

export function specBlockIssues(input: unknown) {
  const result = v.safeParse(specBlockSchema, input);
  return (
    result.issues?.map((issue) => ({
      path: v.getDotPath(issue) ?? "block",
      message: issue.message,
    })) ?? []
  );
}

const structuralBlockIssueTypes = new Set([
  "variant",
  "strict_object",
  "object",
  "record",
  "intersect",
  "tuple",
  "array",
  "string",
  "number",
  "boolean",
  "literal",
  "picklist",
  "never",
  "union",
]);

export function specBlockStructuralIssues(input: unknown) {
  const result = v.safeParse(specBlockSchema, input);
  return (
    result.issues
      ?.filter((issue) => structuralBlockIssueTypes.has(issue.type))
      .map((issue) => ({
        path: v.getDotPath(issue) ?? "block",
        message: issue.message,
      })) ?? []
  );
}
