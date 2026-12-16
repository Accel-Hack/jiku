//! Pure Rust contract & oracle exporters for Jiku v2:
//! - OpenAPI 3.1.0 (JSON / YAML) from `api_operation` blocks
//! - PostgreSQL SQL DDL from physical `data_model` blocks
//! - Executable Test Oracle JSON from `state_transitions`, `decision_table`, and `acceptance_criteria` blocks

use crate::model::{ConditionCell, SpecBlock, SpecDocument};
use crate::state_machine::analyze_state_machine;
use serde_json::{Map as JsonMap, Value as JsonValue, json};
use std::collections::BTreeMap;

/// Exports `api_operation` blocks from a Jiku document into an OpenAPI 3.1.0 JSON object.
pub fn export_openapi_json(doc: &SpecDocument) -> JsonValue {
    let mut paths: BTreeMap<String, JsonMap<String, JsonValue>> = BTreeMap::new();

    for block in &doc.blocks {
        let SpecBlock::ApiOperation(api) = block else {
            continue;
        };
        let mut op = JsonMap::new();
        op.insert("operationId".to_string(), JsonValue::String(api.id.clone()));
        op.insert("summary".to_string(), JsonValue::String(api.title.clone()));

        if !api.request_body.is_empty() {
            let mut content = JsonMap::new();
            for (media, payload) in &api.request_body {
                let mut m = JsonMap::new();
                if let Some(schema) = &payload.schema {
                    m.insert("schema".to_string(), schema.clone());
                }
                if let Some(example) = &payload.example {
                    m.insert("example".to_string(), example.clone());
                }
                content.insert(media.clone(), JsonValue::Object(m));
            }
            op.insert(
                "requestBody".to_string(),
                json!({
                    "required": true,
                    "content": JsonValue::Object(content),
                }),
            );
        }

        let mut responses = JsonMap::new();
        if api.responses.is_empty() {
            responses.insert("200".to_string(), json!({ "description": "OK" }));
        } else {
            for (status, media_map) in &api.responses {
                let mut resp = JsonMap::new();
                resp.insert(
                    "description".to_string(),
                    JsonValue::String(format!("HTTP {status}")),
                );
                if !media_map.is_empty() {
                    let mut content = JsonMap::new();
                    for (media, payload) in media_map {
                        let mut m = JsonMap::new();
                        if let Some(schema) = &payload.schema {
                            m.insert("schema".to_string(), schema.clone());
                        }
                        if let Some(example) = &payload.example {
                            m.insert("example".to_string(), example.clone());
                        }
                        content.insert(media.clone(), JsonValue::Object(m));
                    }
                    resp.insert("content".to_string(), JsonValue::Object(content));
                }
                responses.insert(status.clone(), JsonValue::Object(resp));
            }
        }
        op.insert("responses".to_string(), JsonValue::Object(responses));

        let path_entry = paths.entry(api.path.clone()).or_default();
        path_entry.insert(api.method.to_ascii_lowercase(), JsonValue::Object(op));
    }

    let paths_obj: JsonMap<String, JsonValue> = paths
        .into_iter()
        .map(|(k, v)| (k, JsonValue::Object(v)))
        .collect();

    json!({
        "openapi": "3.1.0",
        "info": {
            "title": doc.title,
            "version": format!("{}.0.0", doc.version.max(1)),
            "x-jiku-spec-key": doc.spec_key,
        },
        "paths": JsonValue::Object(paths_obj),
    })
}

fn yaml_needs_quotes(s: &str) -> bool {
    if s.is_empty()
        || s.starts_with(' ')
        || s.ends_with(' ')
        || matches!(
            s,
            "true" | "false" | "null" | "yes" | "no" | "on" | "off" | "~"
        )
    {
        return true;
    }
    if s.parse::<f64>().is_ok() {
        return true;
    }
    s.chars().any(|c| {
        matches!(
            c,
            ':' | '#' | '[' | ']' | '{' | '}' | ',' | '&' | '*' | '!' | '|' | '>' | '\'' | '"' | '%' | '@' | '`' | '\n' | '\r'
        )
    })
}

