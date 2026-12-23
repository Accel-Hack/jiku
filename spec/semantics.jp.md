# Jiku 形式意味論・検証証明書仕様

[English](semantics.en.md) · [日本語](semantics.jp.md)

本書は、Jiku の宣言的ブロックに対する**決定論的・非チューリング完全な形式意味論**と、検証結果を改ざん検知可能な形で記録する**SHA-256 検証証明書（Verification Certificate）**の規範を定めます。Layer 1 コア構文（4 プリミティブ）は変更せず、外部ソルバーバイナリや汎用式言語を導入しません（[設計根拠](./rationale.jp.md)・[4 層アーキテクチャ](./layers.jp.md)）。

```mermaid
flowchart LR
  SRC["Jiku / Markdown 仕様"]
  L1["Layer 1 構文解析<br/>正規 AST"]
  L3["Layer 3 ブロック変換<br/>閉じたスキーマ"]
  DT["判定表 記号分割ソルバー<br/>重複・欠落・冗長・同値"]
  SM["状態機械 モデル検査<br/>BFS / 純 Rust ROBDD"]
  XB["クロスブロック整合検査<br/>ガード・権限・SoD・Enum"]
  CERT["SHA-256 検証証明書<br/>verified / failed / incomplete"]
  SRC --> L1
  L1 --> L3
  L3 --> DT
  L3 --> SM
  L3 --> XB
  DT --> CERT
  SM --> CERT
  XB --> CERT
```

| 対象領域 | 数学モデル | 検証対象 | 不完全時の扱い |
| --- | --- | --- | --- |
| `decision_table` | 有限分割領域の直積・記号集合演算 | 衝突・未カバー・包含（死んだ行）・同値性・差分領域 | `truncated = true`（`incomplete`） |
| `state_transitions` | 有限ラベル付き遷移系（LTS）と ROBDD | `forbid`・`precedence`・`eventually`・`irreversible`・デッドロック | `truncated = true`（`incomplete`） |
| クロスブロック結合 | 状態遷移 × 判定表 × 権限 × 物理列 `ref` | 充足不能ガード・無権限死遷移・職務分掌（SoD）・列 Enum 乖離 | 参照未解決は失敗または未検証 |
| API 契約部分型 | 保守的 JSON Schema 包含判定（3 値論理） | 破壊的スキーマ変更の健全な検出 | `incomplete`（保守的保留） |
| 検証証明書 | FIPS 180-4 SHA-256 正規 JSON ダイジェスト | 原稿・ソルバー・判定の決定論的改ざん検知 | 時刻等の非決定要素を含めない |

## 1. 適用範囲と設計原則

Jiku の形式検証は「**AI が書き、機械が検証し、人が決める**」ワークフローの機械検証層を担います。すべての検証は 0-Token・決定論的・停止保証付きで実行されます。

- **R-1**（**MUST**）形式検証は Layer 3（カタログ）および Layer 4（ツール）に閉じて定義し、Layer 1 コア構文に式言語・変数束縛・再帰・任意ループを追加してはならない（MUST NOT）。
- **R-2**（**MUST**）同一の仕様入力および検証設定に対して、ネイティブ実装・WASM 実装・ホスト実装は同一の判定（`verified` / `failed` / `incomplete`）を返さなければならない（MUST）。

| 原則 | 規範的制約 | 目的 |
| --- | --- | --- |
| 停止性保証 | 全検証手続きは有限領域または明示的ノード／状態上限で必ず終了する | CI・エディタ・MCP の応答遅延とハングを防止 |
| 健全な不完全報告 | 上限到達時は黙殺せず `truncated = true` と `complete = false` を明示する | 「未検査」を「証明済み」と誤認させない |
| 反例優先 | 違反検出時は再現可能な具体入力または最短遷移トレースを必ず返す | 人の意思決定と実装テストに直結させる |

## 2. 判定表の記号意味論

`decision_table` の各条件列 $c_j$ に対し、表中の全リテラル・数値区間（`<`, `<=`, `>`, `>=`, `!=`, `a..b`, `a..<b`）・複数値リストおよび `condition_domains` から、互いに素な基本領域（elementary region）の有限分割 $P_j = \{r_{j,1}, \dots, r_{j,k_j}\}$ を構築します。

