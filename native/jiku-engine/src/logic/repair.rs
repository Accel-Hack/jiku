//! CEGIS minimal repair hint synthesis, diff-driven boundary test synthesis,
//! and unified formal verification summaries (Pure Rust, zero external deps).

use crate::logic::cross_block::{
    CrossBlockVerificationReport, spec_document_to_lite, verify_cross_block,
};
use crate::logic::decision::{detect_decision_table_conflicts_full, evaluate_decision_table_full};
use crate::logic::state_machine::{
    StateMachineAnalysisOptions, StateMachineInvariantViolation, StateMachineTraceStep,
    analyze_state_machine_full, build_state_machine_model, diff_state_machine_behavior,
    format_state_transition_key,
};
use crate::logic::symbolic_decision::{
    SymbolicDecisionOptions, analyze_decision_table_symbolic, check_decision_table_equivalence,
};
use crate::logic::symbolic_state::{SymbolicStateOptions, analyze_state_machine_symbolic};
use crate::logic::{
    InputDecisionTableBlock, InputSpecDocLite, InputStateTransitionsBlock, InputTransitionEdge,
    InputTransitionRequires, OrderedMap,
};
use serde::{Deserialize, Serialize};
use serde_json::Value as JsonValue;
use std::collections::{BTreeSet, HashMap};

