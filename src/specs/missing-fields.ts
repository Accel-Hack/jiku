import type { Block, SpecDocument } from "./document";
import { isExtensionBlock } from "./protocol";
import { errorDefinitionFieldLabels } from "./presentation";
import type { DocStatus } from "./spec-metadata";

export type MissingSpecField = {
  blockId: string;
  blockTitle: string;
  blockType: Block["type"];
  field: string;
  label: string;
  itemLabel?: string;
  anchor?: string;
};

const MAX_WARNING_SAMPLES = 5;

function addMissing(
  out: MissingSpecField[],
  block: Pick<Block, "id" | "title" | "type">,
  field: string,
  label: string,
  extra?: { itemLabel?: string; anchor?: string },
) {
  out.push({
    blockId: block.id,
    blockTitle: block.title,
    blockType: block.type,
    field,
    label,
    ...(extra?.itemLabel !== undefined ? { itemLabel: extra.itemLabel } : {}),
    ...(extra?.anchor !== undefined ? { anchor: extra.anchor } : {}),
  });
}

export function collectSpecMissingFields(
  doc: Pick<SpecDocument, "blocks">,
): MissingSpecField[] {
  const out: MissingSpecField[] = [];
  for (const block of doc.blocks) {
    if (isExtensionBlock(block)) continue;
    switch (block.type) {
      case "api_operation":
        if (block.authentication === undefined) {
          addMissing(out, block, "authentication", "認証・権限");
        }
        break;
      case "data_model":
        if (block.mode === "physical") {
          for (const table of block.tables) {
            for (const col of table.columns) {
              if (col.description === undefined) {
                addMissing(
                  out,
                  block,
                  "tables[].columns[].description",
                  "説明",
                  {
                    itemLabel: `${table.name}.${col.name}`,
                    anchor: `${block.id}.${table.name}.${col.name}`,
                  },
                );
              }
            }
          }
        }
        break;
      case "error_definition":
        if (block.audience === undefined) {
          addMissing(
            out,
            block,
            "audience",
            errorDefinitionFieldLabels.audience,
          );
        }
        if (block.recovery === undefined) {
          addMissing(
            out,
            block,
            "recovery",
            errorDefinitionFieldLabels.recovery,
          );
        }
        break;
      case "event_contract":
        if (block.delivery_guarantee === undefined) {
          addMissing(out, block, "delivery_guarantee", "配送保証");
        }
        if (block.ordering === undefined) {
          addMissing(out, block, "ordering", "順序保証");
        }
        if (block.idempotency_key === undefined) {
          addMissing(out, block, "idempotency_key", "冪等キー");
        }
        break;
      case "job_flow":
        // Single-job batch specifications (target/steps present) warn on omitted operational fields.
        for (const job of block.jobs) {
          if (job.target !== undefined || job.steps !== undefined) {
            if (
              job.schedule === undefined &&
              job.start_time === undefined &&
              job.cron === undefined
            ) {
              addMissing(out, block, "jobs[].schedule", "スケジュール", {
                itemLabel: job.id,
              });
            }
            if (job.timezone === undefined) {
              addMissing(out, block, "jobs[].timezone", "タイムゾーン", {
                itemLabel: job.id,
              });
            }
            if (job.idempotency === undefined) {
              addMissing(out, block, "jobs[].idempotency", "再実行・冪等性", {
                itemLabel: job.id,
              });
            }
          }
        }
        break;
      case "runbook":
        if (block.trigger === undefined) {
          addMissing(out, block, "trigger", "トリガー");
        }
        break;
      case "use_case":
        if (block.preconditions === undefined) {
          addMissing(out, block, "preconditions", "事前条件");
        }
        if (block.postconditions === undefined) {
          addMissing(out, block, "postconditions", "成功時の結果");
        }
        break;
      case "slo_targets":
        for (const target of block.targets) {
          if (target.measurement === undefined) {
            addMissing(out, block, "targets[].measurement", "測定条件", {
              itemLabel: target.title,
            });
          }
        }
        break;
      case "decision_record":
        if (block.context === undefined) {
          addMissing(out, block, "context", "背景・課題");
        }
        if (block.consequences === undefined) {
          addMissing(out, block, "consequences", "影響・トレードオフ");
        }
        break;
      case "config_definitions":
        for (const item of block.items) {
          if (item.description === undefined) {
            addMissing(out, block, "items[].description", "説明", {
              itemLabel: item.key,
            });
          }
        }
        break;
      case "requirements":
        for (const item of block.items) {
          const anchor = `${block.id}.${item.id}`;
          if (item.source === undefined) {
            addMissing(out, block, "items[].source", "要求元", {
              itemLabel: item.id,
              anchor,
            });
          }
          if (item.scope === undefined) {
            addMissing(out, block, "items[].scope", "対象範囲", {
              itemLabel: item.id,
              anchor,
            });
          }
          if (item.priority === undefined) {
            addMissing(out, block, "items[].priority", "優先度", {
              itemLabel: item.id,
              anchor,
            });
          }
        }
        break;
      case "architecture":
        if (block.mode === "logical") {
          for (const node of block.nodes) {
            if (node.responsibility === undefined) {
              addMissing(out, block, "nodes[].responsibility", "責務", {
                itemLabel: node.id,
                anchor: `${block.id}.${node.id}`,
              });
            }
          }
        }
        break;
      case "data_flow":
        if (block.mode === "mapping") {
          for (const mapping of block.mappings) {
            if (mapping.on_missing === undefined) {
              addMissing(out, block, "mappings[].on_missing", "欠損時", {
                itemLabel: mapping.target,
              });
            }
            if (mapping.verify === undefined) {
              addMissing(out, block, "mappings[].verify", "照合条件", {
                itemLabel: mapping.target,
              });
            }
          }
        }
        break;
      case "report_layout":
        for (const section of block.sections) {
          for (const field of section.fields) {
            if (field.example === undefined) {
              addMissing(out, block, "sections[].fields[].example", "出力例", {
                itemLabel: field.id,
                anchor: `${block.id}.${field.id}`,
              });
            }
          }
        }
        break;
      case "markdown":
      case "table":
      case "callout":
      case "links":
      case "image":
      case "html":
      case "diagram":
      case "disclosure":
      case "open_questions":
      case "glossary_items":
      case "acceptance_criteria":
      case "field_definitions":
      case "decision_table":
      case "state_transitions":
      case "screen_flow":
      case "screen_layout":
      case "split_view":
      case "permission_matrix":
      case "checklist":
      case "compare":
      case "code_tabs":
      case "swimlane":
      case "impact_analysis":
      case "crud_matrix":
      case "embedded_diagram":
      case "record_layout":
        break;
      default: {
        const exhaustive: never = block;
        return exhaustive;
      }
    }
  }
  return out;
}