fn yaml_scalar(s: &str) -> String {
    if yaml_needs_quotes(s) {
        serde_json::to_string(s).unwrap_or_else(|_| format!("\"{s}\""))
    } else {
        s.to_string()
    }
}

fn write_yaml(val: &JsonValue, indent: usize, out: &mut String) {
    let pad = " ".repeat(indent);
    match val {
        JsonValue::Null => out.push_str("null"),
        JsonValue::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        JsonValue::Number(n) => out.push_str(&n.to_string()),
        JsonValue::String(s) => out.push_str(&yaml_scalar(s)),
        JsonValue::Array(items) => {
            if items.is_empty() {
                out.push_str("[]");
                return;
            }
            for (idx, item) in items.iter().enumerate() {
                if idx > 0 {
                    out.push('\n');
                    out.push_str(&pad);
                }
                match item {
                    JsonValue::Object(map) if !map.is_empty() => {
                        out.push_str("- ");
                        let mut first = true;
                        for (k, v) in map {
                            if !first {
                                out.push('\n');
                                out.push_str(&pad);
                                out.push_str("  ");
                            }
                            first = false;
                            out.push_str(&yaml_scalar(k));
                            out.push(':');
                            write_yaml_value(v, indent + 4, out);
                        }
                    }
                    _ => {
                        out.push_str("- ");
                        write_yaml(item, indent + 2, out);
                    }
                }
            }
        }
        JsonValue::Object(map) => {
            if map.is_empty() {
                out.push_str("{}");
                return;
            }
            for (idx, (k, v)) in map.iter().enumerate() {
                if idx > 0 {
                    out.push('\n');
                    out.push_str(&pad);
                }
                out.push_str(&yaml_scalar(k));
                out.push(':');
                write_yaml_value(v, indent + 2, out);
            }
        }
    }
}

fn write_yaml_value(v: &JsonValue, child_indent: usize, out: &mut String) {
    match v {
        JsonValue::Object(m) if !m.is_empty() => {
            out.push('\n');
            out.push_str(&" ".repeat(child_indent));
            write_yaml(v, child_indent, out);
        }
        JsonValue::Array(a) if !a.is_empty() => {
            out.push('\n');
            out.push_str(&" ".repeat(child_indent));
            write_yaml(v, child_indent, out);
        }
        _ => {
            out.push(' ');
            write_yaml(v, child_indent, out);
        }
    }
}

/// Exports `api_operation` blocks into an OpenAPI 3.1.0 YAML document.
pub fn export_openapi_yaml(doc: &SpecDocument) -> String {
    let val = export_openapi_json(doc);
    let mut out = String::new();
    write_yaml(&val, 0, &mut out);
    out.push('\n');
    out
}

fn sql_ident(name: &str) -> String {
    let safe = name
        .chars()
        .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
        && name
            .chars()
            .next()
            .is_some_and(|c| c.is_ascii_lowercase() || c == '_');
    if safe {
        name.to_string()
    } else {
        format!("\"{}\"", name.replace('"', "\"\""))
    }
}

