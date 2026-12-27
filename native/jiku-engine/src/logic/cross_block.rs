//! Cross-block formal verification engine (Pure Rust, zero external deps).
//!
//! Formally verifies consistency across coupled Jiku standard blocks:
//! 1. `state_transitions` × `decision_table`: proves whether a transition's
//!    `decision_ref` + `decision_outcome` guard is satisfiable under the
//!    referenced decision table's symbolic semantics (accounting for `first`
//!    rule subsumption and empty interval predicates).
//! 2. `state_transitions` × `permission_matrix`: performs per-role reachability
//!    model checking to detect RBAC-dead transitions
//!    (`cross_block_permission_dead_transition`) and Segregation-of-Duties /
//!    privilege-escalation violations (`cross_block_sod_violation`).
//! 3. `state_transitions` × `data_model` (physical): proves that every
//!    reachable state of a referenced state machine / axis fits inside the
//!    physical column's declared `enum` (`cross_block_state_enum_mismatch`).

use crate::logic::state_machine::{
    StateMachineAnalysisOptions, StateMachineAxisModel, StateMachineModel,
    StateMachineTraceStep, analyze_state_machine_full, build_state_machine_model,
    format_state_transition_key,
};
use crate::logic::symbolic_decision::analyze_decision_table_symbolic;
use crate::logic::{
    InputConditionCell, InputDataModelBlock, InputDecisionRule, InputDecisionTableBlock,
    InputPermissionAction, InputPermissionMatrixBlock, InputPermissionRole, InputSpecDocLite,
    InputStateTransitionsBlock, InputTransitionRequires, OrderedMap,
};
use serde::{Deserialize, Serialize};
use serde_json::Value as JsonValue;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};

