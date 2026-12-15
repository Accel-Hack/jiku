[English](README.en.md) · [日本語](README.jp.md)

# Jiku Specification Catalog Examples (Expense Approval)

A minimal 3-page cross-referenced catalog demonstrating all 6 standard Jiku v2 blocks (4 Core Behavior + 2 Official Contracts) for an example expense-approval domain.

| Page | Blocks | Purpose |
| --- | --- | --- |
| [RULE-001.jiku](RULE-001.jiku) | `state_transitions`, `decision_table`, `permission_matrix`, `acceptance_criteria` | Lifecycle, approval decision table, RBAC matrix, acceptance cases |
| [API-001.jiku](API-001.jiku) | `api_operation` | Approval endpoint path, JSON Schema, responses |
| [DB-001.jiku](DB-001.jiku) | `data_model` | Physical tables, primary keys, indexes, foreign keys |

```sh
bun run jiku lint examples/spec-catalog
```