| 演算・性質 | 形式定義 | 対応 lint ルール |
| --- | --- | --- |
| 行の充足集合 $\llbracket R_i \rrbracket$ | 各列でセル述語に一致する基本領域の直積 $\prod_j \{r \in P_j \mid r \models R_{i,j}\}$ | — |
| 衝突（Conflict） | `unique` で $\llbracket R_i \rrbracket \cap \llbracket R_k \rrbracket \neq \emptyset$（`any` は出力不一致時のみ） | `decision_table_conflict` |
| 未カバー（Gap） | $\left(\prod_j P_j\right) \setminus \bigcup_i \llbracket R_i \rrbracket \neq \emptyset$ | `decision_table_gap` |
| 包含・死んだ行（Subsumed） | `first` 方針で $\llbracket R_i \rrbracket \subseteq \bigcup_{k < i} \llbracket R_k \rrbracket$、または空集合の行 | `decision_table_subsumed_rule` |
| 記号同値性（Equivalence） | すべての基本領域タプルで評価結果集合が一致すること | 差分・同値検証 API |

- **R-3**（**MUST**）基本領域の分割と集合差は、セルの表現形式（単一値・区間・複数値リスト・ワイルドカード `*`）に依存せず意味的に厳密でなければならない（MUST）。ノード上限を超過した場合は `truncated = true` を設定し、`decision_table_gap_truncated` として未検証範囲を報告しなければならない（MUST）。
- **R-4**（**MUST**）`hit_policy = first` のもとで先行行の和集合に完全に覆われる後続行、または矛盾する数値区間により充足集合が空になる行は、`decision_table_subsumed_rule` として検出しなければならない（MUST）。

## 3. 状態機械の遷移系と時相不変条件

`state_transitions` ブロックは有限ラベル付き遷移系 $M = (S, s_0, \Sigma, \to, F)$ を定義します。状態 $s \in S$ は各軸の現在状態（単一軸モードでは暗黙の軸 ID `main`）とブールフラグ集合の組です。

```mermaid
flowchart LR
  S0["初期状態 s0"]
  BFS["明示 BFS 探索<br/>最短反例トレース生成"]
  ROBDD["純 Rust ROBDD 記号到達探索<br/>2,048 状態超を厳密証明"]
  INV["時相不変条件検査<br/>forbid / precedence / eventually / irreversible"]
  S0 --> BFS
  BFS -->|上限超過| ROBDD
  BFS --> INV
  ROBDD --> INV
```

| 不変条件種別 | 直観的意味（CTL / LTL 相当） | 違反時の反例形式 |
| --- | --- | --- |
| `forbid` | $AG(\neg \varphi)$：禁止述語 $\varphi$ を満たす状態に決して到達しない | 初期状態から $\varphi$ 状態への最短遷移列 |
| `precedence` | $\neg (\neg \text{requires} \; U \; \text{target})$：`target` 到達前に必ず `requires` を経由する | `requires` を一度も経由せず `target` に至る最短遷移列 |
| `eventually` | $AG(\text{from} \to EF(\text{target}))$：`from` 状態から常に `target` へ到達可能である | `from` 到達後に `target` へ戻れないトラップ状態への遷移列 |
| `irreversible` | $AG(\text{when} \to AG(\neg \text{forbid\_after}))$（`forbid_after` 省略時は $AG(\text{when})$）：一度 `when` に入ると離脱・逆行しない | `when` 到達後に `forbid_after`（または `when` 外）へ遷移する遷移列 |

- **R-5**（**MUST**）`precedence`・`eventually`・`irreversible` の 3 種の時相不変条件は、`forbid` と同等に `[invariant #id]` 内で宣言でき、違反時は `state_invariant_violation` として具体的な反例トレースを報告しなければならない（MUST）。
- **R-6**（**MUST**）明示 BFS の状態上限（既定 2,048 状態）を超える状態機械に対しては、記号モデル検査（ROBDD 固定点計算）へ自動フォールバックし、ノード上限内で到達可能集合と不変条件を厳密判定しなければならない（MUST）。記号探索も上限に達した場合に限り `truncated = true`（`state_space_truncated`）を報告する（MUST）。

## 4. クロスブロック形式検証の意味論

Jiku は単一ブロック内の整合だけでなく、標準ブロック間の宣言的参照（[ブロック仕様](./blocks.jp.md)・[変換・lint 仕様](./lowering.jp.md)）を横断して形式検証します。

| 結合対象 | 検証内容 | 対応 lint ルール |
| --- | --- | --- |
| `state_transitions` × `decision_table` | 遷移の `decision_ref` / `decision_outcome` が判定表の到達可能出力として充足可能か | `cross_block_unsatisfiable_guard` |
| `state_transitions` × `permission_matrix` | 遷移の `allowed_roles` と権限マトリクスの積集合に、実行可能なロールが 1 つ以上存在するか | `cross_block_permission_dead_transition` |
| `state_transitions` × 権限（SoD） | 単一ロールのみで開始から終了まで完結してはならない職務分掌制約や禁止ロール到達性の検査 | `cross_block_sod_violation` |
| `data_model` × `state_transitions` | 物理テーブル列の `ref`（状態軸参照）に対する Enum 値集合が状態集合を網羅しているか | `cross_block_state_enum_mismatch` |