const MAX_ROLE_BFS_STATES: usize = 2048;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CrossBlockFinding {
    pub rule: String,
    #[serde(rename = "blockId")]
    pub block_id: String,
    #[serde(rename = "blockType")]
    pub block_type: String,
    #[serde(rename = "targetId")]
    pub target_id: String,
    #[serde(rename = "relatedBlockId", skip_serializing_if = "Option::is_none")]
    pub related_block_id: Option<String>,
    #[serde(rename = "relatedSpecKey", skip_serializing_if = "Option::is_none")]
    pub related_spec_key: Option<String>,
    pub detail: String,
    #[serde(rename = "detailJa")]
    pub detail_ja: String,
    #[serde(rename = "roleId", skip_serializing_if = "Option::is_none")]
    pub role_id: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub trace: Vec<StateMachineTraceStep>,
    #[serde(rename = "missingValues", default, skip_serializing_if = "Vec::is_empty")]
    pub missing_values: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RoleReachabilitySummary {
    #[serde(rename = "stateBlockId")]
    pub state_block_id: String,
    #[serde(rename = "permissionBlockId")]
    pub permission_block_id: String,
    #[serde(rename = "roleId")]
    pub role_id: String,
    #[serde(rename = "reachableStateCount")]
    pub reachable_state_count: usize,
    #[serde(rename = "reachableStates")]
    pub reachable_states: Vec<String>,
    #[serde(rename = "reachableTerminals")]
    pub reachable_terminals: Vec<String>,
    #[serde(rename = "canReachTerminal")]
    pub can_reach_terminal: bool,
    pub truncated: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct CrossBlockVerificationReport {
    #[serde(rename = "specKey")]
    pub spec_key: String,
    pub findings: Vec<CrossBlockFinding>,
    #[serde(rename = "roleReachability")]
    pub role_reachability: Vec<RoleReachabilitySummary>,
    #[serde(rename = "checkedGuards")]
    pub checked_guards: usize,
    #[serde(rename = "checkedPermissions")]
    pub checked_permissions: usize,
    #[serde(rename = "checkedEnums")]
    pub checked_enums: usize,
}

/// Parses `spec://PAGE#block`, `spec://PAGE#block.sub`, or `&PAGE#block(.sub)`.
fn parse_spec_ref(uri: &str) -> Option<(String, String, Option<String>)> {
    let rest = uri
        .strip_prefix("spec://")
        .or_else(|| uri.strip_prefix('&'))?;
    let (page, frag) = rest.split_once('#')?;
    if page.is_empty() || page.contains('?') || frag.is_empty() {
        return None;
    }
    if let Some((block_id, sub)) = frag.split_once('.') {
        Some((
            page.to_owned(),
            block_id.to_owned(),
            if sub.is_empty() {
                None
            } else {
                Some(sub.to_owned())
            },
        ))
    } else {
        Some((page.to_owned(), frag.to_owned(), None))
    }
}

#[derive(Clone)]
struct EdgeMeta {
    key: String,
    event: String,
    decision_ref: Option<String>,
    decision_outcome: Option<String>,
    allowed_roles: Option<Vec<String>>,
    edge_ref: Option<String>,
}

fn collect_edge_metas(st: &InputStateTransitionsBlock) -> Vec<EdgeMeta> {
    let mut out = Vec::new();
    if st.mode == "multi" {
        for axis in st.axes.iter().flatten() {
            for ct in axis.creation_transitions.iter().flatten() {
                out.push(EdgeMeta {
                    key: format_state_transition_key(&axis.id, None, &ct.to, &ct.event),
                    event: ct.event.clone(),
                    decision_ref: ct.decision_ref.clone(),
                    decision_outcome: ct.decision_outcome.clone(),
                    allowed_roles: ct.allowed_roles.clone(),
                    edge_ref: ct.r#ref.clone(),
                });
            }
            for tr in &axis.transitions {
                out.push(EdgeMeta {
                    key: format_state_transition_key(&axis.id, Some(&tr.from), &tr.to, &tr.event),
                    event: tr.event.clone(),
                    decision_ref: tr.decision_ref.clone(),
                    decision_outcome: tr.decision_outcome.clone(),
                    allowed_roles: tr.allowed_roles.clone(),
                    edge_ref: tr.r#ref.clone(),
                });
            }
        }
    } else {
        let axis_id = "main".to_owned();
        for ct in st.creation_transitions.iter().flatten() {
            out.push(EdgeMeta {
                key: format_state_transition_key(&axis_id, None, &ct.to, &ct.event),
                event: ct.event.clone(),
                decision_ref: ct.decision_ref.clone(),
                decision_outcome: ct.decision_outcome.clone(),
                allowed_roles: ct.allowed_roles.clone(),
                edge_ref: ct.r#ref.clone(),
            });
        }
        for tr in st.transitions.iter().flatten() {
            out.push(EdgeMeta {
                key: format_state_transition_key(&axis_id, Some(&tr.from), &tr.to, &tr.event),
                event: tr.event.clone(),
                decision_ref: tr.decision_ref.clone(),
                decision_outcome: tr.decision_outcome.clone(),
                allowed_roles: tr.allowed_roles.clone(),
                edge_ref: tr.r#ref.clone(),
            });
        }
    }
    out
}

fn outcome_matches(outcomes: &[String], expected: &str) -> bool {
    let want = expected.trim();
    if outcomes.iter().map(|s| s.trim()).collect::<Vec<_>>().join(" / ") == want {
        return true;
    }
    if outcomes.len() == 1 && outcomes[0].trim() == want {
        return true;
    }
    outcomes.iter().any(|o| o.trim() == want)
}

fn verify_decision_guards(
    st: &InputStateTransitionsBlock,
    edges: &[EdgeMeta],
    decision_tables: &HashMap<(String, String), InputDecisionTableBlock>,
    report: &mut CrossBlockVerificationReport,
) {
    // Cache symbolic analysis per (spec_key, dt_id) so each referenced table is solved once.
    let mut sym_cache: HashMap<(String, String), (bool, HashSet<usize>)> = HashMap::new();

    for edge in edges {
        let (Some(dref), Some(expected)) = (&edge.decision_ref, &edge.decision_outcome) else {
            continue;
        };
        let Some((page, dt_id, _)) = parse_spec_ref(dref) else {
            continue;
        };
        let key = (page.clone(), dt_id.clone());
        let Some(dt) = decision_tables.get(&key) else {
            continue;
        };
        report.checked_guards += 1;

        let (truncated, subsumed_set) = sym_cache.entry(key).or_insert_with(|| {
            let sym = analyze_decision_table_symbolic(dt, &Default::default());
            let set: HashSet<usize> = sym.subsumed_rules.iter().map(|s| s.rule_index).collect();
            (sym.truncated, set)
        });

        let matching_indices: Vec<usize> = dt
            .rules
            .iter()
            .enumerate()
            .filter(|(_, r)| outcome_matches(&r.outcomes, expected))
            .map(|(idx, _)| idx)
            .collect();

        let satisfiable = if *truncated {
            !matching_indices.is_empty()
        } else {
            matching_indices.iter().any(|idx| !subsumed_set.contains(idx))
        };

        if !satisfiable {
            let detail = if matching_indices.is_empty() {
                format!(
                    "Transition '{}' in #{} requires outcome '{}' from decision table #{}, which no rule produces.",
                    edge.event, st.id, expected, dt.id
                )
            } else {
                format!(
                    "Transition '{}' in #{} requires outcome '{}' from decision table #{}, but every rule producing it is subsumed or unsatisfiable.",
                    edge.event, st.id, expected, dt.id
                )
            };
            let detail_ja = if matching_indices.is_empty() {
                format!(
                    "状態遷移「{}」(#{}) の遷移「{}」は判定表 #{} の結果「{}」を要求しますが、該当結果を返すルールが存在しません。",
                    st.title, st.id, edge.event, dt.id, expected
                )
            } else {
                format!(
                    "状態遷移「{}」(#{}) の遷移「{}」は判定表 #{} の結果「{}」を要求しますが、該当ルールがすべて先行ルールに包含されているか空条件のため発火できません。",
                    st.title, st.id, edge.event, dt.id, expected
                )
            };
            report.findings.push(CrossBlockFinding {
                rule: "cross_block_unsatisfiable_guard".to_owned(),
                block_id: st.id.clone(),
                block_type: "state_transitions".to_owned(),
                target_id: edge.key.clone(),
                related_block_id: Some(dt.id.clone()),
                related_spec_key: Some(page),
                detail,
                detail_ja,
                role_id: None,
                trace: Vec::new(),
                missing_values: Vec::new(),
            });
        }
    }
}

fn requires_satisfied(
    requires: Option<&InputTransitionRequires>,
    axes: &OrderedMap<Option<String>>,
    flags: &OrderedMap<bool>,
) -> bool {
    let Some(req) = requires else {
        return true;
    };
    if let Some(req_axes) = &req.axes {
        for (aid, allowed) in req_axes.iter() {
            let cur = axes.get(aid).cloned().flatten();
            if !cur.is_some_and(|s| allowed.iter().any(|a| a == &s)) {
                return false;
            }
        }
    }
    if let Some(req_flags) = &req.flags {
        for (fid, expected) in req_flags.iter() {
            let cur = flags.get(fid).copied().unwrap_or(false);
            if cur != *expected {
                return false;
            }
        }
    }
    true
}

fn snapshot_sig(
    axes: &OrderedMap<Option<String>>,
    flags: &OrderedMap<bool>,
    axis_order: &[String],
    flag_order: &[String],
) -> String {
    let mut parts = Vec::with_capacity(axis_order.len() + flag_order.len());
    for aid in axis_order {
        let v = axes.get(aid).cloned().flatten().unwrap_or_else(|| "∅".to_owned());
        parts.push(format!("{aid}={v}"));
    }
    for fid in flag_order {
        let v = flags.get(fid).copied().unwrap_or(false);
        parts.push(format!("{fid}={v}"));
    }
    parts.join("|")
}

fn format_axes_label(axes: &OrderedMap<Option<String>>, single_mode: bool) -> String {
    if single_mode {
        return axes
            .0
            .first()
            .and_then(|(_, v)| v.clone())
            .unwrap_or_else(|| "∅".to_owned());
    }
    axes.iter()
        .map(|(k, v)| format!("{}={}", k, v.as_deref().unwrap_or("∅")))
        .collect::<Vec<_>>()
        .join(", ")
}

fn is_all_terminal(axes: &OrderedMap<Option<String>>, model: &StateMachineModel) -> bool {
    let mut has_any_terminal = false;
    for ax in &model.axes {
        if !ax.terminal.is_empty() {
            has_any_terminal = true;
            let cur = axes.get(&ax.id).cloned().flatten();
            if !cur.is_some_and(|s| ax.terminal.iter().any(|t| t == &s)) {
                return false;
            }
        }
    }
    has_any_terminal
}

struct RoleBfsResult {
    reachable_state_count: usize,
    reachable_states: Vec<String>,
    reachable_terminals: Vec<String>,
    truncated: bool,
    /// For each transition key fired in at least one reachable trace, the shortest trace ending with that key.
    shortest_trace_to_edge: HashMap<String, Vec<StateMachineTraceStep>>,
    /// Shortest trace that fires BOTH k1 and k2 for a disjoint pair (k1, k2).
    sod_pair_witness: Option<(String, String, Vec<StateMachineTraceStep>)>,
}

fn run_role_restricted_bfs(
    st: &InputStateTransitionsBlock,
    allowed_keys: &HashSet<String>,
    disjoint_pairs: &[(String, String)],
) -> RoleBfsResult {
    let model = build_state_machine_model(st);
    let single_mode = st.mode != "multi";

    let axis_order: Vec<String> = model.axes.iter().map(|a| a.id.clone()).collect();
    let flag_order: Vec<String> = model.flags.iter().map(|f| f.id.clone()).collect();

    let mut init_axes = OrderedMap::new();
    for ax in &model.axes {
        let start = if !ax.creations.is_empty() {
            None
        } else {
            ax.initial.clone()
        };
        init_axes.insert(ax.id.clone(), start);
    }
    let mut init_flags = OrderedMap::new();
    for fl in &model.flags {
        init_flags.insert(fl.id.clone(), fl.default_value);
    }

    // Group synced transitions by sync group id across axes (BTreeMap for deterministic BFS order).
    let mut sync_groups: BTreeMap<String, Vec<(&StateMachineAxisModel, &crate::logic::state_machine::StateMachineTransitionEdge)>> =
        BTreeMap::new();
    for ax in &model.axes {
        for tr in ax.creations.iter().chain(ax.transitions.iter()) {
            if let Some(sg) = &tr.sync {
                sync_groups.entry(sg.clone()).or_default().push((ax, tr));
            }
        }
    }

    let mut visited: HashSet<String> = HashSet::new();
    let mut queue: VecDeque<(OrderedMap<Option<String>>, OrderedMap<bool>, Vec<StateMachineTraceStep>, Vec<String>)> =
        VecDeque::new();

    let init_sig = snapshot_sig(&init_axes, &init_flags, &axis_order, &flag_order);
    visited.insert(init_sig);
    queue.push_back((init_axes, init_flags, Vec::new(), Vec::new()));

    let mut reachable_states_set: BTreeSet<String> = BTreeSet::new();
    let mut reachable_terminals_set: BTreeSet<String> = BTreeSet::new();
    let mut shortest_trace_to_edge: HashMap<String, Vec<StateMachineTraceStep>> = HashMap::new();
    let mut sod_pair_witness: Option<(String, String, Vec<StateMachineTraceStep>)> = None;
    let mut truncated = false;

    while let Some((cur_axes, cur_flags, trace, fired_keys)) = queue.pop_front() {
        let label = format_axes_label(&cur_axes, single_mode);
        reachable_states_set.insert(label.clone());
        if is_all_terminal(&cur_axes, &model) {
            reachable_terminals_set.insert(label);
        }

        // Collect all enabled single-axis (unsynced) moves allowed for this role.
        let mut next_moves: Vec<(OrderedMap<Option<String>>, OrderedMap<bool>, StateMachineTraceStep, String)> =
            Vec::new();

        for ax in &model.axes {
            let cur_state = cur_axes.get(&ax.id).cloned().flatten();
            if cur_state.is_none() {
                for ct in &ax.creations {
                    if ct.sync.is_some() {
                        continue;
                    }
                    let ct_key = format_state_transition_key(&ax.id, None, &ct.to, &ct.event);
                    if !allowed_keys.contains(&ct_key) {
                        continue;
                    }
                    if !requires_satisfied(ct.requires.as_ref(), &cur_axes, &cur_flags) {
                        continue;
                    }
                    let mut na = cur_axes.clone();
                    na.insert(ax.id.clone(), Some(ct.to.clone()));
                    let mut nf = cur_flags.clone();
                    if let Some(sf) = &ct.set_flags {
                        for (fid, val) in sf.iter() {
                            nf.insert(fid.clone(), *val);
                        }
                    }
                    let step = StateMachineTraceStep {
                        axis_id: ax.id.clone(),
                        kind: "create".to_owned(),
                        from: None,
                        to: ct.to.clone(),
                        event: ct.event.clone(),
                        sync: ct.sync.clone(),
                    };
                    next_moves.push((na, nf, step, ct_key));
                }
            } else if let Some(ref st_name) = cur_state {
                for tr in &ax.transitions {
                    if tr.sync.is_some() {
                        continue;
                    }
                    if tr.from.as_deref() != Some(st_name.as_str()) {
                        continue;
                    }
                    let tr_key =
                        format_state_transition_key(&ax.id, tr.from.as_deref(), &tr.to, &tr.event);
                    if !allowed_keys.contains(&tr_key) {
                        continue;
                    }
                    if !requires_satisfied(tr.requires.as_ref(), &cur_axes, &cur_flags) {
                        continue;
                    }
                    let mut na = cur_axes.clone();
                    na.insert(ax.id.clone(), Some(tr.to.clone()));
                    let mut nf = cur_flags.clone();
                    if let Some(sf) = &tr.set_flags {
                        for (fid, val) in sf.iter() {
                            nf.insert(fid.clone(), *val);
                        }
                    }
                    let step = StateMachineTraceStep {
                        axis_id: ax.id.clone(),
                        kind: "transition".to_owned(),
                        from: Some(st_name.clone()),
                        to: tr.to.clone(),
                        event: tr.event.clone(),
                        sync: tr.sync.clone(),
                    };
                    next_moves.push((na, nf, step, tr_key));
                }
            }
        }

        // Synced transition groups (all participating transitions must be enabled and allowed).
        for members in sync_groups.values() {
            let mut distinct_axes = HashSet::new();
            let mut valid = true;
            for (ax, tr) in members {
                if !distinct_axes.insert(ax.id.as_str()) {
                    valid = false;
                    break;
                }
                let cur_state = cur_axes.get(&ax.id).cloned().flatten();
                let is_create = tr.from.is_none();
                let state_ok = if is_create {
                    cur_state.is_none()
                } else {
                    cur_state.as_deref() == tr.from.as_deref()
                };
                let tr_key =
                    format_state_transition_key(&ax.id, tr.from.as_deref(), &tr.to, &tr.event);
                if !state_ok
                    || !allowed_keys.contains(&tr_key)
                    || !requires_satisfied(tr.requires.as_ref(), &cur_axes, &cur_flags)
                {
                    valid = false;
                    break;
                }
            }
            if !valid || members.is_empty() {
                continue;
            }
            let mut na = cur_axes.clone();
            let mut nf = cur_flags.clone();
            let mut first_step = None;
            let mut first_key = String::new();
            for (ax, tr) in members {
                na.insert(ax.id.clone(), Some(tr.to.clone()));
                if let Some(sf) = &tr.set_flags {
                    for (fid, val) in sf.iter() {
                        nf.insert(fid.clone(), *val);
                    }
                }
                if first_step.is_none() {
                    let is_create = tr.from.is_none();
                    first_step = Some(StateMachineTraceStep {
                        axis_id: ax.id.clone(),
                        kind: if is_create { "create" } else { "transition" }.to_owned(),
                        from: tr.from.clone(),
                        to: tr.to.clone(),
                        event: tr.event.clone(),
                        sync: tr.sync.clone(),
                    });
                    first_key =
                        format_state_transition_key(&ax.id, tr.from.as_deref(), &tr.to, &tr.event);
                }
            }
            if let Some(step) = first_step {
                next_moves.push((na, nf, step, first_key));
            }
        }

        for (na, nf, step, edge_key) in next_moves {
            let mut next_trace = trace.clone();
            next_trace.push(step);
            let mut next_fired = fired_keys.clone();
            next_fired.push(edge_key.clone());

            shortest_trace_to_edge
                .entry(edge_key.clone())
                .or_insert_with(|| next_trace.clone());

            if sod_pair_witness.is_none() && !disjoint_pairs.is_empty() {
                for (k1, k2) in disjoint_pairs {
                    if next_fired.iter().any(|k| k == k1) && next_fired.iter().any(|k| k == k2) {
                        sod_pair_witness = Some((k1.clone(), k2.clone(), next_trace.clone()));
                        break;
                    }
                }
            }

            let sig = snapshot_sig(&na, &nf, &axis_order, &flag_order);
            if visited.contains(&sig) {
                continue;
            }
            if visited.len() >= MAX_ROLE_BFS_STATES {
                truncated = true;
                break;
            }
            visited.insert(sig);
            queue.push_back((na, nf, next_trace, next_fired));
        }

        if truncated {
            break;
        }
    }

    RoleBfsResult {
        reachable_state_count: visited.len(),
        reachable_states: reachable_states_set.into_iter().collect(),
        reachable_terminals: reachable_terminals_set.into_iter().collect(),
        truncated,
        shortest_trace_to_edge,
        sod_pair_witness,
    }
}

fn verify_permission_bindings(
    doc_spec_key: &str,
    st: &InputStateTransitionsBlock,
    edges: &[EdgeMeta],
    perm_blocks: &HashMap<(String, String), InputPermissionMatrixBlock>,
    same_page_perms: &[InputPermissionMatrixBlock],
    report: &mut CrossBlockVerificationReport,
) {
    // Collect candidate permission matrices coupled to `st`.
    let mut candidate_keys: BTreeSet<(String, String)> = BTreeSet::new();
    let any_allowed_roles = edges.iter().any(|e| e.allowed_roles.is_some());

    for edge in edges {
        if let Some(ref_uri) = &edge.edge_ref {
            if let Some((page, bid, _)) = parse_spec_ref(ref_uri) {
                if perm_blocks.contains_key(&(page.clone(), bid.clone())) {
                    candidate_keys.insert((page, bid));
                }
            }
        }
    }
    for ((page, pm_id), pm) in perm_blocks {
        let links_to_st = pm.actions.iter().any(|act| {
            act.r#ref
                .as_deref()
                .and_then(parse_spec_ref)
                .is_some_and(|(tp, tb, _)| tp == doc_spec_key && tb == st.id)
        });
        if links_to_st {
            candidate_keys.insert((page.clone(), pm_id.clone()));
        }
    }
    if any_allowed_roles {
        for pm in same_page_perms {
            candidate_keys.insert((doc_spec_key.to_owned(), pm.id.clone()));
        }
    }

    if candidate_keys.is_empty() {
        return;
    }

    // Identify disjoint `allowed_roles` transition pairs declared on `st`.
    let mut disjoint_pairs: Vec<(String, String)> = Vec::new();
    let edges_with_roles: Vec<&EdgeMeta> =
        edges.iter().filter(|e| e.allowed_roles.is_some()).collect();
    for i in 0..edges_with_roles.len() {
        for j in (i + 1)..edges_with_roles.len() {
            let a = edges_with_roles[i];
            let b = edges_with_roles[j];
            let set_a: HashSet<&str> = a
                .allowed_roles
                .as_deref()
                .unwrap_or_default()
                .iter()
                .map(String::as_str)
                .collect();
            let set_b: HashSet<&str> = b
                .allowed_roles
                .as_deref()
                .unwrap_or_default()
                .iter()
                .map(String::as_str)
                .collect();
            if !set_a.is_empty() && !set_b.is_empty() && set_a.is_disjoint(&set_b) {
                disjoint_pairs.push((a.key.clone(), b.key.clone()));
            }
        }
    }

    for (pm_page, pm_id) in candidate_keys {
        let Some(pm) = perm_blocks.get(&(pm_page.clone(), pm_id.clone())) else {
            continue;
        };
        let pm_role_ids: HashSet<&str> = pm.roles.iter().map(|r| r.id.as_str()).collect();

        // Map each edge in `st` to a matching action in `pm` (if explicitly bound).
        let mut edge_to_action: HashMap<&str, &InputPermissionAction> = HashMap::new();
        for edge in edges {
            let edge_refs_this_pm = edge
                .edge_ref
                .as_deref()
                .and_then(parse_spec_ref)
                .is_some_and(|(p, b, _)| p == pm_page && b == pm_id);

            let matched = pm.actions.iter().find(|act| {
                let act_refs_st = act
                    .r#ref
                    .as_deref()
                    .and_then(parse_spec_ref)
                    .is_some_and(|(p, b, _)| p == doc_spec_key && b == st.id);
                act.action.trim() == edge.event.trim()
                    && (act_refs_st || edge_refs_this_pm || edge.allowed_roles.is_some())
            });
            if let Some(act) = matched {
                edge_to_action.insert(edge.key.as_str(), act);
            }
        }

        // Skip matrices that share neither explicit action-event bindings nor `allowed_roles` edges.
        if edge_to_action.is_empty() && !any_allowed_roles {
            continue;
        }

        // Check 2a: Dead transitions (every allowed role is denied / absent in permission_matrix).
        for edge in edges {
            if let Some(act) = edge_to_action.get(edge.key.as_str()) {
                report.checked_permissions += 1;
                let pm_allowed: HashSet<&str> = act
                    .permissions
                    .iter()
                    .filter(|(_, lvl)| matches!(lvl.as_str(), "allow" | "conditional"))
                    .map(|(r, _)| r.as_str())
                    .collect();

                let effective: Vec<&str> = if let Some(ar) = &edge.allowed_roles {
                    ar.iter()
                        .map(String::as_str)
                        .filter(|r| pm_allowed.contains(r))
                        .collect()
                } else {
                    pm_allowed.iter().copied().collect()
                };

                if effective.is_empty() {
                    report.findings.push(CrossBlockFinding {
                        rule: "cross_block_permission_dead_transition".to_owned(),
                        block_id: st.id.clone(),
                        block_type: "state_transitions".to_owned(),
                        target_id: edge.key.clone(),
                        related_block_id: Some(pm.id.clone()),
                        related_spec_key: Some(pm_page.clone()),
                        detail: format!(
                            "Transition '{}' in #{} has no role permitted to execute it in permission matrix #{}.",
                            edge.event, st.id, pm.id
                        ),
                        detail_ja: format!(
                            "状態遷移「{}」(#{}) の遷移「{}」は権限表 #{} 上で実行可能なロールが 0 件のため発火できません。",
                            st.title, st.id, edge.event, pm.id
                        ),
                        role_id: None,
                        trace: Vec::new(),
                        missing_values: Vec::new(),
                    });
                }
            } else if let Some(ar) = &edge.allowed_roles {
                let edge_refs_this_pm = edge
                    .edge_ref
                    .as_deref()
                    .and_then(parse_spec_ref)
                    .is_some_and(|(p, b, _)| p == pm_page && b == pm_id);
                if edge_refs_this_pm || same_page_perms.len() == 1 {
                    report.checked_permissions += 1;
                    let valid_roles = ar.iter().any(|r| pm_role_ids.contains(r.as_str()));
                    if !valid_roles {
                        report.findings.push(CrossBlockFinding {
                            rule: "cross_block_permission_dead_transition".to_owned(),
                            block_id: st.id.clone(),
                            block_type: "state_transitions".to_owned(),
                            target_id: edge.key.clone(),
                            related_block_id: Some(pm.id.clone()),
                            related_spec_key: Some(pm_page.clone()),
                            detail: format!(
                                "Transition '{}' in #{} declares allowed_roles {:?}, none of which exist in permission matrix #{}.",
                                edge.event, st.id, ar, pm.id
                            ),
                            detail_ja: format!(
                                "状態遷移「{}」(#{}) の遷移「{}」に指定された allowed_roles は権限表 #{} に存在しないため実行できません。",
                                st.title, st.id, edge.event, pm.id
                            ),
                            role_id: None,
                            trace: Vec::new(),
                            missing_values: Vec::new(),
                        });
                    }
                }
            }
        }

        // Check 2b: Per-role reachability & Segregation of Duties / role-policy contradiction.
        let mut reported_sod_targets: HashSet<String> = HashSet::new();

        for role in &pm.roles {
            // Compute the set of transition keys executable by `role` under `pm`.
            let mut role_keys: HashSet<String> = HashSet::new();
            let mut unauthorized_by_edge_decl: Vec<&EdgeMeta> = Vec::new();

            for edge in edges {
                if let Some(act) = edge_to_action.get(edge.key.as_str()) {
                    let granted = act
                        .permissions
                        .get(&role.id)
                        .is_some_and(|lvl| matches!(lvl.as_str(), "allow" | "conditional"));
                    if granted {
                        role_keys.insert(edge.key.clone());
                        if let Some(ar) = &edge.allowed_roles {
                            if !ar.iter().any(|r| r == &role.id) {
                                unauthorized_by_edge_decl.push(edge);
                            }
                        }
                    }
                } else if let Some(ar) = &edge.allowed_roles {
                    if ar.iter().any(|r| r == &role.id) {
                        role_keys.insert(edge.key.clone());
                    }
                } else {
                    // Unannotated transition remains unconstrained.
                    role_keys.insert(edge.key.clone());
                }
            }

            let bfs = run_role_restricted_bfs(st, &role_keys, &disjoint_pairs);
            let can_reach_terminal = !bfs.reachable_terminals.is_empty();
            report.role_reachability.push(RoleReachabilitySummary {
                state_block_id: st.id.clone(),
                permission_block_id: pm.id.clone(),
                role_id: role.id.clone(),
                reachable_state_count: bfs.reachable_state_count,
                reachable_states: bfs.reachable_states,
                reachable_terminals: bfs.reachable_terminals,
                can_reach_terminal,
                truncated: bfs.truncated,
            });

            // Violation A: Single role executed both sides of a disjoint `allowed_roles` pair!
            if let Some((k1, k2, trace)) = bfs.sod_pair_witness {
                let target_id = format!("{}:{}", role.id, k2);
                if reported_sod_targets.insert(target_id.clone()) {
                    let events: Vec<&str> = trace.iter().map(|s| s.event.as_str()).collect();
                    report.findings.push(CrossBlockFinding {
                        rule: "cross_block_sod_violation".to_owned(),
                        block_id: st.id.clone(),
                        block_type: "state_transitions".to_owned(),
                        target_id,
                        related_block_id: Some(pm.id.clone()),
                        related_spec_key: Some(pm_page.clone()),
                        detail: format!(
                            "Role '{}' in #{} can single-handedly execute separated transitions '{}' and '{}' in #{} (trace: {}).",
                            role.id,
                            pm.id,
                            k1,
                            k2,
                            st.id,
                            events.join(" -> ")
                        ),
                        detail_ja: format!(
                            "権限表 #{} のロール「{}」は状態遷移 #{} の職務分離された遷移（{} / {}）を単独で連続実行できます（経路: {}）。",
                            pm.id,
                            role.id,
                            st.id,
                            k1,
                            k2,
                            events.join(" → ")
                        ),
                        role_id: Some(role.id.clone()),
                        trace,
                        missing_values: Vec::new(),
                    });
                }
            }

            // Violation B: `permission_matrix` grants role `r` an action whose transition `allowed_roles` excludes `r`, and it is reachable by `r`!
            for edge in unauthorized_by_edge_decl {
                if let Some(trace) = bfs.shortest_trace_to_edge.get(&edge.key) {
                    let target_id = format!("{}:{}", role.id, edge.key);
                    if reported_sod_targets.insert(target_id.clone()) {
                        let events: Vec<&str> = trace.iter().map(|s| s.event.as_str()).collect();
                        report.findings.push(CrossBlockFinding {
                            rule: "cross_block_sod_violation".to_owned(),
                            block_id: st.id.clone(),
                            block_type: "state_transitions".to_owned(),
                            target_id,
                            related_block_id: Some(pm.id.clone()),
                            related_spec_key: Some(pm_page.clone()),
                            detail: format!(
                                "Permission matrix #{} grants role '{}' access to transition '{}' in #{}, contradicting allowed_roles {:?} (trace: {}).",
                                pm.id,
                                role.id,
                                edge.event,
                                st.id,
                                edge.allowed_roles.as_deref().unwrap_or_default(),
                                events.join(" -> ")
                            ),
                            detail_ja: format!(
                                "権限表 #{} はロール「{}」に状態遷移 #{} の遷移「{}」を許可していますが、遷移の allowed_roles に含まれていません（経路: {}）。",
                                pm.id,
                                role.id,
                                st.id,
                                edge.event,
                                events.join(" → ")
                            ),
                            role_id: Some(role.id.clone()),
                            trace: trace.clone(),
                            missing_values: Vec::new(),
                        });
                    }
                }
            }
        }
    }
}

fn collect_reachable_states_for_axis(
    st: &InputStateTransitionsBlock,
    target_axis: Option<&str>,
    table_name: &str,
) -> Option<BTreeSet<String>> {
    let resolved_axis_id: String = if st.mode != "multi" {
        "main".to_owned()
    } else if let Some(ax_id) = target_axis {
        if st
            .axes
            .iter()
            .flatten()
            .any(|a| a.id == ax_id)
        {
            ax_id.to_owned()
        } else {
            return None;
        }
    } else {
        let axes = st.axes.as_deref().unwrap_or_default();
        if axes.len() == 1 {
            axes[0].id.clone()
        } else {
            let singular = table_name.strip_suffix('s').unwrap_or(table_name);
            axes.iter()
                .find(|a| a.id == table_name || a.id == singular)
                .map(|a| a.id.clone())?
        }
    };

    let analysis = analyze_state_machine_full(st, &StateMachineAnalysisOptions::default());
    let mut states: BTreeSet<String> = BTreeSet::new();

    if !analysis.truncated {
        if let Some(axis_states) = analysis.reachable_by_axis.get(&resolved_axis_id) {
            for s in axis_states {
                states.insert(s.clone());
            }
        }
    }

    // Fallback when truncated: compute per-axis reachable states from that axis's own graph.
    if states.is_empty() {
        let model = build_state_machine_model(st);
        if let Some(ax) = model.axes.iter().find(|a| a.id == resolved_axis_id) {
            let mut q: VecDeque<String> = VecDeque::new();
            if let Some(init) = &ax.initial {
                if states.insert(init.clone()) {
                    q.push_back(init.clone());
                }
            }
            for ct in &ax.creations {
                if states.insert(ct.to.clone()) {
                    q.push_back(ct.to.clone());
                }
            }
            while let Some(u) = q.pop_front() {
                for tr in &ax.transitions {
                    if tr.from.as_deref() == Some(u.as_str()) && states.insert(tr.to.clone()) {
                        q.push_back(tr.to.clone());
                    }
                }
            }
        }
    }

    Some(states)
}

fn verify_data_model_enums(
    dm: &InputDataModelBlock,
    state_blocks: &HashMap<(String, String), InputStateTransitionsBlock>,
    report: &mut CrossBlockVerificationReport,
) {
    if dm.mode != "physical" {
        return;
    }
    for tbl in dm.tables.iter().flatten() {
        for col in &tbl.columns {
            let (Some(enum_vals), Some(ref_uri)) = (&col.enum_values, &col.r#ref) else {
                continue;
            };
            if enum_vals.is_empty() {
                continue;
            }
            let Some((page, st_id, sub_axis)) = parse_spec_ref(ref_uri) else {
                continue;
            };
            let Some(st) = state_blocks.get(&(page.clone(), st_id.clone())) else {
                continue;
            };
            let Some(reachable) =
                collect_reachable_states_for_axis(st, sub_axis.as_deref(), &tbl.name)
            else {
                continue;
            };
            report.checked_enums += 1;

            let enum_set: HashSet<&str> = enum_vals.iter().map(String::as_str).collect();
            let missing: Vec<String> = reachable
                .iter()
                .filter(|s| !enum_set.contains(s.as_str()))
                .cloned()
                .collect();

            if !missing.is_empty() {
                let target_id = format!("{}.{}", tbl.name, col.name);
                report.findings.push(CrossBlockFinding {
                    rule: "cross_block_state_enum_mismatch".to_owned(),
                    block_id: dm.id.clone(),
                    block_type: "data_model".to_owned(),
                    target_id: target_id.clone(),
                    related_block_id: Some(st.id.clone()),
                    related_spec_key: Some(page),
                    detail: format!(
                        "Column '{}' in data_model #{} enum is missing reachable state(s) [{}] from state_transitions #{}.",
                        target_id,
                        dm.id,
                        missing.join(", "),
                        st.id
                    ),
                    detail_ja: format!(
                        "データモデル「{}」(#{}) のカラム '{}' の enum 定義に、状態遷移 #{} の到達可能な状態 [{}] が不足しています。",
                        dm.title,
                        dm.id,
                        target_id,
                        st.id,
                        missing.join("・")
                    ),
                    role_id: None,
                    trace: Vec::new(),
                    missing_values: missing,
                });
            }
        }
    }
}

/// Runs all cross-block formal checks for `doc` (resolving cross-page links in `related_docs`).
pub fn verify_cross_block(
    doc: &InputSpecDocLite,
    related_docs: &[InputSpecDocLite],
) -> CrossBlockVerificationReport {
    let mut report = CrossBlockVerificationReport {
        spec_key: doc.spec_key.clone(),
        ..Default::default()
    };

    let mut decision_tables: HashMap<(String, String), InputDecisionTableBlock> = HashMap::new();
    let mut state_blocks: HashMap<(String, String), InputStateTransitionsBlock> = HashMap::new();
    let mut perm_blocks: HashMap<(String, String), InputPermissionMatrixBlock> = HashMap::new();

    let mut same_page_states: Vec<InputStateTransitionsBlock> = Vec::new();
    let mut same_page_perms: Vec<InputPermissionMatrixBlock> = Vec::new();
    let mut same_page_data_models: Vec<InputDataModelBlock> = Vec::new();

    for (is_primary, d) in std::iter::once((true, doc))
        .chain(related_docs.iter().filter(|r| r.spec_key != doc.spec_key).map(|r| (false, r)))
    {
        for raw in &d.blocks {
            let btype = raw.get("type").and_then(JsonValue::as_str).unwrap_or("");
            match btype {
                "decision_table" => {
                    if let Ok(dt) = serde_json::from_value::<InputDecisionTableBlock>(raw.clone()) {
                        decision_tables.insert((d.spec_key.clone(), dt.id.clone()), dt);
                    }
                }
                "state_transitions" => {
                    if let Ok(st) = serde_json::from_value::<InputStateTransitionsBlock>(raw.clone())
                    {
                        if is_primary {
                            same_page_states.push(st.clone());
                        }
                        state_blocks.insert((d.spec_key.clone(), st.id.clone()), st);
                    }
                }
                "permission_matrix" => {
                    if let Ok(pm) =
                        serde_json::from_value::<InputPermissionMatrixBlock>(raw.clone())
                    {
                        if is_primary {
                            same_page_perms.push(pm.clone());
                        }
                        perm_blocks.insert((d.spec_key.clone(), pm.id.clone()), pm);
                    }
                }
                "data_model" => {
                    if is_primary {
                        if let Ok(dm) = serde_json::from_value::<InputDataModelBlock>(raw.clone()) {
                            same_page_data_models.push(dm);
                        }
                    }
                }
                _ => {}
            }
        }
    }

    for st in &same_page_states {
        let edges = collect_edge_metas(st);
        verify_decision_guards(st, &edges, &decision_tables, &mut report);
        verify_permission_bindings(
            &doc.spec_key,
            st,
            &edges,
            &perm_blocks,
            &same_page_perms,
            &mut report,
        );
    }

    for dm in &same_page_data_models {
        verify_data_model_enums(dm, &state_blocks, &mut report);
    }

    report
}

/// Converts a native `crate::model::SpecDocument` into `InputSpecDocLite` for
/// unified cross-block verification (ensuring 100% Native/WASM/TS parity).
pub fn spec_document_to_lite(doc: &crate::model::SpecDocument) -> InputSpecDocLite {
    let mut blocks = Vec::with_capacity(doc.blocks.len());
    for blk in &doc.blocks {
        match blk {
            crate::model::SpecBlock::StateTransitions(st) => {
                let input = crate::state_machine::to_input_state_block(st);
                if let Ok(mut v) = serde_json::to_value(input) {
                    if let Some(obj) = v.as_object_mut() {
                        obj.insert("type".to_owned(), JsonValue::String("state_transitions".to_owned()));
                    }
                    blocks.push(v);
                }
            }
            crate::model::SpecBlock::DecisionTable(dt) => {
                let input = InputDecisionTableBlock {
                    id: dt.id.clone(),
                    title: dt.title.clone(),
                    hit_policy: Some(dt.hit_policy.clone()),
                    conditions: dt.conditions.clone(),
                    condition_domains: if dt.condition_domains.is_empty() {
                        None
                    } else {
                        Some(OrderedMap(
                            dt.condition_domains
                                .iter()
                                .map(|(k, v)| (k.clone(), v.clone()))
                                .collect(),
                        ))
                    },
                    outcome_columns: if dt.outcome_columns.is_empty() {
                        None
                    } else {
                        Some(dt.outcome_columns.clone())
                    },
                    rules: dt
                        .rules
                        .iter()
                        .map(|r| InputDecisionRule {
                            values: r
                                .values
                                .iter()
                                .map(|c| match c {
                                    crate::model::ConditionCell::Single(s) => {
                                        InputConditionCell::Single(s.clone())
                                    }
                                    crate::model::ConditionCell::Multi(v) => {
                                        InputConditionCell::Multi(v.clone())
                                    }
                                })
                                .collect(),
                            outcomes: r.outcomes.clone(),
                            reason: r.reason.clone(),
                        })
                        .collect(),
                };
                if let Ok(mut v) = serde_json::to_value(input) {
                    if let Some(obj) = v.as_object_mut() {
                        obj.insert("type".to_owned(), JsonValue::String("decision_table".to_owned()));
                    }
                    blocks.push(v);
                }
            }
            crate::model::SpecBlock::PermissionMatrix(pm) => {
                let input = InputPermissionMatrixBlock {
                    id: pm.id.clone(),
                    title: pm.title.clone(),
                    roles: pm
                        .roles
                        .iter()
                        .map(|r| InputPermissionRole {
                            id: r.id.clone(),
                            title: r.title.clone(),
                        })
                        .collect(),
                    actions: pm
                        .actions
                        .iter()
                        .map(|a| InputPermissionAction {
                            action: a.action.clone(),
                            resource: a.resource.clone(),
                            permissions: OrderedMap(
                                a.permissions
                                    .iter()
                                    .map(|(k, v)| (k.clone(), v.clone()))
                                    .collect(),
                            ),
                            condition: a.condition.clone(),
                            r#ref: a.r#ref.clone(),
                        })
                        .collect(),
                };
                if let Ok(mut v) = serde_json::to_value(input) {
                    if let Some(obj) = v.as_object_mut() {
                        obj.insert("type".to_owned(), JsonValue::String("permission_matrix".to_owned()));
                    }
                    blocks.push(v);
                }
            }
            crate::model::SpecBlock::DataModel(dm) => {
                let input = InputDataModelBlock {
                    id: dm.id.clone(),
                    title: dm.title.clone(),
                    mode: dm.mode.clone(),
                    tables: if dm.tables.is_empty() {
                        None
                    } else {
                        Some(
                            dm.tables
                                .iter()
                                .map(|t| crate::logic::InputDataModelTable {
                                    name: t.name.clone(),
                                    columns: t
                                        .column_defs
                                        .iter()
                                        .map(|c| crate::logic::InputDataModelColumn {
                                            name: c.name.clone(),
                                            r#type: Some(c.col_type.clone()),
                                            nullable: c.nullable,
                                            enum_values: if c.enum_values.is_empty() {
                                                None
                                            } else {
                                                Some(c.enum_values.clone())
                                            },
                                            r#ref: c.r#ref.clone(),
                                        })
                                        .collect(),
                                })
                                .collect(),
                        )
                    },
                };
                if let Ok(mut v) = serde_json::to_value(input) {
                    if let Some(obj) = v.as_object_mut() {
                        obj.insert("type".to_owned(), JsonValue::String("data_model".to_owned()));
                    }
                    blocks.push(v);
                }
            }
            _ => {}
        }
    }
    InputSpecDocLite {
        spec_key: doc.spec_key.clone(),
        title: doc.title.clone(),
        blocks,
    }
}

pub fn verify_cross_block_native(doc: &crate::model::SpecDocument) -> CrossBlockVerificationReport {
    let lite = spec_document_to_lite(doc);
    verify_cross_block(&lite, &[])
}
