import type { ErrorRetry } from "./contracts";
import type { ComponentStatus, DataFlowStageKind } from "./design-blocks";
import type {
  CalloutTone,
  DecisionHitPolicy,
  ItemScope,
  OpenQuestionStatusValue,
  ScreenKind,
  ScreenLayoutRegionKind,
  ScreenTransitionTrigger,
} from "./document";
export const JSON_MEDIA_TYPE = "application/json";

export const calloutToneLabels = {
  info: "補足",
  warning: "注意",
  danger: "重要",
} as const satisfies Record<CalloutTone, string>;

export const openQuestionStatusLabels = {
  open: "未解決",
  in_progress: "検討中",
  resolved: "解決済み",
} as const satisfies Record<OpenQuestionStatusValue, string>;
export type OpenQuestionStatus = OpenQuestionStatusValue;

export const decisionRecordStatuses = [
  "proposed",
  "accepted",
  "deprecated",
  "superseded",
] as const;
export type DecisionRecordStatus = (typeof decisionRecordStatuses)[number];
export const decisionRecordStatusLabels = {
  proposed: "提案中",
  accepted: "採用",
  deprecated: "非推奨",
  superseded: "置換済み",
} as const satisfies Record<DecisionRecordStatus, string>;

export const decisionHitPolicyLabels = {
  first: "最初の1件（first）",
  unique: "一意（unique）",
  any: "同一結果（any）",
  collect: "全件収集（collect）",
} as const satisfies Record<DecisionHitPolicy, string>;

export const componentStatusLabels = {
  current: "現行",
  planned: "予定",
  deprecated: "廃止予定",
} as const satisfies Record<ComponentStatus, string>;

export const dataFlowStageKindLabels = {
  input: "入力",
  api: "API",
  transform: "変換・検証",
  store: "永続化",
  queue: "非同期キュー",
  external: "外部連携",
  output: "出力・通知",
} as const satisfies Record<DataFlowStageKind, string>;

export const screenKindLabels = {
  page: "ページ",
  modal: "モーダル",
  drawer: "ドロワー",
  dialog: "ダイアログ",
} as const satisfies Record<ScreenKind, string>;

export const screenLayoutRegionKindLabels = {
  header: "ヘッダー",
  toolbar: "ツールバー",
  form: "フォーム",
  table: "一覧表",
  card: "カード",
  summary: "サマリー",
  actions: "操作",
  sidebar: "サイドバー",
  footer: "フッター",
  custom: "カスタム HTML",
} as const satisfies Record<ScreenLayoutRegionKind, string>;

export {
  cloudServiceCatalog,
  connectionTransportLabels,
  infraNodeKindLabels,
  jobKindLabels,
  tableScopeLabels,
} from "./cloud-services";

export const screenScopeLabels = {
  local: "グループ画面",
  shared: "共通ハブ",
} as const satisfies Record<ItemScope, string>;

export const screenTransitionTriggerLabels = {
  ui: "画面操作",
  auto: "自動・認可ガード",
  timer: "タイマー・失効",
  system: "システム・エラー",
  external: "外部・通知・リンク",
  browser: "ブラウザ・URL",
} as const satisfies Record<ScreenTransitionTrigger, string>;

export const errorRetryLabels = {
  none: "同じ要求の再試行は不可",
  after_correction: "内容・状態の確認後に再試行",
  after_recovery: "復旧後に再試行",
} as const satisfies Record<ErrorRetry, string>;

export const errorDefinitionFieldLabels = {
  code: "コード",
  cause: "発生条件",
  audience: "通知先",
  message: "表示・通知文言",
  retry: "再試行",
  recovery: "対処",
} as const;

export type NumberedPageMeta = {
  specKey: string;
  title: string;
  chapter?: string;
};

export type BacklinkItem = {
  specKey: string;
  title: string;
  chapter?: string;
  anchors: string[];
};

export type GlossaryEntry = {
  specKey: string;
  blockId: string;
  termId?: string;
  term: string;
  definition: string;
  codeNames?: string[];
  aliases?: string[];
  avoid?: string[];
  avoidNotes?: Record<string, string>;
};

export type SpecContext = {
  backlinks: BacklinkItem[];
  linkLabels: Record<string, string>;
  glossary: GlossaryEntry[];
};

export function formatSpecLabel(
  title: string,
  chapter?: string,
  blockTitle?: string,
) {
  const pageLabel = chapter ? `${chapter}. ${title}` : title;
  return blockTitle ? `${pageLabel} / ${blockTitle}` : pageLabel;
}

export function lookupAvoidNote(
  notes: Readonly<Record<string, string>> | undefined,
  word: string,
): string | undefined {
  return notes && Object.hasOwn(notes, word) ? notes[word] : undefined;
}

export function formatAvoidWord(
  word: string,
  notes?: Readonly<Record<string, string>>,
): string {
  const note = lookupAvoidNote(notes, word);
  return note ? `${word}（${note}）` : word;
}

export function formatGlossaryExtras(
  entry: {
    codeNames?: readonly string[];
    aliases?: readonly string[];
    avoid?: readonly string[];
    avoidNotes?: Readonly<Record<string, string>>;
  },
  formatCodeName: (name: string) => string = (name) => name,
): string[] {
  const extras: string[] = [];
  if (entry.codeNames?.length) {
    extras.push(
      `コード上の名前: ${[...new Set(entry.codeNames)].map(formatCodeName).join("、")}`,
    );
  }
  if (entry.aliases?.length) extras.push(`別名: ${entry.aliases.join("、")}`);
  if (entry.avoid?.length) {
    extras.push(
      `使用を避ける表記: ${entry.avoid
        .map((word) => formatAvoidWord(word, entry.avoidNotes))
        .join("、")}`,
    );
  }
  return extras;
}

export function formatGlossaryHint(
  entry: Pick<
    GlossaryEntry,
    "definition" | "codeNames" | "aliases" | "avoid" | "avoidNotes"
  >,
) {
  return [entry.definition, ...formatGlossaryExtras(entry)].join(" / ");
}