// ============================================================================
// 1. CEGIS Minimal Repair Hints
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RepairHint {
    pub id: String,
    pub rule: String,
    #[serde(rename = "blockId")]
    pub block_id: String,
    #[serde(rename = "blockType")]
    pub block_type: String,
    #[serde(rename = "targetId")]
    pub target_id: String,
    /// Machine-readable action kind:
    /// `"add_transition_guard"` | `"add_escape_transition"` | `"remove_transition"` |
    /// `"add_decision_rule"` | `"narrow_decision_rule"` | `"remove_subsumed_rule"` |
    /// `"add_enum_values"` | `"revoke_role_permission"` | `"grant_role_permission"` |
    /// `"fix_decision_guard"`
    pub action: String,
    pub summary: String,
    #[serde(rename = "summaryJa")]
    pub summary_ja: String,
    /// Minimal canonical Jiku snippet or patch suggestion.
    pub snippet: String,
    /// `true` when the solver re-verified the patched block and proved the target defect
    /// is eliminated with zero newly introduced violations/deadlocks.
    pub verified: bool,
    #[serde(rename = "sideEffects", default, skip_serializing_if = "Vec::is_empty")]
    pub side_effects: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct SpecRepairReport {
    #[serde(rename = "specKey")]
    pub spec_key: String,
    pub repairs: Vec<RepairHint>,
    #[serde(rename = "verifiedCount")]
    pub verified_count: usize,
}

fn verify_candidate_state_patch(
    original: &InputStateTransitionsBlock,
    patched: &InputStateTransitionsBlock,
    target_invariant_id: &str,
) -> (bool, Vec<String>) {
    let base = analyze_state_machine_full(original, &StateMachineAnalysisOptions::default());
    let next = analyze_state_machine_full(patched, &StateMachineAnalysisOptions::default());
    if next.truncated {
        return (false, vec!["patched_state_space_truncated".to_owned()]);
    }
    let still_violated = next
        .invariant_violations
        .iter()
        .any(|v| v.invariant_id == target_invariant_id);
    if still_violated {
        return (false, vec!["target_violation_persists".to_owned()]);
    }

    let mut side_effects = Vec::new();
    let base_viols: BTreeSet<&str> = base
        .invariant_violations
        .iter()
        .map(|v| v.invariant_id.as_str())
        .collect();
    for v in &next.invariant_violations {
        if !base_viols.contains(v.invariant_id.as_str()) {
            side_effects.push(format!("new_invariant_violation:{}", v.invariant_id));
        }
    }
    if next.deadlock_snapshots.len() > base.deadlock_snapshots.len() {
        side_effects.push(format!(
            "additional_deadlocks:{}",
            next.deadlock_snapshots.len() - base.deadlock_snapshots.len()
        ));
    }
    if next.unreachable_transitions.len() > base.unreachable_transitions.len() {
        side_effects.push(format!(
            "additional_unreachable_transitions:{}",
            next.unreachable_transitions.len() - base.unreachable_transitions.len()
        ));
    }
    (side_effects.is_empty(), side_effects)
}

fn patch_transition_requires(
    st: &InputStateTransitionsBlock,
    step: &StateMachineTraceStep,
    add_axis: Option<(&str, Vec<String>)>,
    add_flag: Option<(&str, bool)>,
) -> Option<InputStateTransitionsBlock> {
    let mut cloned = st.clone();
    let mut touched = false;

    let apply_req = |req_slot: &mut Option<InputTransitionRequires>| {
        let req = req_slot.get_or_insert(InputTransitionRequires {
            axes: None,
            flags: None,
        });
        if let Some((aid, vals)) = &add_axis {
            let map = req.axes.get_or_insert_with(OrderedMap::new);
            map.insert((*aid).to_owned(), vals.clone());
        }
        if let Some((fid, val)) = &add_flag {
            let map = req.flags.get_or_insert_with(OrderedMap::new);
            map.insert((*fid).to_owned(), *val);
        }
    };

    if cloned.mode == "multi" {
        for axis in cloned.axes.iter_mut().flatten() {
            if axis.id != step.axis_id {
                continue;
            }
            if step.kind == "create" {
                for ct in axis.creation_transitions.iter_mut().flatten() {
                    if ct.to == step.to && ct.event == step.event {
                        apply_req(&mut ct.requires);
                        touched = true;
                    }
                }
            } else {
                for tr in &mut axis.transitions {
                    if Some(tr.from.as_str()) == step.from.as_deref()
                        && tr.to == step.to
                        && tr.event == step.event
                    {
                        apply_req(&mut tr.requires);
                        touched = true;
                    }
                }
            }
        }
    } else if step.kind == "create" {
        for ct in cloned.creation_transitions.iter_mut().flatten() {
            if ct.to == step.to && ct.event == step.event {
                apply_req(&mut ct.requires);
                touched = true;
            }
        }
    } else {
        for tr in cloned.transitions.iter_mut().flatten() {
            if Some(tr.from.as_str()) == step.from.as_deref()
                && tr.to == step.to
                && tr.event == step.event
            {
                apply_req(&mut tr.requires);
                touched = true;
            }
        }
    }

    touched.then_some(cloned)
}

fn patch_remove_transition(
    st: &InputStateTransitionsBlock,
    step: &StateMachineTraceStep,
) -> Option<(InputStateTransitionsBlock, bool)> {
    let mut cloned = st.clone();
    let mut removed = false;
    let mut promoted_terminal = false;
    if cloned.mode == "multi" {
        for axis in cloned.axes.iter_mut().flatten() {
            if axis.id != step.axis_id {
                continue;
            }
            let before = axis.transitions.len();
            axis.transitions.retain(|tr| {
                !(Some(tr.from.as_str()) == step.from.as_deref()
                    && tr.to == step.to
                    && tr.event == step.event)
            });
            if axis.transitions.len() < before {
                removed = true;
                if let Some(from) = &step.from {
                    let has_other_out = axis.transitions.iter().any(|tr| &tr.from == from);
                    if !has_other_out {
                        let terms = axis.terminal.get_or_insert_with(Vec::new);
                        if !terms.iter().any(|t| t == from) {
                            terms.push(from.clone());
                            promoted_terminal = true;
                        }
                    }
                }
            }
        }
    } else if let Some(trs) = cloned.transitions.as_mut() {
        let before = trs.len();
        trs.retain(|tr| {
            !(Some(tr.from.as_str()) == step.from.as_deref()
                && tr.to == step.to
                && tr.event == step.event)
        });
        if trs.len() < before {
            removed = true;
            if let Some(from) = &step.from {
                let has_other_out = trs.iter().any(|tr| &tr.from == from);
                if !has_other_out {
                    let terms = cloned.terminal.get_or_insert_with(Vec::new);
                    if !terms.iter().any(|t| t == from) {
                        terms.push(from.clone());
                        promoted_terminal = true;
                    }
                }
            }
        }
    }
    removed.then_some((cloned, promoted_terminal))
}

fn patch_add_escape_transition(
    st: &InputStateTransitionsBlock,
    axis_id: &str,
    from: &str,
    to: &str,
    event: &str,
) -> Option<InputStateTransitionsBlock> {
    let mut cloned = st.clone();
    let edge = InputTransitionEdge {
        from: from.to_owned(),
        to: to.to_owned(),
        event: event.to_owned(),
        guard: None,
        requires: None,
        set_flags: None,
        sync: None,
        decision_ref: None,
        decision_outcome: None,
        allowed_roles: None,
        r#ref: None,
    };
    if cloned.mode == "multi" {
        for axis in cloned.axes.iter_mut().flatten() {
            if axis.id == axis_id {
                axis.transitions.push(edge);
                return Some(cloned);
            }
        }
        None
    } else {
        cloned.transitions.get_or_insert_with(Vec::new).push(edge);
        Some(cloned)
    }
}

fn cegis_repair_state_violation(
    st: &InputStateTransitionsBlock,
    viol: &StateMachineInvariantViolation,
    next_id: &mut usize,
) -> Option<RepairHint> {
    let model = build_state_machine_model(st);
    let inv = st
        .invariants
        .iter()
        .flatten()
        .find(|i| i.id == viol.invariant_id)?;
    let kind = viol.kind.as_deref().unwrap_or("forbid");

    // 1. Precedence violation: add `requires` from `precedence.requires` onto the last violating step!
    if kind == "precedence" {
        if let (Some(prec), Some(last_step)) = (&inv.precedence, viol.trace.last()) {
            if let Some(req_axes) = &prec.requires.axes {
                for (aid, states) in req_axes.iter() {
                    if aid == &last_step.axis_id {
                        continue;
                    }
                    if let Some(patched) =
                        patch_transition_requires(st, last_step, Some((aid, states.clone())), None)
                    {
                        let (verified, side_effects) =
                            verify_candidate_state_patch(st, &patched, &viol.invariant_id);
                        *next_id += 1;
                        let snippet = format!(
                            "{} -> {} : \"{}\" {{ requires.axes.{} = [{}] }}",
                            last_step.from.as_deref().unwrap_or("*"),
                            last_step.to,
                            last_step.event,
                            aid,
                            states.join(", ")
                        );
                        return Some(RepairHint {
                            id: format!("repair-{}", *next_id),
                            rule: "state_invariant_violation".to_owned(),
                            block_id: st.id.clone(),
                            block_type: "state_transitions".to_owned(),
                            target_id: viol.invariant_id.clone(),
                            action: "add_transition_guard".to_owned(),
                            summary: format!(
                                "Guard '{}' on axis '{}' with requires.axes.{} = [{}] to satisfy precedence #{}.",
                                last_step.event,
                                last_step.axis_id,
                                aid,
                                states.join(", "),
                                viol.invariant_id
                            ),
                            summary_ja: format!(
                                "先行条件 #{} を満たすため、軸 '{}' の遷移「{}」に requires.axes.{} = [{}] を追加してください。",
                                viol.invariant_id,
                                last_step.axis_id,
                                last_step.event,
                                aid,
                                states.join(", ")
                            ),
                            snippet,
                            verified,
                            side_effects,
                        });
                    }
                }
            }
            if let Some(req_flags) = &prec.requires.flags {
                for (fid, val) in req_flags.iter() {
                    if let Some(patched) =
                        patch_transition_requires(st, last_step, None, Some((fid, *val)))
                    {
                        let (verified, side_effects) =
                            verify_candidate_state_patch(st, &patched, &viol.invariant_id);
                        *next_id += 1;
                        let snippet = format!(
                            "{} -> {} : \"{}\" {{ requires.flags.{} = {} }}",
                            last_step.from.as_deref().unwrap_or("*"),
                            last_step.to,
                            last_step.event,
                            fid,
                            val
                        );
                        return Some(RepairHint {
                            id: format!("repair-{}", *next_id),
                            rule: "state_invariant_violation".to_owned(),
                            block_id: st.id.clone(),
                            block_type: "state_transitions".to_owned(),
                            target_id: viol.invariant_id.clone(),
                            action: "add_transition_guard".to_owned(),
                            summary: format!(
                                "Guard '{}' with requires.flags.{} = {} to satisfy precedence #{}.",
                                last_step.event, fid, val, viol.invariant_id
                            ),
                            summary_ja: format!(
                                "先行条件 #{} を満たすため、遷移「{}」に requires.flags.{} = {} を追加してください。",
                                viol.invariant_id, last_step.event, fid, val
                            ),
                            snippet,
                            verified,
                            side_effects,
                        });
                    }
                }
            }
        }
    }

    // 2. Forbid violation: try guarding the last step with non-forbidden states of another axis or inverted flag!
    if kind == "forbid" {
        if let (Some(forbid), Some(last_step)) = (&inv.forbid, viol.trace.last()) {
            let mut best: Option<(bool, RepairHint)> = None;
            if let Some(forbid_axes) = &forbid.axes {
                for (other_axis_id, forbidden_states) in forbid_axes.iter() {
                    if other_axis_id == &last_step.axis_id {
                        continue;
                    }
                    let Some(other_ax) = model.axes.iter().find(|a| a.id == *other_axis_id) else {
                        continue;
                    };
                    let allowed_states: Vec<String> = other_ax
                        .states
                        .iter()
                        .map(|s| s.name.clone())
                        .filter(|name| !forbidden_states.iter().any(|f| f == name))
                        .collect();
                    if allowed_states.is_empty() {
                        continue;
                    }
                    if let Some(patched) = patch_transition_requires(
                        st,
                        last_step,
                        Some((other_axis_id, allowed_states.clone())),
                        None,
                    ) {
                        let (verified, side_effects) =
                            verify_candidate_state_patch(st, &patched, &viol.invariant_id);
                        let snippet = format!(
                            "{} -> {} : \"{}\" {{ requires.axes.{} = [{}] }}",
                            last_step.from.as_deref().unwrap_or("*"),
                            last_step.to,
                            last_step.event,
                            other_axis_id,
                            allowed_states.join(", ")
                        );
                        let cand = RepairHint {
                            id: String::new(),
                            rule: "state_invariant_violation".to_owned(),
                            block_id: st.id.clone(),
                            block_type: "state_transitions".to_owned(),
                            target_id: viol.invariant_id.clone(),
                            action: "add_transition_guard".to_owned(),
                            summary: format!(
                                "Guard '{}' on axis '{}' with requires.axes.{} = [{}] to prevent invariant #{}.",
                                last_step.event,
                                last_step.axis_id,
                                other_axis_id,
                                allowed_states.join(", "),
                                viol.invariant_id
                            ),
                            summary_ja: format!(
                                "禁止不変条件 #{} を防ぐため、軸 '{}' の遷移「{}」に requires.axes.{} = [{}] を追加してください。",
                                viol.invariant_id,
                                last_step.axis_id,
                                last_step.event,
                                other_axis_id,
                                allowed_states.join(", ")
                            ),
                            snippet,
                            verified,
                            side_effects,
                        };
                        if verified {
                            *next_id += 1;
                            let mut h = cand;
                            h.id = format!("repair-{}", *next_id);
                            return Some(h);
                        }
                        if best.is_none() {
                            best = Some((verified, cand));
                        }
                    }
                }
            }
            if let Some(forbid_flags) = &forbid.flags {
                for (fid, forbidden_val) in forbid_flags.iter() {
                    let safe_val = !*forbidden_val;
                    if let Some(patched) =
                        patch_transition_requires(st, last_step, None, Some((fid, safe_val)))
                    {
                        let (verified, side_effects) =
                            verify_candidate_state_patch(st, &patched, &viol.invariant_id);
                        let snippet = format!(
                            "{} -> {} : \"{}\" {{ requires.flags.{} = {} }}",
                            last_step.from.as_deref().unwrap_or("*"),
                            last_step.to,
                            last_step.event,
                            fid,
                            safe_val
                        );
                        let cand = RepairHint {
                            id: String::new(),
                            rule: "state_invariant_violation".to_owned(),
                            block_id: st.id.clone(),
                            block_type: "state_transitions".to_owned(),
                            target_id: viol.invariant_id.clone(),
                            action: "add_transition_guard".to_owned(),
                            summary: format!(
                                "Guard '{}' with requires.flags.{} = {} to prevent invariant #{}.",
                                last_step.event, fid, safe_val, viol.invariant_id
                            ),
                            summary_ja: format!(
                                "禁止不変条件 #{} を防ぐため、遷移「{}」に requires.flags.{} = {} を追加してください。",
                                viol.invariant_id, last_step.event, fid, safe_val
                            ),
                            snippet,
                            verified,
                            side_effects,
                        };
                        if verified {
                            *next_id += 1;
                            let mut h = cand;
                            h.id = format!("repair-{}", *next_id);
                            return Some(h);
                        }
                        if best.is_none() {
                            best = Some((verified, cand));
                        }
                    }
                }
            }
            if let Some((_, mut fallback)) = best {
                *next_id += 1;
                fallback.id = format!("repair-{}", *next_id);
                return Some(fallback);
            }
        }
    }

    // 3. Irreversible violation: removing the final re-entry transition cleanly enforces irreversibility!
    if kind == "irreversible" {
        if let Some(last_step) = viol.trace.last() {
            if let Some((patched, promoted_terminal)) = patch_remove_transition(st, last_step) {
                let (verified, side_effects) =
                    verify_candidate_state_patch(st, &patched, &viol.invariant_id);
                *next_id += 1;
                let from_label = last_step.from.as_deref().unwrap_or("*");
                let snippet = if promoted_terminal {
                    format!(
                        "// Remove transition: {} -> {} : \"{}\"\nterminal = [..., {}]",
                        from_label, last_step.to, last_step.event, from_label
                    )
                } else {
                    format!(
                        "// Remove transition: {} -> {} : \"{}\"",
                        from_label, last_step.to, last_step.event
                    )
                };
                let summary = if promoted_terminal {
                    format!(
                        "Remove backward transition '{} -> {} : {}' on axis '{}' and mark '{}' as terminal to preserve irreversibility #{}.",
                        from_label, last_step.to, last_step.event, last_step.axis_id, from_label, viol.invariant_id
                    )
                } else {
                    format!(
                        "Remove backward transition '{} -> {} : {}' on axis '{}' to preserve irreversibility #{}.",
                        from_label, last_step.to, last_step.event, last_step.axis_id, viol.invariant_id
                    )
                };
                let summary_ja = if promoted_terminal {
                    format!(
                        "不可逆不変条件 #{} を保つため、軸 '{}' の逆行遷移「{} -> {} : {}」を削除し、'{}' を terminal に追加してください。",
                        viol.invariant_id, last_step.axis_id, from_label, last_step.to, last_step.event, from_label
                    )
                } else {
                    format!(
                        "不可逆不変条件 #{} を保つため、軸 '{}' の逆行遷移「{} -> {} : {}」を削除してください。",
                        viol.invariant_id, last_step.axis_id, from_label, last_step.to, last_step.event
                    )
                };
                return Some(RepairHint {
                    id: format!("repair-{}", *next_id),
                    rule: "state_invariant_violation".to_owned(),
                    block_id: st.id.clone(),
                    block_type: "state_transitions".to_owned(),
                    target_id: viol.invariant_id.clone(),
                    action: "remove_transition".to_owned(),
                    summary,
                    summary_ja,
                    snippet,
                    verified,
                    side_effects,
                });
            }
        }
    }

    // 4. Eventually violation: add an escape transition from the trapped state to `eventually.target`!
    if kind == "eventually" {
        if let Some(ev) = &inv.eventually {
            let target_pair: Option<(String, String)> = if st.mode == "multi" {
                ev.target
                    .axes
                    .as_ref()
                    .and_then(|m| m.0.first())
                    .and_then(|(aid, vals)| vals.first().map(|v| (aid.clone(), v.clone())))
            } else {
                ev.target
                    .states
                    .as_ref()
                    .and_then(|s| s.first())
                    .map(|v| ("main".to_owned(), v.clone()))
            };
            if let Some((aid, target_state)) = target_pair {
                if let Some(Some(trap_state)) = viol.snapshot.get(&aid) {
                    if let Some(patched) =
                        patch_add_escape_transition(st, &aid, trap_state, &target_state, "resolve")
                    {
                        let (verified, side_effects) =
                            verify_candidate_state_patch(st, &patched, &viol.invariant_id);
                        *next_id += 1;
                        let snippet = format!("{trap_state} -> {target_state} : \"resolve\"");
                        return Some(RepairHint {
                            id: format!("repair-{}", *next_id),
                            rule: "state_invariant_violation".to_owned(),
                            block_id: st.id.clone(),
                            block_type: "state_transitions".to_owned(),
                            target_id: viol.invariant_id.clone(),
                            action: "add_escape_transition".to_owned(),
                            summary: format!(
                                "Add escape transition '{trap_state} -> {target_state}' on axis '{aid}' so eventually #{} can reach its target.",
                                viol.invariant_id
                            ),
                            summary_ja: format!(
                                "到達可能性不変条件 #{} を満たすため、軸 '{aid}' の状態 '{trap_state}' から '{target_state}' への脱出遷移を追加してください。",
                                viol.invariant_id
                            ),
                            snippet,
                            verified,
                            side_effects,
                        });
                    }
                }
            }
        }
    }

    None
}

/// Synthesizes minimal, model-checked CEGIS repair hints for all detected defects in `doc`.
pub fn suggest_spec_repairs(
    doc: &InputSpecDocLite,
    related_docs: &[InputSpecDocLite],
) -> SpecRepairReport {
    let mut repairs = Vec::new();
    let mut next_id = 0usize;

    for raw in &doc.blocks {
        let btype = raw.get("type").and_then(JsonValue::as_str).unwrap_or("");
        match btype {
            "state_transitions" => {
                if let Ok(st) = serde_json::from_value::<InputStateTransitionsBlock>(raw.clone()) {
                    let analysis =
                        analyze_state_machine_full(&st, &StateMachineAnalysisOptions::default());
                    for viol in &analysis.invariant_violations {
                        if let Some(hint) = cegis_repair_state_violation(&st, viol, &mut next_id) {
                            repairs.push(hint);
                        }
                    }
                }
            }
            "decision_table" => {
                if let Ok(dt) = serde_json::from_value::<InputDecisionTableBlock>(raw.clone()) {
                    let sym = analyze_decision_table_symbolic(&dt, &SymbolicDecisionOptions::default());
                    if sym.checked && sym.uncovered_count > 0 {
                        for region in sym.uncovered_regions.iter().take(5) {
                            next_id += 1;
                            let cells: Vec<String> = dt
                                .conditions
                                .iter()
                                .map(|col| {
                                    let val = region
                                        .constraints
                                        .get(col)
                                        .cloned()
                                        .unwrap_or_else(|| "*".to_owned());
                                    format!("\"{val}\"")
                                })
                                .collect();
                            let out_count = dt.outcome_columns.as_ref().map_or(1, Vec::len);
                            let out_cells = vec!["\"<outcome>\""];
                            let outs = out_cells
                                .into_iter()
                                .cycle()
                                .take(out_count.max(1))
                                .collect::<Vec<_>>()
                                .join(" | ");
                            let snippet = format!("| {} => {} |", cells.join(" | "), outs);
                            repairs.push(RepairHint {
                                id: format!("repair-{next_id}"),
                                rule: "decision_table_gap".to_owned(),
                                block_id: dt.id.clone(),
                                block_type: "decision_table".to_owned(),
                                target_id: "gap".to_owned(),
                                action: "add_decision_rule".to_owned(),
                                summary: format!(
                                    "Add a rule in #{} covering uncovered input ({}).",
                                    dt.id,
                                    region.witness.join(" / ")
                                ),
                                summary_ja: format!(
                                    "判定表 #{} の未カバー領域（例: {}）を覆うルール行を追加してください。",
                                    dt.id,
                                    region.witness.join(" / ")
                                ),
                                snippet,
                                verified: false,
                                side_effects: Vec::new(),
                            });
                        }
                    }
                    for conflict in detect_decision_table_conflicts_full(&dt) {
                        next_id += 1;
                        let r1 = conflict.row_a + 1;
                        let r2 = conflict.row_b + 1;
                        repairs.push(RepairHint {
                            id: format!("repair-{next_id}"),
                            rule: "decision_table_conflict".to_owned(),
                            block_id: dt.id.clone(),
                            block_type: "decision_table".to_owned(),
                            target_id: conflict.target_id.clone(),
                            action: "narrow_decision_rule".to_owned(),
                            summary: format!(
                                "Disambiguate overlapping rules #{r1} and #{r2} in #{} on ({}), or switch to hit_policy = first if priority order is intended.",
                                dt.id,
                                conflict.witness.join(" / ")
                            ),
                            summary_ja: format!(
                                "判定表 #{} の競合ルール #{r1}・#{r2}（共通入力: {}）の条件を排他化するか、優先順位が意図通りなら hit_policy = first を指定してください。",
                                dt.id,
                                conflict.witness.join(" / ")
                            ),
                            snippet: "hit_policy = first".to_owned(),
                            verified: false,
                            side_effects: Vec::new(),
                        });
                    }
                    for sub in &sym.subsumed_rules {
                        next_id += 1;
                        let row = sub.rule_index + 1;
                        let earlier = sub
                            .subsumed_by
                            .iter()
                            .map(|i| format!("#{}", i + 1))
                            .collect::<Vec<_>>()
                            .join(", ");
                        repairs.push(RepairHint {
                            id: format!("repair-{next_id}"),
                            rule: "decision_table_subsumed_rule".to_owned(),
                            block_id: dt.id.clone(),
                            block_type: "decision_table".to_owned(),
                            target_id: row.to_string(),
                            action: "remove_subsumed_rule".to_owned(),
                            summary: if sub.subsumed_by.is_empty() {
                                format!("Remove unsatisfiable rule #{row} in #{} or widen its predicate.", dt.id)
                            } else {
                                format!("Remove subsumed rule #{row} in #{} or move it ahead of {earlier}.", dt.id)
                            },
                            summary_ja: if sub.subsumed_by.is_empty() {
                                format!("判定表 #{} の空条件ルール #{row} を削除するか条件を見直してください。", dt.id)
                            } else {
                                format!("判定表 #{} の包含ルール #{row} を削除するか、先行ルール（{earlier}）より前に移動してください。", dt.id)
                            },
                            snippet: format!("// Remove or reorder rule #{row} in #{}", dt.id),
                            verified: false,
                            side_effects: Vec::new(),
                        });
                    }
                }
            }
            _ => {}
        }
    }

    // Cross-block repair hints.
    let cross = verify_cross_block(doc, related_docs);
    for f in &cross.findings {
        next_id += 1;
        let (action, snippet, summary, summary_ja) = match f.rule.as_str() {
            "cross_block_state_enum_mismatch" => {
                let quoted: Vec<String> = f.missing_values.iter().map(|v| format!("\"{v}\"")).collect();
                (
                    "add_enum_values",
                    format!("enum = [..., {}]", quoted.join(", ")),
                    format!(
                        "Add missing state(s) [{}] to column '{}' enum in #{}.",
                        f.missing_values.join(", "),
                        f.target_id,
                        f.block_id
                    ),
                    format!(
                        "データモデル #{} のカラム '{}' の enum に不足状態 [{}] を追加してください。",
                        f.block_id,
                        f.target_id,
                        f.missing_values.join("・")
                    ),
                )
            }
            "cross_block_sod_violation" => {
                let role = f.role_id.as_deref().unwrap_or("<role>");
                let pm_id = f.related_block_id.as_deref().unwrap_or("rbac");
                (
                    "revoke_role_permission",
                    format!("permissions.{role} = deny"),
                    format!(
                        "Set permissions.{role} = deny on the conflicting action in #{pm_id} to restore Segregation of Duties."
                    ),
                    format!(
                        "職務分離を回復するため、権限表 #{pm_id} の競合アクションで permissions.{role} = deny を設定してください。"
                    ),
                )
            }
            "cross_block_permission_dead_transition" => {
                let pm_id = f.related_block_id.as_deref().unwrap_or("rbac");
                (
                    "grant_role_permission",
                    "permissions.<role> = allow".to_owned(),
                    format!(
                        "Grant allow/conditional to at least one role for '{}' in #{pm_id}.",
                        f.target_id
                    ),
                    format!(
                        "遷移 '{}' を実行可能にするため、権限表 #{pm_id} で少なくとも 1 ロールに allow または conditional を付与してください。",
                        f.target_id
                    ),
                )
            }
            _ => {
                let dt_id = f.related_block_id.as_deref().unwrap_or("rules");
                (
                    "fix_decision_guard",
                    format!("// Ensure #{dt_id} actively produces the required decision_outcome"),
                    format!(
                        "Update #{dt_id} (reorder/add rule) or update decision_outcome on '{}'.",
                        f.target_id
                    ),
                    format!(
                        "判定表 #{dt_id} のルールを見直すか、遷移 '{}' の decision_outcome を整合させてください。",
                        f.target_id
                    ),
                )
            }
        };
        repairs.push(RepairHint {
            id: format!("repair-{next_id}"),
            rule: f.rule.clone(),
            block_id: f.block_id.clone(),
            block_type: f.block_type.clone(),
            target_id: f.target_id.clone(),
            action: action.to_owned(),
            summary,
            summary_ja,
            snippet,
            verified: false,
            side_effects: Vec::new(),
        });
    }

    let verified_count = repairs.iter().filter(|r| r.verified).count();
    SpecRepairReport {
        spec_key: doc.spec_key.clone(),
        repairs,
        verified_count,
    }
}

// ============================================================================
// 2. Diff-Driven Boundary Test Synthesis
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SynthesizedDecisionBoundaryTest {
    #[serde(rename = "blockId")]
    pub block_id: String,
    pub label: String,
    pub kind: String, // "changed" | "newly_covered" | "newly_uncovered" | "boundary_unchanged"
    pub inputs: OrderedMap<String>,
    #[serde(rename = "beforeOutcomes")]
    pub before_outcomes: Vec<Vec<String>>,
    #[serde(rename = "afterOutcomes")]
    pub after_outcomes: Vec<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SynthesizedStateRegressionTest {
    #[serde(rename = "blockId")]
    pub block_id: String,
    pub label: String,
    pub kind: String, // "introduced_violation" | "resolved_violation" | "introduced_deadlock" | "transition_added" | "transition_removed"
    pub trace: Vec<StateMachineTraceStep>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct DiffSynthesizedTests {
    #[serde(rename = "decisionBoundaryTests")]
    pub decision_boundary_tests: Vec<SynthesizedDecisionBoundaryTest>,
    #[serde(rename = "stateRegressionTests")]
    pub state_regression_tests: Vec<SynthesizedStateRegressionTest>,
}

fn extract_boundary_numbers(constraint: &str) -> Vec<f64> {
    let mut nums = Vec::new();
    let mut cur = String::new();
    let chars: Vec<char> = constraint.chars().collect();
    for (i, &ch) in chars.iter().enumerate() {
        let is_sign = ch == '-'
            && cur.is_empty()
            && chars.get(i + 1).is_some_and(|c| c.is_ascii_digit());
        if ch.is_ascii_digit() || ch == '.' || is_sign {
            // Avoid merging `..` range operator into decimal point.
            if ch == '.' && chars.get(i + 1) == Some(&'.') {
                if !cur.is_empty() {
                    if let Ok(n) = cur.parse::<f64>() {
                        nums.push(n);
                    }
                    cur.clear();
                }
                continue;
            }
            if ch == '.' && i > 0 && chars[i - 1] == '.' {
                continue;
            }
            cur.push(ch);
        } else if !cur.is_empty() {
            if let Ok(n) = cur.parse::<f64>() {
                nums.push(n);
            }
            cur.clear();
        }
    }
    if !cur.is_empty() {
        if let Ok(n) = cur.parse::<f64>() {
            nums.push(n);
        }
    }
    nums
}

fn format_num_clean(n: f64) -> String {
    if n.fract() == 0.0 && n.abs() < 1e15 {
        format!("{}", n as i64)
    } else {
        format!("{n}")
    }
}

fn eval_outcomes(dt: &InputDecisionTableBlock, vec: &[String]) -> Vec<Vec<String>> {
    let opts: Vec<Option<String>> = vec.iter().cloned().map(Some).collect();
    evaluate_decision_table_full(dt, &opts).outcomes
}

/// Synthesizes boundary-pair decision tests and state-machine regression traces
/// directly from the semantic diff between `before` and `after`.
pub fn synthesize_diff_tests(
    before: &InputSpecDocLite,
    after: &InputSpecDocLite,
) -> DiffSynthesizedTests {
    let mut out = DiffSynthesizedTests::default();

    let mut before_dts: HashMap<String, InputDecisionTableBlock> = HashMap::new();
    let mut before_sts: HashMap<String, InputStateTransitionsBlock> = HashMap::new();
    for raw in &before.blocks {
        match raw.get("type").and_then(JsonValue::as_str).unwrap_or("") {
            "decision_table" => {
                if let Ok(dt) = serde_json::from_value::<InputDecisionTableBlock>(raw.clone()) {
                    before_dts.insert(dt.id.clone(), dt);
                }
            }
            "state_transitions" => {
                if let Ok(st) = serde_json::from_value::<InputStateTransitionsBlock>(raw.clone()) {
                    before_sts.insert(st.id.clone(), st);
                }
            }
            _ => {}
        }
    }

    for raw in &after.blocks {
        match raw.get("type").and_then(JsonValue::as_str).unwrap_or("") {
            "decision_table" => {
                let Ok(after_dt) = serde_json::from_value::<InputDecisionTableBlock>(raw.clone())
                else {
                    continue;
                };
                let Some(before_dt) = before_dts.get(&after_dt.id) else {
                    continue;
                };
                let eq = check_decision_table_equivalence(
                    before_dt,
                    &after_dt,
                    &SymbolicDecisionOptions::default(),
                );
                if !eq.comparable || eq.equivalent {
                    continue;
                }
                let mut seen_vectors: BTreeSet<String> = BTreeSet::new();

                for region in &eq.changed_regions {
                    // 1. Primary witness for the changed region.
                    let key = region.witness.join("\u{0}");
                    if seen_vectors.insert(key) {
                        let mut inputs = OrderedMap::new();
                        for (col, val) in after_dt.conditions.iter().zip(region.witness.iter()) {
                            inputs.insert(col.clone(), val.clone());
                        }
                        out.decision_boundary_tests.push(SynthesizedDecisionBoundaryTest {
                            block_id: after_dt.id.clone(),
                            label: format!("witness({})", region.witness.join(", ")),
                            kind: region.kind.clone(),
                            inputs,
                            before_outcomes: region.before_outcomes.clone(),
                            after_outcomes: region.after_outcomes.clone(),
                        });
                    }

                    // 2. Boundary probes (b - step, b, b + step) around numeric interval boundaries!
                    for (col_idx, col_name) in after_dt.conditions.iter().enumerate() {
                        let Some(constraint) = region.region.get(col_name) else {
                            continue;
                        };
                        let boundaries = extract_boundary_numbers(constraint);
                        for b in boundaries {
                            let step = if b.fract() == 0.0 { 1.0 } else { 0.1 };
                            for probe in [b - step, b, b + step] {
                                let mut cand_vec = region.witness.clone();
                                if col_idx >= cand_vec.len() {
                                    continue;
                                }
                                cand_vec[col_idx] = format_num_clean(probe);
                                let k = cand_vec.join("\u{0}");
                                if !seen_vectors.insert(k) {
                                    continue;
                                }
                                let bo = eval_outcomes(before_dt, &cand_vec);
                                let ao = eval_outcomes(&after_dt, &cand_vec);
                                let kind = if bo == ao {
                                    "boundary_unchanged"
                                } else if bo.is_empty() {
                                    "newly_covered"
                                } else if ao.is_empty() {
                                    "newly_uncovered"
                                } else {
                                    "changed"
                                };
                                let mut inputs = OrderedMap::new();
                                for (c, v) in after_dt.conditions.iter().zip(cand_vec.iter()) {
                                    inputs.insert(c.clone(), v.clone());
                                }
                                out.decision_boundary_tests.push(SynthesizedDecisionBoundaryTest {
                                    block_id: after_dt.id.clone(),
                                    label: format!("boundary({col_name}={})", cand_vec[col_idx]),
                                    kind: kind.to_owned(),
                                    inputs,
                                    before_outcomes: bo,
                                    after_outcomes: ao,
                                });
                            }
                        }
                    }
                }
            }
            "state_transitions" => {
                let Ok(after_st) =
                    serde_json::from_value::<InputStateTransitionsBlock>(raw.clone())
                else {
                    continue;
                };
                let Some(before_st) = before_sts.get(&after_st.id) else {
                    continue;
                };
                let diff = diff_state_machine_behavior(
                    before_st,
                    &after_st,
                    &StateMachineAnalysisOptions::default(),
                );
                for v in diff.newly_violated_invariants {
                    out.state_regression_tests.push(SynthesizedStateRegressionTest {
                        block_id: after_st.id.clone(),
                        label: format!("introduced_violation:#{}", v.invariant_id),
                        kind: "introduced_violation".to_owned(),
                        trace: v.trace,
                    });
                }
                for v in diff.resolved_invariant_violations {
                    out.state_regression_tests.push(SynthesizedStateRegressionTest {
                        block_id: after_st.id.clone(),
                        label: format!("resolved_violation:#{}", v.invariant_id),
                        kind: "resolved_violation".to_owned(),
                        trace: v.trace,
                    });
                }
                for d in diff.newly_deadlocked {
                    let after_analysis =
                        analyze_state_machine_full(&after_st, &StateMachineAnalysisOptions::default());
                    let trace = after_analysis
                        .deadlock_traces
                        .into_iter()
                        .find(|dt| dt.snapshot == d)
                        .map(|dt| dt.trace)
                        .unwrap_or_default();
                    out.state_regression_tests.push(SynthesizedStateRegressionTest {
                        block_id: after_st.id.clone(),
                        label: "introduced_deadlock".to_owned(),
                        kind: "introduced_deadlock".to_owned(),
                        trace,
                    });
                }
                for tr in diff.added_transitions {
                    out.state_regression_tests.push(SynthesizedStateRegressionTest {
                        block_id: after_st.id.clone(),
                        label: format!("transition_added:{}", tr.key),
                        kind: "transition_added".to_owned(),
                        trace: vec![StateMachineTraceStep {
                            axis_id: tr.axis_id,
                            kind: if tr.from.is_none() { "create" } else { "transition" }.to_owned(),
                            from: tr.from,
                            to: tr.to,
                            event: tr.event,
                            sync: None,
                        }],
                    });
                }
                for tr in diff.removed_transitions {
                    out.state_regression_tests.push(SynthesizedStateRegressionTest {
                        block_id: after_st.id.clone(),
                        label: format!("transition_removed:{}", tr.key),
                        kind: "transition_removed".to_owned(),
                        trace: vec![StateMachineTraceStep {
                            axis_id: tr.axis_id,
                            kind: if tr.from.is_none() { "create" } else { "transition" }.to_owned(),
                            from: tr.from,
                            to: tr.to,
                            event: tr.event,
                            sync: None,
                        }],
                    });
                }
            }
            _ => {}
        }
    }

    out
}

// ============================================================================
// 3. Unified Formal Verification Summary (shared by MCP `jiku_verify` & WASM)
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DecisionTableProofSummary {
    #[serde(rename = "blockId")]
    pub block_id: String,
    pub method: String,
    pub complete: bool,
    pub truncated: bool,
    #[serde(rename = "domainSize")]
    pub domain_size: u64,
    #[serde(rename = "conflictCount")]
    pub conflict_count: usize,
    #[serde(rename = "uncoveredCount")]
    pub uncovered_count: u64,
    #[serde(rename = "subsumedRuleCount")]
    pub subsumed_rule_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct StateMachineProofSummary {
    #[serde(rename = "blockId")]
    pub block_id: String,
    pub method: String,
    pub complete: bool,
    pub truncated: bool,
    #[serde(rename = "reachableStateCount")]
    pub reachable_state_count: u64,
    #[serde(rename = "invariantsProved")]
    pub invariants_proved: Vec<String>,
    #[serde(rename = "violationCount")]
    pub violation_count: usize,
    #[serde(rename = "deadlockCount")]
    pub deadlock_count: usize,
    #[serde(rename = "unreachableTransitionCount")]
    pub unreachable_transition_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FormalVerificationSummary {
    #[serde(rename = "specKey")]
    pub spec_key: String,
    pub verdict: String, // "verified" | "failed" | "incomplete"
    pub complete: bool,
    #[serde(rename = "decisionTables")]
    pub decision_tables: Vec<DecisionTableProofSummary>,
    #[serde(rename = "stateMachines")]
    pub state_machines: Vec<StateMachineProofSummary>,
    #[serde(rename = "crossBlock")]
    pub cross_block: CrossBlockVerificationReport,
    #[serde(default)]
    pub repairs: Vec<RepairHint>,
    #[serde(default)]
    pub unchecked: Vec<String>,
}

pub fn build_formal_verification_summary(
    doc: &InputSpecDocLite,
    related_docs: &[InputSpecDocLite],
    include_repairs: bool,
) -> FormalVerificationSummary {
    let mut decision_tables = Vec::new();
    let mut state_machines = Vec::new();
    let mut unchecked = Vec::new();
    let mut has_failure = false;

    for raw in &doc.blocks {
        match raw.get("type").and_then(JsonValue::as_str).unwrap_or("") {
            "decision_table" => {
                if let Ok(dt) = serde_json::from_value::<InputDecisionTableBlock>(raw.clone()) {
                    let sym = analyze_decision_table_symbolic(&dt, &SymbolicDecisionOptions::default());
                    let conflicts = detect_decision_table_conflicts_full(&dt);
                    let conflict_count = conflicts.len();
                    let subsumed_rule_count = sym.subsumed_rules.len();
                    let has_declared_domains = dt
                        .condition_domains
                        .as_ref()
                        .is_some_and(|doms| dt.conditions.iter().all(|c| doms.contains_key(c)));
                    let effective_uncovered = if has_declared_domains {
                        sym.uncovered_count
                    } else {
                        0
                    };
                    if conflict_count > 0 || effective_uncovered > 0 || subsumed_rule_count > 0 {
                        has_failure = true;
                    }
                    if has_declared_domains && sym.truncated {
                        unchecked.push(format!("decision_table#{} (truncated)", dt.id));
                    }
                    decision_tables.push(DecisionTableProofSummary {
                        block_id: dt.id,
                        method: sym.method,
                        complete: !has_declared_domains || !sym.truncated,
                        truncated: has_declared_domains && sym.truncated,
                        domain_size: sym.domain_size,
                        conflict_count,
                        uncovered_count: effective_uncovered,
                        subsumed_rule_count,
                    });
                }
            }
            "state_transitions" => {
                if let Ok(st) = serde_json::from_value::<InputStateTransitionsBlock>(raw.clone()) {
                    let analysis =
                        analyze_state_machine_full(&st, &StateMachineAnalysisOptions::default());
                    let (method, reachable_u64, invariants_proved) = if analysis.truncated {
                        ("truncated".to_owned(), analysis.reachable_state_count as u64, Vec::new())
                    } else if analysis.reachable_state_count > 2048 {
                        let sym = analyze_state_machine_symbolic(&st, &SymbolicStateOptions::default());
                        (
                            sym.method,
                            sym.reachable_state_count,
                            sym.invariants_proved,
                        )
                    } else {
                        let violated_ids: BTreeSet<&str> = analysis
                            .invariant_violations
                            .iter()
                            .map(|v| v.invariant_id.as_str())
                            .collect();
                        let proved: Vec<String> = st
                            .invariants
                            .iter()
                            .flatten()
                            .filter(|inv| !violated_ids.contains(inv.id.as_str()))
                            .map(|inv| inv.id.clone())
                            .collect();
                        ("explicit_bfs".to_owned(), analysis.reachable_state_count as u64, proved)
                    };
                    let violation_count = analysis.invariant_violations.len();
                    let deadlock_count = analysis.deadlock_snapshots.len();
                    let unreachable_transition_count = analysis.unreachable_transitions.len();
                    if violation_count > 0 || deadlock_count > 0 || unreachable_transition_count > 0 {
                        has_failure = true;
                    }
                    if analysis.truncated {
                        unchecked.push(format!("state_transitions#{} (truncated)", st.id));
                    }
                    state_machines.push(StateMachineProofSummary {
                        block_id: st.id,
                        method,
                        complete: !analysis.truncated,
                        truncated: analysis.truncated,
                        reachable_state_count: reachable_u64,
                        invariants_proved,
                        violation_count,
                        deadlock_count,
                        unreachable_transition_count,
                    });
                }
            }
            _ => {}
        }
    }

    let cross_block = verify_cross_block(doc, related_docs);
    if !cross_block.findings.is_empty() {
        has_failure = true;
    }

    let repairs = if include_repairs {
        suggest_spec_repairs(doc, related_docs).repairs
    } else {
        Vec::new()
    };

    let complete = unchecked.is_empty();
    let verdict = if has_failure {
        "failed"
    } else if !complete {
        "incomplete"
    } else {
        "verified"
    };

    FormalVerificationSummary {
        spec_key: doc.spec_key.clone(),
        verdict: verdict.to_owned(),
        complete,
        decision_tables,
        state_machines,
        cross_block,
        repairs,
        unchecked,
    }
}

pub fn build_formal_verification_summary_native(
    doc: &crate::model::SpecDocument,
    include_repairs: bool,
) -> FormalVerificationSummary {
    build_formal_verification_summary_native_with_related(doc, &[], include_repairs)
}

pub fn build_formal_verification_summary_native_with_related(
    doc: &crate::model::SpecDocument,
    related_docs: &[&crate::model::SpecDocument],
    include_repairs: bool,
) -> FormalVerificationSummary {
    let lite = spec_document_to_lite(doc);
    let related_lites: Vec<InputSpecDocLite> = related_docs
        .iter()
        .map(|d| spec_document_to_lite(d))
        .collect();
    build_formal_verification_summary(&lite, &related_lites, include_repairs)
}

#[allow(dead_code)]
fn _keep_format_key_used() -> String {
    format_state_transition_key("main", None, "s0", "init")
}
