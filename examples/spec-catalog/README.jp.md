[English](README.en.md) · [日本語](README.jp.md)

# Jiku 仕様書カタログ作例（Expense Approval）

架空の経費精算システムを題材に、Jiku v2 の標準 6 ブロック（Core Behavior 4 種 + Official Contracts 2 種）を 3 ページで相互参照させた最小カタログです。

| ページ | 主なブロック | 内容 |
| --- | --- | --- |
| [RULE-001.jiku](RULE-001.jiku) | `state_transitions`, `decision_table`, `permission_matrix`, `acceptance_criteria` | 状態遷移・承認判定表・RBAC 権限表・受入基準 |
| [API-001.jiku](API-001.jiku) | `api_operation` | 承認 API のパス・JSON Schema・応答例 |
| [DB-001.jiku](DB-001.jiku) | `data_model` | 物理テーブル・主キー・索引・外部キー |

```sh
bun run jiku lint examples/spec-catalog
```
