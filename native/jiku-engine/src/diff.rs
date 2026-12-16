//! Pure Rust semantic AST diff + behavioral diff for Jiku v2 documents.

use crate::intervals::{detect_decision_table_conflicts, evaluate_decision_table};
use crate::model::{
    DecisionTableBlock, PermissionMatrixBlock, SpecBlock, SpecDocument, StateTransitionsBlock,
};
use crate::state_machine::analyze_state_machine;
use jiku_core::{diff_jiku_ast, format_jiku_diff_summary, parse_jiku_core};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DecisionDiffSummary {
    pub block_id: String,
    pub before_rules: usize,
    pub after_rules: usize,
    pub added_conflicts: usize,
    pub resolved_conflicts: usize,
    pub changed_domain_inputs: Vec<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct StateDiffSummary {
    pub block_id: String,
    pub before_reachable: usize,
    pub after_reachable: usize,
    pub added_deadlocks: Vec<String>,
    pub resolved_deadlocks: Vec<String>,
    pub added_invariant_violations: Vec<String>,
    pub resolved_invariant_violations: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PermissionChange {
    pub action: String,
    pub role_id: String,
    pub before: Option<String>,
    pub after: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PermissionDiffSummary {
    pub block_id: String,
    pub changes: Vec<PermissionChange>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct BehaviorDiffResult {
    pub ast_summary: String,
    pub has_changes: bool,
    pub decision_tables: Vec<DecisionDiffSummary>,
    pub state_machines: Vec<StateDiffSummary>,
    pub permission_matrices: Vec<PermissionDiffSummary>,
}

fn diff_decision_tables(before: &DecisionTableBlock, after: &DecisionTableBlock) -> Option<DecisionDiffSummary> {
    let bc = detect_decision_table_conflicts(before);
    let ac = detect_decision_table_conflicts(after);
    let b_set: BTreeSet<(usize, usize)> = bc.iter().map(|c| (c.row_a, c.row_b)).collect();
    let a_set: BTreeSet<(usize, usize)> = ac.iter().map(|c| (c.row_a, c.row_b)).collect();
    let added_conflicts = a_set.difference(&b_set).count();
    let resolved_conflicts = b_set.difference(&a_set).count();

    let mut changed_domain_inputs = Vec::new();
    if before.conditions == after.conditions && !before.conditions.is_empty() {
        let mut domain_cols = Vec::new();
        let mut total = 1usize;
        let mut ok = true;
        for col in &before.conditions {
            let mut vals: BTreeSet<String> = BTreeSet::new();
            if let Some(d) = before.condition_domains.get(col) {
                vals.extend(d.iter().cloned());
            }
            if let Some(d) = after.condition_domains.get(col) {
                vals.extend(d.iter().cloned());
            }
            if vals.is_empty() {
                ok = false;
                break;
            }
            total = total.saturating_mul(vals.len());
            if total > 64 {
                ok = false;
                break;
            }
            domain_cols.push(vals.into_iter().collect::<Vec<_>>());
        }
        if ok {
            let mut combos = vec![Vec::new()];
            for col in domain_cols {
                let mut next = Vec::new();
                for prefix in &combos {
                    for v in &col {
                        let mut r = prefix.clone();
                        r.push(v.clone());
                        next.push(r);
                    }
                }
                combos = next;
            }
            for combo in combos {
                let b_res = evaluate_decision_table(before, &combo);
                let a_res = evaluate_decision_table(after, &combo);
                if b_res != a_res {
                    changed_domain_inputs.push(combo);
                }
            }
        }
    }

    if before.rules.len() == after.rules.len()
        && added_conflicts == 0
        && resolved_conflicts == 0
        && changed_domain_inputs.is_empty()
        && before.rules == after.rules
    {
        return None;
    }

    Some(DecisionDiffSummary {
        block_id: after.id.clone(),
        before_rules: before.rules.len(),
        after_rules: after.rules.len(),
        added_conflicts,
        resolved_conflicts,
        changed_domain_inputs,
    })
}

fn diff_state_machines(before: &StateTransitionsBlock, after: &StateTransitionsBlock) -> Option<StateDiffSummary> {
    let ba = analyze_state_machine(before);
    let aa = analyze_state_machine(after);
    let b_dl: BTreeSet<&str> = ba.deadlocks.iter().map(String::as_str).collect();
    let a_dl: BTreeSet<&str> = aa.deadlocks.iter().map(String::as_str).collect();
    let added_deadlocks: Vec<String> = a_dl.difference(&b_dl).map(|s| (*s).to_string()).collect();
    let resolved_deadlocks: Vec<String> = b_dl.difference(&a_dl).map(|s| (*s).to_string()).collect();

    let b_inv: BTreeSet<&str> = ba.invariant_violations.iter().map(|v| v.invariant_id.as_str()).collect();
    let a_inv: BTreeSet<&str> = aa.invariant_violations.iter().map(|v| v.invariant_id.as_str()).collect();
    let added_invariant_violations: Vec<String> = a_inv.difference(&b_inv).map(|s| (*s).to_string()).collect();
    let resolved_invariant_violations: Vec<String> = b_inv.difference(&a_inv).map(|s| (*s).to_string()).collect();

    if ba.reachable_state_count == aa.reachable_state_count
        && added_deadlocks.is_empty()
        && resolved_deadlocks.is_empty()
        && added_invariant_violations.is_empty()
        && resolved_invariant_violations.is_empty()
    {
        return None;
    }

    Some(StateDiffSummary {
        block_id: after.id.clone(),
        before_reachable: ba.reachable_state_count,
        after_reachable: aa.reachable_state_count,
        added_deadlocks,
        resolved_deadlocks,
        added_invariant_violations,
        resolved_invariant_violations,
    })
}

fn diff_permissions(before: &PermissionMatrixBlock, after: &PermissionMatrixBlock) -> Option<PermissionDiffSummary> {
    let b_map: HashMap<&str, &HashMap<String, String>> = HashMap::new();
    let _ = b_map;
    let b_actions: HashMap<&str, &crate::model::PermissionAction> =
        before.actions.iter().map(|a| (a.action.as_str(), a)).collect();
    let a_actions: HashMap<&str, &crate::model::PermissionAction> =
        after.actions.iter().map(|a| (a.action.as_str(), a)).collect();

    let mut all_actions: BTreeSet<&str> = BTreeSet::new();
    all_actions.extend(b_actions.keys().copied());
    all_actions.extend(a_actions.keys().copied());

    let mut all_roles: BTreeSet<&str> = BTreeSet::new();
    for r in &before.roles {
        all_roles.insert(r.id.as_str());
    }
    for r in &after.roles {
        all_roles.insert(r.id.as_str());
    }

    let mut changes = Vec::new();
    for act in all_actions {
        for role in &all_roles {
            let bv = b_actions.get(act).and_then(|a| a.permissions.get(*role)).cloned();
            let av = a_actions.get(act).and_then(|a| a.permissions.get(*role)).cloned();
            if bv != av {
                changes.push(PermissionChange {
                    action: act.to_string(),
                    role_id: (*role).to_string(),
                    before: bv,
                    after: av,
                });
            }
        }
    }

    if changes.is_empty() {
        None
    } else {
        Some(PermissionDiffSummary {
            block_id: after.id.clone(),
            changes,
        })
    }
}

pub fn compute_behavior_diff(
    before_src: &str,
    after_src: &str,
    before_doc: Option<&SpecDocument>,
    after_doc: Option<&SpecDocument>,
) -> BehaviorDiffResult {
    let b_ast = parse_jiku_core(before_src);
    let a_ast = parse_jiku_core(after_src);
    let ast_diff = diff_jiku_ast(&b_ast.ast, &a_ast.ast);
    let ast_summary = format_jiku_diff_summary(&ast_diff);

    let mut decision_tables = Vec::new();
    let mut state_machines = Vec::new();
    let mut permission_matrices = Vec::new();

    if let (Some(bd), Some(ad)) = (before_doc, after_doc) {
        let before_by_id: HashMap<&str, &SpecBlock> =
            bd.blocks.iter().map(|b| (b.id(), b)).collect();
        for ab in &ad.blocks {
            let Some(bb) = before_by_id.get(ab.id()) else {
                continue;
            };
            match (bb, ab) {
                (SpecBlock::DecisionTable(b), SpecBlock::DecisionTable(a)) => {
                    if let Some(d) = diff_decision_tables(b, a) {
                        decision_tables.push(d);
                    }
                }
                (SpecBlock::StateTransitions(b), SpecBlock::StateTransitions(a)) => {
                    if let Some(d) = diff_state_machines(b, a) {
                        state_machines.push(d);
                    }
                }
                (SpecBlock::PermissionMatrix(b), SpecBlock::PermissionMatrix(a)) => {
                    if let Some(d) = diff_permissions(b, a) {
                        permission_matrices.push(d);
                    }
                }
                _ => {}
            }
        }
    }

    let has_changes = !ast_diff.block_changes.is_empty()
        || ast_diff.header_changed
        || ast_diff.block_order_changed
        || !ast_diff.header_changes.is_empty()
        || !decision_tables.is_empty()
        || !state_machines.is_empty()
        || !permission_matrices.is_empty();

    BehaviorDiffResult {
        ast_summary,
        has_changes,
        decision_tables,
        state_machines,
        permission_matrices,
    }
}