const COLUMN_DESCRIPTION_FIELD = "tables[].columns[].description";
const MAX_WARNING_TABLE_SAMPLES = 3;

type MissingWarningEntry = { count: number; text: string };

function formatMissingField(m: MissingSpecField) {
  return `#${m.blockId}${m.itemLabel ? ` (${m.itemLabel})` : ""} の ${m.label} (${m.field})`;
}

/**
 * Folds the undocumented columns of one data model into a single entry counted
 * per table, so a generated model does not push every other item out of the
 * warning samples.
 */
function collectMissingWarningEntries(
  missingFields: readonly MissingSpecField[],
): MissingWarningEntry[] {
  const columnsByBlock = new Map<string, MissingSpecField[]>();
  for (const m of missingFields) {
    if (m.field !== COLUMN_DESCRIPTION_FIELD) continue;
    const columns = columnsByBlock.get(m.blockId);
    if (columns) columns.push(m);
    else columnsByBlock.set(m.blockId, [m]);
  }
  const entries: MissingWarningEntry[] = [];
  const reported = new Set<string>();
  for (const m of missingFields) {
    const columns =
      m.field === COLUMN_DESCRIPTION_FIELD
        ? columnsByBlock.get(m.blockId)
        : undefined;
    if (!columns || columns.length === 1) {
      entries.push({ count: 1, text: formatMissingField(m) });
      continue;
    }
    if (reported.has(m.blockId)) continue;
    reported.add(m.blockId);
    const tables = new Map<string, number>();
    for (const column of columns) {
      const table = column.itemLabel?.split(".")[0] ?? "";
      tables.set(table, (tables.get(table) ?? 0) + 1);
    }
    const ranked = [...tables].sort((a, b) => b[1] - a[1]);
    const shown = ranked
      .slice(0, MAX_WARNING_TABLE_SAMPLES)
      .map(([table, count]) => `${table} ${count} 列`)
      .join("、");
    const hidden = ranked.length - MAX_WARNING_TABLE_SAMPLES;
    entries.push({
      count: columns.length,
      text: `#${m.blockId} の列の ${m.label} (${m.field}) が ${ranked.length} テーブル・${columns.length} 列（${shown}${hidden > 0 ? ` ほか ${hidden} テーブル` : ""}）`,
    });
  }
  return entries;
}

export function formatMissingFieldsWarning(
  missingFields: readonly MissingSpecField[],
  docStatus?: DocStatus | null,
): string | null {
  if (missingFields.length === 0) return null;
  const shown = collectMissingWarningEntries(missingFields).slice(
    0,
    MAX_WARNING_SAMPLES,
  );
  const samples = shown.map((entry) => entry.text);
  const rest =
    missingFields.length - shown.reduce((sum, entry) => sum + entry.count, 0);
  const sampleText =
    rest > 0 ? `${samples.join("、")} ほか ${rest} 件` : samples.join("、");
  if (docStatus === "active") {
    return `現行（active）仕様書に未記載の推奨項目が ${missingFields.length} 件あります（${sampleText}）。保存は可能ですが、運用・レビュー前に補完することを推奨します。仮の値（"-" や "未定" 等）を入れず、確定した内容を記載してください。`;
  }
  return `未記載の推奨項目が ${missingFields.length} 件あります（${sampleText}）。仮の値（"-" や "未定" 等）を入れずにこのまま保存でき、後から補完できます。`;
}
