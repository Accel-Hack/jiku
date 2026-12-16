//! Pure Rust Layer 3 design-quality linter (all 12 Jiku v2 lint rules).

use crate::intervals::{
    detect_decision_table_conflicts, detect_decision_table_gaps, evaluate_decision_table,
};
use crate::model::{DecisionTableBlock, SpecBlock, SpecDocument};
use crate::state_machine::analyze_state_machine;
use serde::{Deserialize, Serialize};
use serde_json::Value as JsonValue;
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LintWarning {
    pub rule: String,
    pub block_id: String,
    pub block_title: String,
    pub block_type: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub code_point: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub index: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub count: Option<usize>,
    pub message: String,
}

fn push_warn(
    out: &mut Vec<LintWarning>,
    block: &SpecBlock,
    rule: &str,
    target_id: Option<String>,
    message: String,
) {
    out.push(LintWarning {
        rule: rule.to_string(),
        block_id: block.id().to_string(),
        block_title: block.title().to_string(),
        block_type: block.block_type().to_string(),
        target_id,
        code_point: None,
        path: None,
        index: None,
        count: None,
        message,
    });
}

fn is_forbidden_invisible(ch: char) -> bool {
    let cp = ch as u32;
    cp == 0xFEFF
        || cp == 0x200B
        || cp == 0x2060
        || cp == 0x00AD
        || (0x202A..=0x202E).contains(&cp)
        || (0x2066..=0x2069).contains(&cp)
}

fn check_invisible_strings(
    all_strings: &[(String, String, String, String)],
    doc: &SpecDocument,
    out: &mut Vec<LintWarning>,
) {
    let title_by_id: HashMap<&str, &str> = doc.blocks.iter().map(|b| (b.id(), b.title())).collect();
    for (block_id, block_type, path, text) in all_strings {
        let mut hits: HashMap<u32, (usize, usize)> = HashMap::new();
        let mut utf16_idx = 0usize;
        for ch in text.chars() {
            if is_forbidden_invisible(ch) {
                let cp = ch as u32;
                hits.entry(cp)
                    .and_modify(|(_, count)| *count += 1)
                    .or_insert((utf16_idx, 1));
            }
            utf16_idx += ch.len_utf16();
        }
        for (cp, (first_idx, count)) in hits {
            let code_point = format!("U+{cp:04X}");
            out.push(LintWarning {
                rule: "invisible_character".to_string(),
                block_id: block_id.clone(),
                block_title: title_by_id.get(block_id.as_str()).copied().unwrap_or("").to_string(),
                block_type: block_type.clone(),
                target_id: None,
                code_point: Some(code_point.clone()),
                path: Some(path.clone()),
                index: Some(first_idx),
                count: Some(count),
                message: format!(
                    "Block #{block_id} field '{path}' contains {count} occurrence(s) of invisible character {code_point}."
                ),
            });
        }
    }
}

/// Delegates JSON Schema example validation to `crate::json_schema`.
fn validate_json_schema_example(schema: &JsonValue, example: &JsonValue) -> Option<String> {
    crate::json_schema::validate_json_schema_example(schema, example, "$")
        .into_iter()
        .next()
}

fn resolve_same_page_decision_table<'a>(
    doc: &'a SpecDocument,
    uri: &str,
    tables: &HashMap<&str, &'a DecisionTableBlock>,
) -> Option<&'a DecisionTableBlock> {
    let rest = uri.strip_prefix("spec://")?;
    let (page, frag) = rest.split_once('#')?;
    if page != doc.spec_key {
        return None;
    }
    let block_id = frag.split('.').next()?;
    tables.get(block_id).copied()
}

