import type { Locale } from "./i18n";

export type ExampleCategory = "showcase" | "large" | "catalog";

export type ExampleEntry = {
  /** URL-safe slug and output path relative to `dist/examples/` (without `.html`). */
  id: string;
  /** Path relative to repository root (`examples/...`). */
  sourcePath: string;
  category: ExampleCategory;
  featured?: boolean;
  showSource?: boolean;
  title: Record<Locale, string>;
  summary: Record<Locale, string>;
  tags: readonly string[];
};

export const EXAMPLE_ENTRIES: readonly ExampleEntry[] = [
  {
    id: "verify-quickstart",
    sourcePath: "examples/verify-quickstart.jiku",
    category: "showcase",
    featured: true,
    showSource: true,
    title: {
      ja: "0 トークン検証クイックスタート（判定表・不変条件・受入照合）",
      en: "0-Token Verification Quickstart (Japanese)",
    },
    summary: {
      ja: "自然言語の背景説明・閉ドメイン判定表・多軸状態遷移（禁止状態不変条件付き）・受入基準のクロス実行を 1 ページで体験できる代表例。",
      en: "Prose rationale, closed-domain decision table, multi-axis state machine with safety invariant, and cross-checked acceptance criteria.",
    },
    tags: ["decision_table", "state_transitions", "invariant", "acceptance_criteria"],
  },
  {
    id: "verify-quickstart.en",
    sourcePath: "examples/verify-quickstart.en.jiku",
    category: "showcase",
    showSource: true,
    title: {
      ja: "0 トークン検証クイックスタート（英語版）",
      en: "0-Token Verification Quickstart (English)",
    },
    summary: {
      ja: "英語 README 掲載のクイックスタート例。判定表・多軸状態遷移・不変条件・受入照合をソース対照付きで閲覧できます。",
      en: "The English README verification quickstart with closed domains, multi-axis invariants, and cross-checked acceptance cases.",
    },
    tags: ["decision_table", "state_transitions", "invariant", "en"],
  },
  {
    id: "jiku-showcase",
    sourcePath: "examples/jiku-showcase.jiku",
    category: "showcase",
    featured: true,
    title: {
      ja: "受注・決済ドメイン仕様書（総合見本）",
      en: "Order & Payment Domain Spec (Showcase)",
    },
    summary: {
      ja: "多軸状態遷移シミュレーター・購入画面遷移・物理/論理 ER 図・夜間ジョブフロー・CRUD 表を 1 ページに収めた代表作例。",
      en: "Multi-axis state simulator, checkout screen flow, physical & logical ER diagrams, nightly job flow, and CRUD matrix in one spec.",
    },
    tags: ["state_transitions", "screen_flow", "data_model", "job_flow", "crud_matrix"],
  },
  {
    id: "screen-layout",
    sourcePath: "examples/screen-layout.jiku",
    category: "showcase",
    featured: true,
    title: {
      ja: "画面レイアウト・項目採番・HTML モック連動",
      en: "Screen Layout, Auto-Numbering & HTML Mock",
    },
    summary: {
      ja: "CSS Grid 風の screen_layout ワイヤーフレーム、field_definitions の自動採番、split_view 双方向ホバー連動を体験できます。",
      en: "CSS Grid-inspired wireframes, flat/by_region auto-numbering, interactive split_view hover linking, and sandboxed HTML mocks.",
    },
    tags: ["screen_layout", "field_definitions", "split_view", "html"],
  },
  {
    id: "embedded-sensor",
    sourcePath: "examples/embedded-sensor.jiku",
    category: "showcase",
    featured: true,
    title: {
      ja: "温度センサーノードの組み込み設計",
      en: "Temperature Sensor Firmware Design (Embedded)",
    },
    summary: {
      ja: "タイミングチャート・レジスタビット定義・通信フレーム・タスク実行タイムライン・Flash メモリマップの 5 モードを網羅。",
      en: "All 5 embedded_diagram modes: timing waveforms, register/frame bitfields, task/ISR execution deadlines, memory maps, and protocols.",
    },
    tags: ["embedded_diagram", "timing", "bits", "execution", "memory"],
  },
  {
    id: "authoring-catalog",
    sourcePath: "examples/authoring-catalog.jiku",
    category: "showcase",
    featured: true,
    showSource: true,
    title: {
      ja: "標準 40 ブロック全記法カタログ（ソース対照付き）",
      en: "All 40 Standard Blocks Catalog (With Source)",
    },
    summary: {
      ja: "Jiku の標準 40 ブロックすべてを、入力 .jiku 原稿とレンダリング結果の 2 ペイン対照で一覧できる公式リファレンス作例。",
      en: "Every one of Jiku's 40 standard blocks shown side-by-side with its canonical .jiku source and rendered output.",
    },
    tags: ["all-40-blocks", "reference", "canonical"],
  },
  {
    id: "hello-jiku",
    sourcePath: "examples/hello-jiku.jiku",
    category: "showcase",
    showSource: true,
    title: {
      ja: "Hello Jiku（日本語・最小構成）",
      en: "Hello Jiku (Japanese Minimal)",
    },
    summary: {
      ja: "README 冒頭の導入フローチャートを生成する最小の .jiku ファイル（原稿ソース表示付き）。",
      en: "Minimal .jiku file that renders the README adoption flowchart, with source code alongside.",
    },
    tags: ["diagram", "minimal"],
  },
  {
    id: "hello-jiku.en",
    sourcePath: "examples/hello-jiku.en.jiku",
    category: "showcase",
    showSource: true,
    title: {
      ja: "Hello Jiku（英語・最小構成）",
      en: "Hello Jiku (English Minimal)",
    },
    summary: {
      ja: "英語 README 用の最小フローチャート作例（原稿ソース表示付き）。",
      en: "Minimal English adoption flowchart example from the README, with side-by-side source.",
    },
    tags: ["diagram", "minimal", "en"],
  },
  {
    id: "screen-flow-large",
    sourcePath: "examples/screen-flow-large.jiku",
    category: "large",
    featured: true,
    title: {
      ja: "大規模画面遷移図（検索・エリア俯瞰対応）",
      en: "Large-Scale Screen Flow (Search & Area Overview)",
    },
    summary: {
      ja: "多数の画面・ダイアログ・ユーザージャーニーをエリア俯瞰と検索でたどれる大規模画面遷移の作例。",
      en: "Multi-area screen transition graph with journey playback, search, and interactive inspector.",
    },
    tags: ["screen_flow", "large-scale", "journeys"],
  },
  {
    id: "data-model-large",
    sourcePath: "examples/data-model-large.jiku",
    category: "large",
    featured: true,
    title: {
      ja: "大規模物理 ER 図（SQL DDL・型出力対応）",
      en: "Large-Scale Physical ER Model (SQL & TS Export)",
    },
    summary: {
      ja: "多数テーブル間の外部キー・削除カスケード影響分析・SQL DDL / TypeScript 型自動生成を試せる大規模データモデル。",
      en: "Explore foreign keys, hop neighborhoods, delete cascade impact, and live SQL DDL / TypeScript export.",
    },
    tags: ["data_model", "large-scale", "sql-ddl"],
  },
  {
    id: "job-flow-large",
    sourcePath: "examples/job-flow-large.jiku",
    category: "large",
    title: {
      ja: "大規模ジョブ・バッチフロー",
      en: "Large-Scale Job & Batch Flow",
    },
    summary: {
      ja: "依存関係・ゲート条件・再実行境界・スケジュールタイムラインを可視化するバッチ設計作例。",
      en: "Complex batch pipeline with dependency gates, retry boundaries, and schedule timeline.",
    },
    tags: ["job_flow", "large-scale"],
  },
  {
    id: "infra-aws-gcp-queue",
    sourcePath: "examples/infra-aws-gcp-queue.jiku",
    category: "large",
    title: {
      ja: "AWS / GCP クラウド構成・環境差分",
      en: "AWS & GCP Cloud Architecture & Env Diff",
    },
    summary: {
      ja: "60 種の組み込みクラウドサービスアイコンと複数環境の構成差分表示を活用したインフラ仕様。",
      en: "Multi-cloud architecture leveraging Jiku's 60 built-in cloud service icons and environment diffing.",
    },
    tags: ["architecture", "aws", "gcp"],
  },
  {
    id: "invitations",
    sourcePath: "examples/invitations.jiku",
    category: "large",
    title: {
      ja: "招待機能仕様書（画像注釈・API・権限）",
      en: "Member Invitation Spec (Annotated UI & API)",
    },
    summary: {
      ja: "注釈付き画面キャプチャ・入力項目定義・API・状態遷移を組み合わせた実践的な機能仕様書。",
      en: "Practical feature spec combining annotated UI screenshots, field definitions, APIs, and states.",
    },
    tags: ["image", "field_definitions", "api_operation"],
  },
  {
    id: "patterns",
    sourcePath: "examples/patterns.jiku",
    category: "large",
    title: {
      ja: "設計パターン集（比較・ADR・チェックリスト）",
      en: "Specification Patterns (Compare, ADR & Checklist)",
    },
    summary: {
      ja: "比較表・意思決定記録（ADR）・設定一覧・コードタブ・チェックリストの組み合わせ例。",
      en: "Weighted comparisons, Architecture Decision Records, config matrices, code tabs, and checklists.",
    },
    tags: ["compare", "decision_record", "checklist"],
  },
  // 12-document Expense Approval Spec Catalog
  {
    id: "spec-catalog/CATALOG",
    sourcePath: "examples/spec-catalog/CATALOG.jiku",
    category: "catalog",
    title: { ja: "CATALOG — 仕様書カタログ目次", en: "CATALOG — Expense Spec Index" },
    summary: {
      ja: "経費精算システム 12 文書のハブページ。業務・実装・運用の各仕様へリンク。",
      en: "Entry hub linking all 12 cross-referenced expense approval specifications.",
    },
    tags: ["links", "catalog"],
  },
  {
    id: "spec-catalog/WF-001",
    sourcePath: "examples/spec-catalog/WF-001.jiku",
    category: "catalog",
    title: { ja: "WF-001 — ワークフロー", en: "WF-001 — Workflow & State Transitions" },
    summary: {
      ja: "申請者・承認者・運用者の引き渡しと、差し戻し・再提出の状態遷移。",
      en: "Role handoffs and expense claim state transitions including return and resubmit.",
    },
    tags: ["diagram", "state_transitions"],
  },
  {
    id: "spec-catalog/UC-001",
    sourcePath: "examples/spec-catalog/UC-001.jiku",
    category: "catalog",
    title: { ja: "UC-001 — ユースケース", en: "UC-001 — Use Case" },
    summary: {
      ja: "事前条件・基本手順・例外フロー・事後条件を構造化記述。",
      en: "Preconditions, main flow, exception branches, and postconditions.",
    },
    tags: ["use_case"],
  },
  {
    id: "spec-catalog/RULE-001",
    sourcePath: "examples/spec-catalog/RULE-001.jiku",
    category: "catalog",
    title: { ja: "RULE-001 — 業務ルール・権限", en: "RULE-001 — Business Rules & RBAC" },
    summary: {
      ja: "本人承認の禁止・楽観ロック ADR・判定表・ロール別権限表。",
      en: "Decision table, RBAC permission matrix, and optimistic locking ADR.",
    },
    tags: ["decision_table", "permission_matrix", "decision_record"],
  },
  {
    id: "spec-catalog/UI-001",
    sourcePath: "examples/spec-catalog/UI-001.jiku",
    category: "catalog",
    title: { ja: "UI-001 — 画面仕様", en: "UI-001 — Screen Specification" },
    summary: {
      ja: "画面モック・表示操作条件・呼び出す API への型付きリンク。",
      en: "Screen preview, field conditions, and typed references to backend APIs.",
    },
    tags: ["html", "field_definitions"],
  },
  {
    id: "spec-catalog/API-001",
    sourcePath: "examples/spec-catalog/API-001.jiku",
    category: "catalog",
    title: { ja: "API-001 — HTTP API 仕様", en: "API-001 — HTTP API Operation" },
    summary: {
      ja: "認証、リクエスト/レスポンス型と例、200・403・409 応答、curl 生成。",
      en: "Auth, typed request/response schemas, 200/403/409 responses, and live curl builder.",
    },
    tags: ["api_operation"],
  },
  {
    id: "spec-catalog/DB-001",
    sourcePath: "examples/spec-catalog/DB-001.jiku",
    category: "catalog",
    title: { ja: "DB-001 — データベース仕様", en: "DB-001 — Database Schema" },
    summary: {
      ja: "ER 図、カラム定義、複合主キー、一意索引、外部キー制約。",
      en: "ER diagram, column definitions, composite keys, unique indexes, and foreign keys.",
    },
    tags: ["data_model"],
  },
  {
    id: "spec-catalog/ERR-001",
    sourcePath: "examples/spec-catalog/ERR-001.jiku",
    category: "catalog",
    title: { ja: "ERR-001 — エラー仕様", en: "ERR-001 — Error Definitions" },
    summary: {
      ja: "エラーコード、ユーザー表示文言、HTTP ステータス、再試行条件。",
      en: "Error codes, user-facing messages, HTTP status codes, and retry policies.",
    },
    tags: ["error_definition"],
  },
  {
    id: "spec-catalog/JOB-001",
    sourcePath: "examples/spec-catalog/JOB-001.jiku",
    category: "catalog",
    title: { ja: "JOB-001 — バッチ仕様", en: "JOB-001 — Batch Job Specification" },
    summary: {
      ja: "実行時刻、48 時間境界、再実行単位を構造化定義。",
      en: "Schedule, 48-hour threshold boundary, and idempotent retry unit.",
    },
    tags: ["job_flow"],
  },
  {
    id: "spec-catalog/EVT-001",
    sourcePath: "examples/spec-catalog/EVT-001.jiku",
    category: "catalog",
    title: { ja: "EVT-001 — 外部連携・イベント", en: "EVT-001 — Event Contract" },
    summary: {
      ja: "配送トポロジー、冪等キー、重複処理と再送ポリシー。",
      en: "Event topology, idempotency key, deduplication, and delivery retries.",
    },
    tags: ["event_contract"],
  },
  {
    id: "spec-catalog/NFR-001",
    sourcePath: "examples/spec-catalog/NFR-001.jiku",
    category: "catalog",
    title: { ja: "NFR-001 — 非機能要件", en: "NFR-001 — SLO & Non-Functional Targets" },
    summary: {
      ja: "性能目標・エラーバジェット試算・監査ログ保持要件。",
      en: "Latency/availability SLOs, error budget calculator, and audit retention.",
    },
    tags: ["slo_targets"],
  },
  {
    id: "spec-catalog/OPS-001",
    sourcePath: "examples/spec-catalog/OPS-001.jiku",
    category: "catalog",
    title: { ja: "OPS-001 — 運用・復旧手順", en: "OPS-001 — Operations Runbook" },
    summary: {
      ja: "アラート切り分け、変数差し込みコマンド、対話型チェックリスト。",
      en: "Alert triage, variable-substituted commands, and interactive recovery checklist.",
    },
    tags: ["runbook"],
  },
  {
    id: "spec-catalog/TEST-001",
    sourcePath: "examples/spec-catalog/TEST-001.jiku",
    category: "catalog",
    title: { ja: "TEST-001 — テスト仕様", en: "TEST-001 — Acceptance Criteria & Tests" },
    summary: {
      ja: "権限・競合・境界・再実行の期待結果と判定表クロス検証ケース。",
      en: "Acceptance scenarios verified against decision tables and edge boundaries.",
    },
    tags: ["acceptance_criteria"],
  },
];