- **R-7**（**MUST**）クロスブロック検証で検出された不整合（充足不能ガード・無権限死遷移・職務分掌違反・物理列 Enum 乖離）は、単一ファイル検証および複数ページ検証のいずれにおいても決定論的に報告されなければならない（MUST）。

## 5. API 契約の部分型判定意味論

`api_operation` および契約変更レビューにおける JSON Schema の包含判定 $A \sqsubseteq B$（スキーマ $A$ を満たすすべての JSON 値がスキーマ $B$ も満たすか）は、3 値論理 `{true, false, incomplete}` で定義します。

| 返却値 | 意味 | 扱う代表的な構築子 |
| --- | --- | --- |
| `true` | 数学的に $A \sqsubseteq B$ が証明された（破壊的変更なし） | 真偽スキーマ、`type` 配列ユニオン、`const`、`enum`、数値・文字列・配列・オブジェクト境界、`additionalProperties`、`allOf` / `anyOf` / `oneOf` |
| `false` | $A \setminus B \neq \emptyset$ となる反例が存在する（破壊的変更あり） | 必須プロパティ増加、値域縮小、許可型削除、要素上限縮小など |
| `incomplete` | 決定不能または未対応の制約を含み、健全性のため保守的に保留 | `multipleOf` などの算術剰余制約、未展開 `$ref` |

- **R-8**（**MUST**）契約部分型判定は**健全（sound）**でなければならず、`true` を返すのは $A \sqsubseteq B$ が数学的に保証される場合に限る（MUST）。未対応または決定不能な制約に対して `true` を誤報してはならず、`incomplete` を返さなければならない（MUST）。

## 6. 検証証明書と完全性契約

`jiku verify` および証明書生成 API は、仕様原稿の検証結果を改ざん検知可能な JSON 形式の **Verification Certificate（v1）** として出力します（[ツール連携仕様](./tooling.jp.md)）。

| フィールド | 型 | 意味 |
| --- | --- | --- |
| `certificate_version` | `integer` (`1`) | 証明書スキーマ版番号 |
| `jiku_version` | `string` | 検証を実行した Jiku エンジン版番号 |
| `spec_key` | `string?` | 対象仕様の `spec_key`（構文エラー時は省略可） |
| `source_sha256` | `string` (64 hex) | 入力仕様 UTF-8 バイト列の FIPS 180-4 SHA-256 ダイジェスト |
| `verdict` | `"verified" \| "failed" \| "incomplete"` | 総合判定（エラー・違反ありは `failed`、違反なし＋未検証ありは `incomplete`、全証明完了のみ `verified`） |
| `complete` | `boolean` | `unchecked` が空であり全探索が完了したとき `true` |
| `valid` | `boolean` | 構文・スキーマ・厳格 TBD 検査を通過したとき `true` |
| `solver` | `object` | 使用エンジン識別子（`decision_engine`, `state_engine`, `cross_block_engine`） |
| `decision_tables` / `state_machines` | `array` | 各ブロックの証明手法（`symbolic_partition` / `explicit_bfs` / `symbolic_bdd` 等）・領域数・証明済み不変条件一覧 |
| `cross_block_findings` / `checked_*` | `integer` | クロスブロック違反件数および検査済みガード・権限・Enum 件数 |
| `unchecked` | `string[]` | 打ち切り・構文不正により検証できなかった項目の一覧 |
| `certificate_sha256` | `string` (64 hex) | `certificate_sha256` を除く正規 JSON ペイロードの SHA-256 ダイジェスト |

- **R-9**（**MUST**）検証証明書のハッシュ対象ペイロードに壁時計時刻・ホスト名・ファイル絶対パス・乱数などの非決定要素を含めてはならない（MUST NOT）。同一入力に対する `source_sha256` および `certificate_sha256` は、実行環境（ネイティブ・WASM・OS）を問わずバイト単位で一致しなければならない（MUST）。
- **R-10**（**MUST**）`jiku verify` CLI コマンドは、全対象ファイルが `verdict = "verified"`（`complete = true`・`valid = true`・違反 0 件）のときに限り終了ステータス `0` を返し、1 件でも `failed`・`incomplete`・I/O エラーがある場合は終了ステータス `1`、CLI 引数エラー時は標準出力へ何も書かず終了ステータス `2` を返さなければならない（MUST）。