pub fn collect_lint_warnings(
    doc: &SpecDocument,
    all_strings: &[(String, String, String, String)],
) -> Vec<LintWarning> {
    let mut out = Vec::new();
    let mut decision_tables: HashMap<&str, &DecisionTableBlock> = HashMap::new();
    for blk in &doc.blocks {
        if let SpecBlock::DecisionTable(dt) = blk {
            decision_tables.insert(dt.id.as_str(), dt);
        }
    }

    for blk in &doc.blocks {
        match blk {
            SpecBlock::StateTransitions(st) => {
                let analysis = analyze_state_machine(st);
                for dl in analysis.deadlocks {
                    push_warn(
                        &mut out,
                        blk,
                        "state_deadlock",
                        Some(dl.clone()),
                        format!("State '{dl}' in #{} has no outgoing transitions and is not terminal.", st.id),
                    );
                }
                for cyc in analysis.cycles_without_terminal {
                    push_warn(
                        &mut out,
                        blk,
                        "state_cycle_without_terminal",
                        Some(cyc.clone()),
                        format!("Cycle containing '{cyc}' in #{} cannot reach any terminal state.", st.id),
                    );
                }
                for unreach in analysis.unreachable_transitions {
                    push_warn(
                        &mut out,
                        blk,
                        "state_unreachable_transition",
                        Some(unreach.clone()),
                        format!("Transition '{unreach}' in #{} is unreachable.", st.id),
                    );
                }
                for viol in analysis.invariant_violations {
                    push_warn(
                        &mut out,
                        blk,
                        "state_invariant_violation",
                        Some(viol.invariant_id.clone()),
                        format!(
                            "Invariant '#{}' in #{} is reachable in {} step(s).",
                            viol.invariant_id,
                            st.id,
                            viol.trace.len()
                        ),
                    );
                }
                if analysis.truncated {
                    push_warn(
                        &mut out,
                        blk,
                        "state_space_truncated",
                        Some("truncated".to_string()),
                        format!("State space exploration in #{} reached the 2,048-state limit.", st.id),
                    );
                }
            }
            SpecBlock::DecisionTable(dt) => {
                for conflict in detect_decision_table_conflicts(dt) {
                    push_warn(
                        &mut out,
                        blk,
                        "decision_table_conflict",
                        Some(format!("{}-{}", conflict.row_a, conflict.row_b)),
                        format!(
                            "Decision table #{} ({}) has overlapping rules at rows {} and {}.",
                            dt.id, conflict.policy, conflict.row_a, conflict.row_b
                        ),
                    );
                }
                let gaps = detect_decision_table_gaps(dt);
                if gaps.truncated {
                    push_warn(
                        &mut out,
                        blk,
                        "decision_table_gap_truncated",
                        Some("gap_truncated".to_string()),
                        format!("Decision table #{} condition_domains exceed 64 combinations.", dt.id),
                    );
                } else if !gaps.uncovered.is_empty() {
                    push_warn(
                        &mut out,
                        blk,
                        "decision_table_gap",
                        Some("gap".to_string()),
                        format!(
                            "Decision table #{} has {} uncovered domain combination(s) (e.g. {:?}).",
                            dt.id,
                            gaps.uncovered.len(),
                            gaps.uncovered[0]
                        ),
                    );
                }
            }
            SpecBlock::AcceptanceCriteria(ac) => {
                for sc in &ac.scenarios {
                    for case in &sc.cases {
                        let target_ref = case
                            .requirement_ref
                            .as_deref()
                            .or(sc.ref_target.as_deref());
                        let Some(uri) = target_ref else { continue };
                        let Some(dt) = resolve_same_page_decision_table(doc, uri, &decision_tables) else {
                            continue;
                        };
                        let mut input_vec = Vec::with_capacity(dt.conditions.len());
                        let mut complete = true;
                        for col in &dt.conditions {
                            if let Some(val) = case.inputs.get(col) {
                                let s = val
                                    .as_str()
                                    .map(str::to_string)
                                    .unwrap_or_else(|| val.to_string());
                                input_vec.push(s);
                            } else {
                                complete = false;
                                break;
                            }
                        }
                        if !complete {
                            continue;
                        }
                        match evaluate_decision_table(dt, &input_vec) {
                            Ok(Some(outcomes)) => {
                                let joined = outcomes.join(", ");
                                if joined != case.expected && outcomes.first().map(String::as_str) != Some(case.expected.as_str()) {
                                    push_warn(
                                        &mut out,
                                        blk,
                                        "acceptance_case_mismatch",
                                        Some(case.id.clone()),
                                        format!(
                                            "Acceptance case #{} expected '{}' but decision table #{} produced '{}'.",
                                            case.id, case.expected, dt.id, joined
                                        ),
                                    );
                                }
                            }
                            Ok(None) => {
                                push_warn(
                                    &mut out,
                                    blk,
                                    "acceptance_case_mismatch",
                                    Some(case.id.clone()),
                                    format!(
                                        "Acceptance case #{} inputs matched no rule in decision table #{}.",
                                        case.id, dt.id
                                    ),
                                );
                            }
                            Err(err) => {
                                push_warn(
                                    &mut out,
                                    blk,
                                    "acceptance_case_mismatch",
                                    Some(case.id.clone()),
                                    format!(
                                        "Acceptance case #{} hit conflict in decision table #{}: {err}.",
                                        case.id, dt.id
                                    ),
                                );
                            }
                        }
                    }
                }
            }
            SpecBlock::ApiOperation(api) => {
                for (media, payload) in &api.request_body {
                    if let (Some(schema), Some(example)) = (&payload.schema, &payload.example) {
                        if let Some(err) = validate_json_schema_example(schema, example) {
                            push_warn(
                                &mut out,
                                blk,
                                "api_example_invalid",
                                Some(format!("request_body:{media}")),
                                format!("API #{} request_body ({media}) example violates schema: {err}.", api.id),
                            );
                        }
                    }
                }
                for (status, media_map) in &api.responses {
                    for (media, payload) in media_map {
                        if let (Some(schema), Some(example)) = (&payload.schema, &payload.example) {
                            if let Some(err) = validate_json_schema_example(schema, example) {
                                push_warn(
                                    &mut out,
                                    blk,
                                    "api_example_invalid",
                                    Some(format!("response:{status}:{media}")),
                                    format!(
                                        "API #{} response {status} ({media}) example violates schema: {err}.",
                                        api.id
                                    ),
                                );
                            }
                        }
                    }
                }
            }
            SpecBlock::DataModel(dm) => {
                if dm.mode == "physical" && !dm.groups.is_empty() {
                    let used: HashSet<&str> = dm
                        .tables
                        .iter()
                        .filter_map(|t| t.group.as_deref())
                        .collect();
                    for g in &dm.groups {
                        if !used.contains(g.id.as_str()) {
                            push_warn(
                                &mut out,
                                blk,
                                "unused_group",
                                Some(g.id.clone()),
                                format!("Group '#{}' in data_model #{} is not referenced by any table.", g.id, dm.id),
                            );
                        }
                    }
                }
            }
            SpecBlock::PermissionMatrix(_) | SpecBlock::Extension(_) => {}
        }
    }

    check_invisible_strings(all_strings, doc, &mut out);
    out
}
