export type ExampleCategory = "featured" | "catalog" | "scale" | "markdown";

export type ExampleEntry = {
  id: string;
  sourcePath: string;
  category: ExampleCategory;
  featured?: boolean;
  title: { ja: string; en: string };
  summary: { ja: string; en: string };
  tags: readonly string[];
};

export const EXAMPLE_ENTRIES: readonly ExampleEntry[] = [
  {
    id: "verify-quickstart",
    sourcePath: "examples/verify-quickstart.jiku",
    category: "featured",
    featured: true,
    title: {
      ja: "0 トークン検証クイックスタート（日本語）",
      en: "0-Token Verification Quickstart (JP)",
    },
    summary: {
      ja: "送料判定表・多軸状態遷移（禁止状態 invariant 付き）・受入基準の自動照合を 1 ページで体験。",
      en: "Shipping decision table, multi-axis state machine with invariants, and cross-checked acceptance cases.",
    },
    tags: ["decision_table", "state_transitions", "acceptance_criteria"],
  },
  {
    id: "verify-quickstart-en",
    sourcePath: "examples/verify-quickstart.en.jiku",
    category: "featured",
    featured: true,
    title: {
      ja: "0 トークン検証クイックスタート（英語）",
      en: "0-Token Verification Quickstart (EN)",
    },
    summary: {
      ja: "英語の業務ルールで 0 トークンモデル検査・判定表網羅チェック・テストオラクル抽出を確認。",
      en: "English-language quickstart demonstrating 0-token model checking, decision-table coverage, and test oracles.",
    },
    tags: ["decision_table", "state_transitions", "acceptance_criteria"],
  },
  {
    id: "order-spec",
    sourcePath: "examples/order-spec.md",
    category: "markdown",
    featured: true,
    title: {
      ja: "Markdown 埋め込み Jiku 仕様（order-spec.md）",
      en: "Markdown-Embedded Jiku Spec (order-spec.md)",
    },
    summary: {
      ja: "既存の Markdown 文書に ```jiku フェンスで判定表・多軸状態遷移・受入基準を埋め込み検証する実例。",
      en: "Standard Markdown document embedding verifiable decision tables, state transitions, and acceptance cases in fenced jiku blocks.",
    },
    tags: ["markdown", "decision_table", "state_transitions", "&#id"],
  },
  {
    id: "jiku-showcase",
    sourcePath: "examples/jiku-showcase.jiku",
    category: "featured",
    featured: true,
    title: {
      ja: "受注・決済ドメイン仕様（標準 6 ブロック＋拡張）",
      en: "Order & Payment Showcase (All 6 Standard Blocks + x-)",
    },
    summary: {
      ja: "Core 4 ブロック＋Contracts 2 ブロック＋x- 拡張ブロックのすべてを 1 ファイルで示すリファレンス。",
      en: "Complete reference covering all 4 Core Behavior blocks, 2 Official Contract blocks, and an x- extension block.",
    },
    tags: ["state_transitions", "decision_table", "permission_matrix", "api_operation", "data_model"],
  },
  {
    id: "data-model-large",
    sourcePath: "examples/data-model-large.jiku",
    category: "scale",
    title: {
      ja: "大規模物理 ER 図（8 ドメイン・64 テーブル）",
      en: "Large-Scale Physical Data Model (8 Domains, 64 Tables)",
    },
    summary: {
      ja: "EC プラットフォーム 64 テーブル・外部キー整合性・SQL DDL エクスポートのスケール検証。",
      en: "64-table e-commerce schema validating foreign-key integrity and SQL DDL contract export at scale.",
    },
    tags: ["data_model", "sql-ddl"],
  },
  {
    id: "spec-catalog/RULE-001",
    sourcePath: "examples/spec-catalog/RULE-001.jiku",
    category: "catalog",
    title: {
      ja: "経費承認の業務ルール・権限・状態遷移 (RULE-001)",
      en: "Expense Approval Rules, RBAC & Lifecycle (RULE-001)",
    },
    summary: {
      ja: "状態遷移・判定表・RBAC 権限表・受入基準を横断参照するカタログ作例。",
      en: "Cross-referenced lifecycle, approval rules, RBAC permissions, and acceptance criteria.",
    },
    tags: ["state_transitions", "decision_table", "permission_matrix", "acceptance_criteria"],
  },
  {
    id: "spec-catalog/API-001",
    sourcePath: "examples/spec-catalog/API-001.jiku",
    category: "catalog",
    title: {
      ja: "経費申請の承認 API (API-001)",
      en: "Expense Approval HTTP API (API-001)",
    },
    summary: {
      ja: "OpenAPI 3.1 エクスポート・ドリフト検出に対応した API 契約仕様。",
      en: "HTTP API contract supporting OpenAPI 3.1 export and contract drift detection.",
    },
    tags: ["api_operation", "openapi"],
  },
  {
    id: "spec-catalog/DB-001",
    sourcePath: "examples/spec-catalog/DB-001.jiku",
    category: "catalog",
    title: {
      ja: "経費申請と通知キューのデータ定義 (DB-001)",
      en: "Expense & Reminder Data Model (DB-001)",
    },
    summary: {
      ja: "SQL DDL エクスポート・ドリフト検出に対応した物理データモデル。",
      en: "Physical data model supporting SQL DDL export and schema drift detection.",
    },
    tags: ["data_model", "sql-ddl"],
  },
];
