# Expense reimbursement specifications

[English](README.en.md) · [日本語](README.jp.md)

These 12 examples describe the same approval operation in a fictional expense reimbursement system. Follow it from a business rule to its implementation, failure modes, and recovery procedure. The example files are in Japanese. You can adapt their headings and content to your own project. Cross-page links use the `spec_key` matching each filename and a stable block ID.

| Specification | What to look for |
| --- | --- |
| [Workflow](WF-001.jiku) | Handoffs, returns for changes, and resubmissions |
| [Use case](UC-001.jiku) | Preconditions, main and exception flows, and postconditions |
| [Business rules and permissions](RULE-001.jiku) | Self-approval restrictions and the order of state, permission, and version checks |
| [Screen](UI-001.jiku) | Screen preview, conditions for each action, and the API it calls |
| [API](API-001.jiku) | Authentication, JSON types and examples, and 200, 403, and 409 responses |
| [Database](DB-001.jiku) | ER diagram, columns, composite primary keys, unique indexes, and foreign keys |
| [Errors](ERR-001.jiku) | Error codes, user-facing messages, and retry conditions |
| [Batch job](JOB-001.jiku) | Schedule, the 48-hour boundary, and what to rerun |
| [Integration and events](EVT-001.jiku) | Delivery, idempotency keys, duplicates, and redelivery |
| [Nonfunctional requirements](NFR-001.jiku) | Performance targets, measurement conditions, and audit log retention |
| [Operations and recovery](OPS-001.jiku) | Alert triage, reruns, and recovery criteria |
| [Tests](TEST-001.jiku) | Expected results for permissions, conflicts, boundary cases, and reruns |

Run the following commands at the repository root. Open `CATALOG.html` in the output directory. From the screen specification, follow the approval button's API link to its 409 response, then to the recovery procedure. Share the whole output directory to keep those links working.

```sh
mkdir -p .work/expense-specs
for src in examples/spec-catalog/*.jiku; do
  name=$(basename "$src" .jiku)
  bun run render:spec "$src" ".work/expense-specs/$name.html"
done
```