/// Exports physical `data_model` blocks into PostgreSQL SQL DDL statements.
pub fn export_sql_ddl(doc: &SpecDocument) -> String {
    let mut statements = Vec::new();

    for block in &doc.blocks {
        let SpecBlock::DataModel(dm) = block else {
            continue;
        };
        if dm.mode != "physical" {
            continue;
        }
        for tbl in &dm.tables {
            let tname = sql_ident(&tbl.name);
            let mut lines = Vec::new();
            if !tbl.column_defs.is_empty() {
                for col in &tbl.column_defs {
                    let mut def = format!("  {} {}", sql_ident(&col.name), col.col_type);
                    if !col.nullable {
                        def.push_str(" NOT NULL");
                    }
                    if let Some(d) = &col.default {
                        def.push_str(&format!(" DEFAULT {d}"));
                    }
                    lines.push(def);
                }
            } else {
                for col in &tbl.columns {
                    lines.push(format!("  {} text", sql_ident(col)));
                }
            }
            if !tbl.primary_key.is_empty() {
                let pk_cols: Vec<String> = tbl.primary_key.iter().map(|c| sql_ident(c)).collect();
                lines.push(format!("  PRIMARY KEY ({})", pk_cols.join(", ")));
            }
            for fk in &tbl.foreign_keys {
                let cols: Vec<String> = fk.columns.iter().map(|c| sql_ident(c)).collect();
                let ref_cols: Vec<String> = if fk.ref_columns.is_empty() {
                    cols.clone()
                } else {
                    fk.ref_columns.iter().map(|c| sql_ident(c)).collect()
                };
                lines.push(format!(
                    "  FOREIGN KEY ({}) REFERENCES {} ({})",
                    cols.join(", "),
                    sql_ident(&fk.ref_table),
                    ref_cols.join(", ")
                ));
            }
            statements.push(format!("CREATE TABLE {tname} (\n{}\n);", lines.join(",\n")));

            for idx in &tbl.indexes {
                let uniq = if idx.unique { "UNIQUE " } else { "" };
                let cols: Vec<String> = idx.columns.iter().map(|c| sql_ident(c)).collect();
                statements.push(format!(
                    "CREATE {uniq}INDEX {} ON {tname} ({});",
                    sql_ident(&idx.name),
                    cols.join(", ")
                ));
            }

            for col in &tbl.column_defs {
                if let Some(desc) = &col.description {
                    let escaped = desc.replace('\'', "''");
                    statements.push(format!(
                        "COMMENT ON COLUMN {tname}.{} IS '{escaped}';",
                        sql_ident(&col.name)
                    ));
                }
            }
        }
    }

    if statements.is_empty() {
        "-- No physical data_model tables found.\n".to_string()
    } else {
        format!("{}\n", statements.join("\n\n"))
    }
}

/// Exports deterministic test oracle vectors (state machines, decision tables, and acceptance cases).
pub fn export_test_oracle_json(doc: &SpecDocument) -> JsonValue {
    let mut state_machines = Vec::new();
    let mut decision_tables = Vec::new();
    let mut acceptance_cases = Vec::new();

    for block in &doc.blocks {
        match block {
            SpecBlock::StateTransitions(sm) => {
                let analysis = analyze_state_machine(sm);
                state_machines.push(json!({
                    "blockId": sm.id,
                    "title": sm.title,
                    "mode": sm.mode,
                    "reachableStateCount": analysis.reachable_state_count,
                    "deadlocks": analysis.deadlocks,
                    "invariantViolations": analysis.invariant_violations,
                    "unreachableTransitions": analysis.unreachable_transitions,
                }));
            }
            SpecBlock::DecisionTable(dt) => {
                let rules: Vec<JsonValue> = dt
                    .rules
                    .iter()
                    .enumerate()
                    .map(|(idx, rule)| {
                        let mut inputs = JsonMap::new();
                        for (col, val) in dt.conditions.iter().zip(rule.values.iter()) {
                            let jv = match val {
                                ConditionCell::Single(s) => JsonValue::String(s.clone()),
                                ConditionCell::Multi(list) => JsonValue::Array(
                                    list.iter().cloned().map(JsonValue::String).collect(),
                                ),
                            };
                            inputs.insert(col.clone(), jv);
                        }
                        json!({
                            "ruleIndex": idx + 1,
                            "inputs": JsonValue::Object(inputs),
                            "outcomes": rule.outcomes,
                        })
                    })
                    .collect();
                decision_tables.push(json!({
                    "blockId": dt.id,
                    "title": dt.title,
                    "hitPolicy": dt.hit_policy,
                    "conditions": dt.conditions,
                    "outcomeColumns": dt.outcome_columns,
                    "rules": rules,
                }));
            }
            SpecBlock::AcceptanceCriteria(ac) => {
                for scenario in &ac.scenarios {
                    for case in &scenario.cases {
                        acceptance_cases.push(json!({
                            "blockId": ac.id,
                            "scenario": scenario.title,
                            "caseId": case.id,
                            "ref": case.requirement_ref.as_ref().or(scenario.ref_target.as_ref()),
                            "inputs": case.inputs,
                            "expected": case.expected,
                        }));
                    }
                }
            }
            _ => {}
        }
    }

    json!({
        "version": 1,
        "specKey": doc.spec_key,
        "title": doc.title,
        "stateMachines": state_machines,
        "decisionTables": decision_tables,
        "acceptanceCases": acceptance_cases,
    })
}
