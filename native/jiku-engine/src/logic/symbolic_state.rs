//! Symbolic ROBDD & temporal-property state-machine verifier (Pure Rust, zero deps).
//!
//! Supports all 4 declarative invariant patterns without altering Layer 1 syntax:
//! - `forbid`:       G ¬P                      (Safety)
//! - `precedence`:   ¬target W requires        (Ordered prerequisite)
//! - `eventually`:   AG (from -> EF target)    (Reachability / Liveness)
//! - `irreversible`: G (when -> G ¬forbid_after) (Monotonicity / Absorbing states)
//!
//! Scales seamlessly past the 2,048-state explicit BFS ceiling via Pure Rust
//! ROBDD partitioned-transition fixpoints with onion-ring shortest counterexample
//! trace reconstruction.

use crate::logic::bdd::{BDD_FALSE, BDD_TRUE, BddBudgetExceeded, BddId, BddManager, DEFAULT_BDD_MAX_NODES};
use crate::logic::state_machine::{
    StateMachineAnalysis, StateMachineAnalysisOptions, StateMachineAxisModel, StateMachineInvariant,
    StateMachineInvariantForbid, StateMachineInvariantViolation, StateMachineDeadlockWitness,
    StateMachineModel, StateMachineTraceStep, StateMachineTransitionEdge,
    StateMachineTransitionKey, build_state_machine_model, declared_state_machine_invariants,
    format_state_transition_key,
};
use crate::logic::{InputStateTransitionsBlock, InputTransitionRequires, OrderedMap};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet, VecDeque};

pub const DEFAULT_MAX_SYMBOLIC_STEPS: usize = 256;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SymbolicStateOptions {
    #[serde(rename = "maxNodes", default)]
    pub max_nodes: Option<usize>,
    #[serde(rename = "maxSteps", default)]
    pub max_steps: Option<usize>,
    #[serde(rename = "fixedFlags", default)]
    pub fixed_flags: Option<OrderedMap<bool>>,
    #[serde(default)]
    pub invariants: Option<Vec<StateMachineInvariant>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateMachineSymbolicAnalysis {
    #[serde(rename = "blockId")]
    pub block_id: String,
    pub method: String, // "symbolic_bdd"
    pub complete: bool,
    pub truncated: bool,
    #[serde(rename = "reachableStateCount")]
    pub reachable_state_count: u64,
    #[serde(rename = "bddNodes")]
    pub bdd_nodes: usize,
    #[serde(rename = "diameterSteps")]
    pub diameter_steps: usize,
    #[serde(rename = "invariantsProved")]
    pub invariants_proved: Vec<String>,
    pub analysis: StateMachineAnalysis,
}

// ============================================================================
// Shared Predicate Evaluation (Explicit)
// ============================================================================

pub(crate) fn matches_condition_explicit(
    cond: &StateMachineInvariantForbid,
    current_by_axis: &OrderedMap<Option<String>>,
    fixed_flags: Option<&OrderedMap<bool>>,
    dynamic_flags: Option<&OrderedMap<bool>>,
) -> bool {
    let axis_entries = cond.axes.as_ref().map(|m| m.0.as_slice()).unwrap_or(&[]);
    let flag_entries = cond.flags.as_ref().map(|m| m.0.as_slice()).unwrap_or(&[]);
    if axis_entries.is_empty() && flag_entries.is_empty() {
        return false;
    }
    for (axis_id, allowed_vals) in axis_entries {
        let actual = current_by_axis.get(axis_id).cloned().flatten();
        if !allowed_vals.iter().any(|v| v == &actual) {
            return false;
        }
    }
    if !flag_entries.is_empty() {
        for &(ref flag_id, expected) in flag_entries {
            if let Some(actual) = dynamic_flags.and_then(|d| d.get(flag_id).copied()) {
                if actual != expected {
                    return false;
                }
            } else if let Some(fixed) = fixed_flags {
                let actual = fixed.get(flag_id).copied().unwrap_or(false);
                if actual != expected {
                    return false;
                }
            } else {
                return false;
            }
        }
    }
    true
}

fn requires_satisfied_explicit(
    requires: Option<&InputTransitionRequires>,
    current_by_axis: &OrderedMap<Option<String>>,
    fixed_flags: Option<&OrderedMap<bool>>,
    dynamic_flags: Option<&OrderedMap<bool>>,
) -> bool {
    let Some(req) = requires else {
        return true;
    };
    if let Some(axes) = &req.axes {
        for (axis_id, expected_states) in axes.iter() {
            let actual = current_by_axis.get(axis_id).and_then(|o| o.as_deref());
            if actual.is_none() || !expected_states.iter().any(|s| Some(s.as_str()) == actual) {
                return false;
            }
        }
    }
    if let Some(flags) = &req.flags {
        for &(ref flag_id, expected) in flags.iter() {
            if let Some(fixed) = fixed_flags {
                let actual = dynamic_flags
                    .and_then(|d| d.get(flag_id).copied())
                    .unwrap_or_else(|| fixed.get(flag_id).copied().unwrap_or(false));
                if actual != expected {
                    return false;
                }
            } else if let Some(actual) = dynamic_flags.and_then(|d| d.get(flag_id).copied()) {
                if actual != expected {
                    return false;
                }
            }
        }
    }
    true
}

fn encode_explicit_state(
    axes: &[StateMachineAxisModel],
    cur_axes: &OrderedMap<Option<String>>,
    dynamic_flag_ids: &[String],
    flags: &OrderedMap<bool>,
) -> String {
    let mut out = String::new();
    for (i, ax) in axes.iter().enumerate() {
        if i > 0 {
            out.push('\0');
        }
        match cur_axes.get(&ax.id).and_then(|o| o.as_deref()) {
            Some(v) => out.push_str(v),
            None => out.push_str("\x01NULL"),
        }
    }
    if !dynamic_flag_ids.is_empty() {
        out.push('\x02');
        for f in dynamic_flag_ids {
            out.push(if flags.get(f).copied().unwrap_or(false) {
                '1'
            } else {
                '0'
            });
        }
    }
    out
}

fn extract_dynamic_flags(
    dynamic_flag_ids: &[String],
    flags: &OrderedMap<bool>,
) -> Option<OrderedMap<bool>> {
    if dynamic_flag_ids.is_empty() {
        return None;
    }
    let mut out = OrderedMap::new();
    for f in dynamic_flag_ids {
        out.insert(f.clone(), flags.get(f).copied().unwrap_or(false));
    }
    Some(out)
}

fn apply_flags(
    flags: &OrderedMap<bool>,
    set_flags: Option<&OrderedMap<bool>>,
    dynamic_flag_set: &HashSet<&str>,
) -> OrderedMap<bool> {
    let mut next = flags.clone();
    if let Some(sf) = set_flags {
        for &(ref f, val) in sf.iter() {
            if dynamic_flag_set.contains(f.as_str()) {
                next.insert(f.clone(), val);
            }
        }
    }
    next
}

#[derive(Clone)]
struct SyncEdge<'a> {
    axis_id: &'a str,
    kind: &'a str,
    edge: &'a StateMachineTransitionEdge,
}

fn expand_sync<'a>(per_axis: &[Vec<SyncEdge<'a>>], max_combos: usize) -> Vec<Vec<SyncEdge<'a>>> {
    fn walk<'a>(
        per_axis: &[Vec<SyncEdge<'a>>],
        idx: usize,
        max_combos: usize,
        acc: &mut Vec<SyncEdge<'a>>,
        out: &mut Vec<Vec<SyncEdge<'a>>>,
    ) {
        if out.len() >= max_combos {
            return;
        }
        if idx == per_axis.len() {
            out.push(acc.clone());
            return;
        }
        for c in &per_axis[idx] {
            acc.push(c.clone());
            walk(per_axis, idx + 1, max_combos, acc, out);
            acc.pop();
        }
    }
    let mut out = Vec::new();
    let mut acc = Vec::new();
    walk(per_axis, 0, max_combos, &mut acc, &mut out);
    out
}

fn collect_next_steps(
    model: &StateMachineModel,
    cur_axes: &OrderedMap<Option<String>>,
    cur_flags: &OrderedMap<bool>,
    fixed_flags: Option<&OrderedMap<bool>>,
    dynamic_flag_ids: &[String],
    dynamic_flag_set: &HashSet<&str>,
    sync_axes_by_tag: &OrderedMap<Vec<String>>,
) -> Vec<(OrderedMap<Option<String>>, OrderedMap<bool>, Vec<StateMachineTraceStep>)> {
    let cur_dyn = extract_dynamic_flags(dynamic_flag_ids, cur_flags);
    let mut out = Vec::new();
    let mut sync_buckets: HashMap<&str, HashMap<&str, Vec<SyncEdge<'_>>>> = HashMap::new();

    for axis in &model.axes {
        let cur_st = cur_axes.get(&axis.id).and_then(|o| o.as_deref());
        let candidates: Vec<(&str, &StateMachineTransitionEdge)> = match cur_st {
            None => axis.creations.iter().map(|e| ("create", e)).collect(),
            Some(c) => axis
                .transitions
                .iter()
                .filter(|e| e.from.as_deref() == Some(c))
                .map(|e| ("transition", e))
                .collect(),
        };
        for (kind, edge) in candidates {
            if !requires_satisfied_explicit(
                edge.requires.as_ref(),
                cur_axes,
                fixed_flags,
                cur_dyn.as_ref(),
            ) {
                continue;
            }
            if let Some(tag) = &edge.sync {
                if sync_axes_by_tag.get(tag).is_some_and(|l| l.len() > 1) {
                    sync_buckets
                        .entry(tag.as_str())
                        .or_default()
                        .entry(axis.id.as_str())
                        .or_default()
                        .push(SyncEdge {
                            axis_id: axis.id.as_str(),
                            kind,
                            edge,
                        });
                    continue;
                }
            }
            let mut next_axes = cur_axes.clone();
            next_axes.insert(axis.id.clone(), Some(edge.to.clone()));
            let next_flags = apply_flags(cur_flags, edge.set_flags.as_ref(), dynamic_flag_set);
            out.push((
                next_axes,
                next_flags,
                vec![StateMachineTraceStep {
                    axis_id: axis.id.clone(),
                    kind: kind.to_owned(),
                    from: edge.from.clone(),
                    to: edge.to.clone(),
                    event: edge.event.clone(),
                    sync: None,
                }],
            ));
        }
    }

    for (tag, required_axes) in sync_axes_by_tag.iter() {
        if required_axes.len() <= 1 {
            continue;
        }
        let Some(by_axis) = sync_buckets.get(tag.as_str()) else {
            continue;
        };
        if !required_axes
            .iter()
            .all(|a| by_axis.get(a.as_str()).is_some_and(|v| !v.is_empty()))
        {
            continue;
        }
        let per_axis: Vec<Vec<SyncEdge<'_>>> = required_axes
            .iter()
            .map(|a| by_axis.get(a.as_str()).unwrap().clone())
            .collect();
        for combo in expand_sync(&per_axis, 32) {
            let mut next_axes = cur_axes.clone();
            let mut next_flags = cur_flags.clone();
            let mut steps = Vec::with_capacity(combo.len());
            for item in combo {
                next_axes.insert(item.axis_id.to_owned(), Some(item.edge.to.clone()));
                next_flags = apply_flags(&next_flags, item.edge.set_flags.as_ref(), dynamic_flag_set);
                steps.push(StateMachineTraceStep {
                    axis_id: item.axis_id.to_owned(),
                    kind: item.kind.to_owned(),
                    from: item.edge.from.clone(),
                    to: item.edge.to.clone(),
                    event: item.edge.event.clone(),
                    sync: Some(tag.clone()),
                });
            }
            out.push((next_axes, next_flags, steps));
        }
    }
    out
}

/// Checks `precedence`, `eventually`, and `irreversible` invariants on explicit
/// reachable graphs (within `max_states` budget).
#[allow(clippy::too_many_arguments)]
pub(crate) fn verify_temporal_invariants_explicit(
    model: &StateMachineModel,
    initial_axes: &OrderedMap<Option<String>>,
    base_flags: &OrderedMap<bool>,
    fixed_flags: Option<&OrderedMap<bool>>,
    dynamic_flag_ids: &[String],
    sync_axes_by_tag: &OrderedMap<Vec<String>>,
    invariants: &[StateMachineInvariant],
    max_states: usize,
    truncated_base: bool,
) -> Vec<StateMachineInvariantViolation> {
    let has_temporal = invariants
        .iter()
        .any(|inv| inv.precedence.is_some() || inv.eventually.is_some() || inv.irreversible.is_some());
    if !has_temporal {
        return Vec::new();
    }
    let dynamic_flag_set: HashSet<&str> = dynamic_flag_ids.iter().map(String::as_str).collect();
    let mut violations = Vec::new();

    // 1. Precedence & Irreversibility (1-bit observer product BFS)
    for inv in invariants {
        if let Some(prec) = &inv.precedence {
            let init_dyn = extract_dynamic_flags(dynamic_flag_ids, base_flags);
            let init_seen = matches_condition_explicit(&prec.requires, initial_axes, fixed_flags, init_dyn.as_ref());
            if matches_condition_explicit(&prec.target, initial_axes, fixed_flags, init_dyn.as_ref()) && !init_seen {
                violations.push(StateMachineInvariantViolation {
                    invariant_id: inv.id.clone(),
                    description: inv.description.clone(),
                    kind: Some("precedence".to_owned()),
                    snapshot: initial_axes.clone(),
                    trace: Vec::new(),
                });
                continue;
            }
            let mut visited: HashSet<(String, bool)> = HashSet::new();
            let init_key = (
                encode_explicit_state(&model.axes, initial_axes, dynamic_flag_ids, base_flags),
                init_seen,
            );
            visited.insert(init_key);
            let mut queue: VecDeque<(OrderedMap<Option<String>>, OrderedMap<bool>, bool, Vec<StateMachineTraceStep>)> =
                VecDeque::new();
            queue.push_back((initial_axes.clone(), base_flags.clone(), init_seen, Vec::new()));

            let obs_limit = max_states.saturating_mul(2).max(2);
            let mut found = None;
            while let Some((axes, flags, seen, trace)) = queue.pop_front() {
                for (next_axes, next_flags, steps) in collect_next_steps(
                    model,
                    &axes,
                    &flags,
                    fixed_flags,
                    dynamic_flag_ids,
                    &dynamic_flag_set,
                    sync_axes_by_tag,
                ) {
                    let next_dyn = extract_dynamic_flags(dynamic_flag_ids, &next_flags);
                    let next_seen = seen
                        || matches_condition_explicit(
                            &prec.requires,
                            &next_axes,
                            fixed_flags,
                            next_dyn.as_ref(),
                        );
                    let mut next_trace = trace.clone();
                    next_trace.extend(steps);
                    if !next_seen
                        && matches_condition_explicit(
                            &prec.target,
                            &next_axes,
                            fixed_flags,
                            next_dyn.as_ref(),
                        )
                    {
                        found = Some((next_axes, next_trace));
                        break;
                    }
                    let key = (
                        encode_explicit_state(&model.axes, &next_axes, dynamic_flag_ids, &next_flags),
                        next_seen,
                    );
                    if !visited.contains(&key) && visited.len() < obs_limit {
                        visited.insert(key);
                        queue.push_back((next_axes, next_flags, next_seen, next_trace));
                    }
                }
                if found.is_some() {
                    break;
                }
            }
            if let Some((snap, trace)) = found {
                violations.push(StateMachineInvariantViolation {
                    invariant_id: inv.id.clone(),
                    description: inv.description.clone(),
                    kind: Some("precedence".to_owned()),
                    snapshot: snap,
                    trace,
                });
            }
        }

        if let Some(irrev) = &inv.irreversible {
            let init_dyn = extract_dynamic_flags(dynamic_flag_ids, base_flags);
            let init_latched =
                matches_condition_explicit(&irrev.when, initial_axes, fixed_flags, init_dyn.as_ref());
            let mut visited: HashSet<(String, bool)> = HashSet::new();
            visited.insert((
                encode_explicit_state(&model.axes, initial_axes, dynamic_flag_ids, base_flags),
                init_latched,
            ));
            let mut queue: VecDeque<(OrderedMap<Option<String>>, OrderedMap<bool>, bool, Vec<StateMachineTraceStep>)> =
                VecDeque::new();
            queue.push_back((initial_axes.clone(), base_flags.clone(), init_latched, Vec::new()));
            let obs_limit = max_states.saturating_mul(2).max(2);
            let mut found = None;

            while let Some((axes, flags, latched, trace)) = queue.pop_front() {
                for (next_axes, next_flags, steps) in collect_next_steps(
                    model,
                    &axes,
                    &flags,
                    fixed_flags,
                    dynamic_flag_ids,
                    &dynamic_flag_set,
                    sync_axes_by_tag,
                ) {
                    let next_dyn = extract_dynamic_flags(dynamic_flag_ids, &next_flags);
                    let mut next_trace = trace.clone();
                    next_trace.extend(steps);
                    if latched {
                        let violated = if let Some(fa) = &irrev.forbid_after {
                            matches_condition_explicit(fa, &next_axes, fixed_flags, next_dyn.as_ref())
                        } else {
                            !matches_condition_explicit(
                                &irrev.when,
                                &next_axes,
                                fixed_flags,
                                next_dyn.as_ref(),
                            )
                        };
                        if violated {
                            found = Some((next_axes, next_trace));
                            break;
                        }
                    }
                    let next_latched = latched
                        || matches_condition_explicit(
                            &irrev.when,
                            &next_axes,
                            fixed_flags,
                            next_dyn.as_ref(),
                        );
                    let key = (
                        encode_explicit_state(&model.axes, &next_axes, dynamic_flag_ids, &next_flags),
                        next_latched,
                    );
                    if !visited.contains(&key) && visited.len() < obs_limit {
                        visited.insert(key);
                        queue.push_back((next_axes, next_flags, next_latched, next_trace));
                    }
                }
                if found.is_some() {
                    break;
                }
            }
            if let Some((snap, trace)) = found {
                violations.push(StateMachineInvariantViolation {
                    invariant_id: inv.id.clone(),
                    description: inv.description.clone(),
                    kind: Some("irreversible".to_owned()),
                    snapshot: snap,
                    trace,
                });
            }
        }
    }

    // 2. Liveness / Eventually: AG (from -> EF target).
    // Only sound when the explicit reachable graph was NOT truncated.
    let eventually_invs: Vec<&StateMachineInvariant> = invariants
        .iter()
        .filter(|inv| inv.eventually.is_some())
        .collect();
    if !eventually_invs.is_empty() && !truncated_base {
        let mut idx_by_key: HashMap<String, usize> = HashMap::new();
        let mut nodes: Vec<(OrderedMap<Option<String>>, OrderedMap<bool>, Vec<StateMachineTraceStep>)> =
            Vec::new();
        let mut rev_adj: Vec<Vec<usize>> = Vec::new();
        let init_key = encode_explicit_state(&model.axes, initial_axes, dynamic_flag_ids, base_flags);
        idx_by_key.insert(init_key, 0);
        nodes.push((initial_axes.clone(), base_flags.clone(), Vec::new()));
        rev_adj.push(Vec::new());

        let mut head = 0usize;
        let mut graph_truncated = false;
        while head < nodes.len() {
            let (axes, flags, trace) = (
                nodes[head].0.clone(),
                nodes[head].1.clone(),
                nodes[head].2.clone(),
            );
            for (next_axes, next_flags, steps) in collect_next_steps(
                model,
                &axes,
                &flags,
                fixed_flags,
                dynamic_flag_ids,
                &dynamic_flag_set,
                sync_axes_by_tag,
            ) {
                let key = encode_explicit_state(&model.axes, &next_axes, dynamic_flag_ids, &next_flags);
                let next_idx = if let Some(&existing) = idx_by_key.get(&key) {
                    existing
                } else {
                    if nodes.len() >= max_states {
                        graph_truncated = true;
                        break;
                    }
                    let id = nodes.len();
                    let mut next_trace = trace.clone();
                    next_trace.extend(steps);
                    idx_by_key.insert(key, id);
                    nodes.push((next_axes, next_flags, next_trace));
                    rev_adj.push(Vec::new());
                    id
                };
                rev_adj[next_idx].push(head);
            }
            if graph_truncated {
                break;
            }
            head += 1;
        }

        if !graph_truncated {
            for inv in eventually_invs {
                let ev = inv.eventually.as_ref().unwrap();
                let mut can_reach = vec![false; nodes.len()];
                let mut bq = VecDeque::new();
                for (u, (axes, flags, _)) in nodes.iter().enumerate() {
                    let dyn_f = extract_dynamic_flags(dynamic_flag_ids, flags);
                    if matches_condition_explicit(&ev.target, axes, fixed_flags, dyn_f.as_ref()) {
                        can_reach[u] = true;
                        bq.push_back(u);
                    }
                }
                while let Some(v) = bq.pop_front() {
                    for &prev in &rev_adj[v] {
                        if !can_reach[prev] {
                            can_reach[prev] = true;
                            bq.push_back(prev);
                        }
                    }
                }
                for (u, (axes, flags, trace)) in nodes.iter().enumerate() {
                    let dyn_f = extract_dynamic_flags(dynamic_flag_ids, flags);
                    if !can_reach[u]
                        && matches_condition_explicit(&ev.from, axes, fixed_flags, dyn_f.as_ref())
                    {
                        violations.push(StateMachineInvariantViolation {
                            invariant_id: inv.id.clone(),
                            description: inv.description.clone(),
                            kind: Some("eventually".to_owned()),
                            snapshot: axes.clone(),
                            trace: trace.clone(),
                        });
                        break;
                    }
                }
            }
        }
    }

    violations
}

// ============================================================================
// Pure Rust ROBDD Symbolic State-Machine Verifier
// ============================================================================

struct AxisEncoding {
    id: String,
    domain: Vec<Option<String>>,
    index_by_val: HashMap<Option<String>, usize>,
    cur_vars: Vec<u16>,
    nxt_vars: Vec<u16>,
}

struct FlagEncoding {
    id: String,
    cur_var: u16,
    nxt_var: u16,
}

struct BddTrans {
    keys: Vec<String>,
    guard: BddId,
    relation: BddId,
    steps: Vec<StateMachineTraceStep>,
}

struct BddLayout {
    axes: Vec<AxisEncoding>,
    flags: Vec<FlagEncoding>,
    all_cur_vars: Vec<u16>,
    quant_cur: Vec<bool>,
    quant_nxt: Vec<bool>,
    nxt_to_cur: Vec<u16>,
    cur_to_nxt: Vec<u16>,
    total_vars: usize,
}

impl BddLayout {
    fn new(model: &StateMachineModel, dynamic_flag_ids: &[String], extra_observer_bit: bool) -> Self {
        let mut next_bit = 0u16;
        let mut axes = Vec::with_capacity(model.axes.len());
        let mut all_cur_vars = Vec::new();

        for axis in &model.axes {
            let mut domain: Vec<Option<String>> = Vec::new();
            let mut index_by_val = HashMap::new();
            if !axis.creations.is_empty() {
                index_by_val.insert(None, 0);
                domain.push(None);
            }
            for st in &axis.states {
                let key = Some(st.name.clone());
                if !index_by_val.contains_key(&key) {
                    let idx = domain.len();
                    index_by_val.insert(key.clone(), idx);
                    domain.push(key);
                }
            }
            if domain.is_empty() {
                index_by_val.insert(None, 0);
                domain.push(None);
            }
            let bits = (domain.len().next_power_of_two().trailing_zeros() as usize).max(1);
            let mut cur_vars = Vec::with_capacity(bits);
            let mut nxt_vars = Vec::with_capacity(bits);
            for _ in 0..bits {
                let cv = next_bit * 2;
                let nv = next_bit * 2 + 1;
                cur_vars.push(cv);
                nxt_vars.push(nv);
                all_cur_vars.push(cv);
                next_bit += 1;
            }
            axes.push(AxisEncoding {
                id: axis.id.clone(),
                domain,
                index_by_val,
                cur_vars,
                nxt_vars,
            });
        }

        let mut flags = Vec::with_capacity(dynamic_flag_ids.len());
        for fid in dynamic_flag_ids {
            let cv = next_bit * 2;
            let nv = next_bit * 2 + 1;
            all_cur_vars.push(cv);
            flags.push(FlagEncoding {
                id: fid.clone(),
                cur_var: cv,
                nxt_var: nv,
            });
            next_bit += 1;
        }

        if extra_observer_bit {
            all_cur_vars.push(next_bit * 2);
            next_bit += 1;
        }

        let total_vars = (next_bit as usize) * 2;
        let mut quant_cur = vec![false; total_vars];
        let mut quant_nxt = vec![false; total_vars];
        let mut nxt_to_cur = vec![0u16; total_vars];
        let mut cur_to_nxt = vec![0u16; total_vars];
        for b in 0..(next_bit as usize) {
            let cv = (b * 2) as u16;
            let nv = (b * 2 + 1) as u16;
            quant_cur[cv as usize] = true;
            quant_nxt[nv as usize] = true;
            nxt_to_cur[cv as usize] = cv;
            nxt_to_cur[nv as usize] = cv;
            cur_to_nxt[cv as usize] = nv;
            cur_to_nxt[nv as usize] = nv;
        }

        Self {
            axes,
            flags,
            all_cur_vars,
            quant_cur,
            quant_nxt,
            nxt_to_cur,
            cur_to_nxt,
            total_vars,
        }
    }

    fn observer_vars(&self) -> (u16, u16) {
        let nv = (self.total_vars - 1) as u16;
        let cv = nv - 1;
        (cv, nv)
    }

    fn axis_index(&self, id: &str) -> Option<usize> {
        self.axes.iter().position(|a| a.id == id)
    }

    fn flag_index(&self, id: &str) -> Option<usize> {
        self.flags.iter().position(|f| f.id == id)
    }

    fn encode_axis_cur(
        &self,
        bdd: &mut BddManager,
        axis_idx: usize,
        val: &Option<String>,
    ) -> Result<BddId, BddBudgetExceeded> {
        let ax = &self.axes[axis_idx];
        let Some(&code) = ax.index_by_val.get(val) else {
            return Ok(BDD_FALSE);
        };
        bdd.encode_uint(&ax.cur_vars, code)
    }

    fn encode_axis_nxt(
        &self,
        bdd: &mut BddManager,
        axis_idx: usize,
        val: &Option<String>,
    ) -> Result<BddId, BddBudgetExceeded> {
        let ax = &self.axes[axis_idx];
        let Some(&code) = ax.index_by_val.get(val) else {
            return Ok(BDD_FALSE);
        };
        bdd.encode_uint(&ax.nxt_vars, code)
    }

    fn encode_requires(
        &self,
        bdd: &mut BddManager,
        req: Option<&InputTransitionRequires>,
        fixed_flags: Option<&OrderedMap<bool>>,
    ) -> Result<BddId, BddBudgetExceeded> {
        let Some(r) = req else {
            return Ok(BDD_TRUE);
        };
        let mut acc = BDD_TRUE;
        if let Some(axes) = &r.axes {
            for (ax_id, allowed) in axes.iter() {
                let Some(ai) = self.axis_index(ax_id) else {
                    return Ok(BDD_FALSE);
                };
                let mut disj = BDD_FALSE;
                for st in allowed {
                    let lit = self.encode_axis_cur(bdd, ai, &Some(st.clone()))?;
                    disj = bdd.or(disj, lit)?;
                }
                acc = bdd.and(acc, disj)?;
            }
        }
        if let Some(flags) = &r.flags {
            for &(ref fid, expected) in flags.iter() {
                if let Some(fi) = self.flag_index(fid) {
                    let v = bdd.var(self.flags[fi].cur_var)?;
                    let lit = if expected { v } else { bdd.not(v)? };
                    acc = bdd.and(acc, lit)?;
                } else if let Some(ff) = fixed_flags {
                    let actual = ff.get(fid).copied().unwrap_or(false);
                    if actual != expected {
                        return Ok(BDD_FALSE);
                    }
                }
            }
        }
        Ok(acc)
    }

    fn encode_condition(
        &self,
        bdd: &mut BddManager,
        cond: &StateMachineInvariantForbid,
        fixed_flags: Option<&OrderedMap<bool>>,
        use_next: bool,
    ) -> Result<BddId, BddBudgetExceeded> {
        let axis_entries = cond.axes.as_ref().map(|m| m.0.as_slice()).unwrap_or(&[]);
        let flag_entries = cond.flags.as_ref().map(|m| m.0.as_slice()).unwrap_or(&[]);
        if axis_entries.is_empty() && flag_entries.is_empty() {
            return Ok(BDD_FALSE);
        }
        let mut acc = BDD_TRUE;
        for (ax_id, vals) in axis_entries {
            let Some(ai) = self.axis_index(ax_id) else {
                return Ok(BDD_FALSE);
            };
            let mut disj = BDD_FALSE;
            for v in vals {
                let lit = if use_next {
                    self.encode_axis_nxt(bdd, ai, v)?
                } else {
                    self.encode_axis_cur(bdd, ai, v)?
                };
                disj = bdd.or(disj, lit)?;
            }
            acc = bdd.and(acc, disj)?;
        }
        for &(ref fid, expected) in flag_entries {
            if let Some(fi) = self.flag_index(fid) {
                let var = if use_next {
                    self.flags[fi].nxt_var
                } else {
                    self.flags[fi].cur_var
                };
                let v = bdd.var(var)?;
                let lit = if expected { v } else { bdd.not(v)? };
                acc = bdd.and(acc, lit)?;
            } else if let Some(ff) = fixed_flags {
                let actual = ff.get(fid).copied().unwrap_or(false);
                if actual != expected {
                    return Ok(BDD_FALSE);
                }
            } else {
                return Ok(BDD_FALSE);
            }
        }
        Ok(acc)
    }

    fn decode_snapshot(
        &self,
        bits: &[bool],
    ) -> (OrderedMap<Option<String>>, Vec<usize>, Vec<bool>) {
        let mut pos = 0usize;
        let mut snap = OrderedMap::new();
        let mut axis_codes = Vec::with_capacity(self.axes.len());
        for ax in &self.axes {
            let mut code = 0usize;
            for bit in 0..ax.cur_vars.len() {
                if bits.get(pos).copied().unwrap_or(false) {
                    code |= 1 << bit;
                }
                pos += 1;
            }
            axis_codes.push(code);
            let val = ax.domain.get(code).cloned().flatten();
            snap.insert(ax.id.clone(), val);
        }
        let mut flag_vals = Vec::with_capacity(self.flags.len());
        for _ in &self.flags {
            flag_vals.push(bits.get(pos).copied().unwrap_or(false));
            pos += 1;
        }
        (snap, axis_codes, flag_vals)
    }

    fn encode_concrete_state(
        &self,
        bdd: &mut BddManager,
        axis_codes: &[usize],
        flag_vals: &[bool],
        obs_val: Option<bool>,
        use_next: bool,
    ) -> Result<BddId, BddBudgetExceeded> {
        let mut acc = BDD_TRUE;
        for (ai, &code) in axis_codes.iter().enumerate() {
            let vars = if use_next {
                &self.axes[ai].nxt_vars
            } else {
                &self.axes[ai].cur_vars
            };
            let part = bdd.encode_uint(vars, code)?;
            acc = bdd.and(acc, part)?;
        }
        for (fi, &val) in flag_vals.iter().enumerate() {
            let var = if use_next {
                self.flags[fi].nxt_var
            } else {
                self.flags[fi].cur_var
            };
            let v = bdd.var(var)?;
            let lit = if val { v } else { bdd.not(v)? };
            acc = bdd.and(acc, lit)?;
        }
        if let Some(ov) = obs_val {
            let (oc, on) = self.observer_vars();
            let v = bdd.var(if use_next { on } else { oc })?;
            let lit = if ov { v } else { bdd.not(v)? };
            acc = bdd.and(acc, lit)?;
        }
        Ok(acc)
    }
}

fn build_bdd_transitions(
    bdd: &mut BddManager,
    layout: &BddLayout,
    model: &StateMachineModel,
    fixed_flags: Option<&OrderedMap<bool>>,
    sync_axes_by_tag: &OrderedMap<Vec<String>>,
) -> Result<Vec<BddTrans>, BddBudgetExceeded> {
    let mut transitions = Vec::new();
    let mut sync_buckets: HashMap<&str, HashMap<&str, Vec<SyncEdge<'_>>>> = HashMap::new();

    for (ai, axis) in model.axes.iter().enumerate() {
        let all_edges = axis
            .creations
            .iter()
            .map(|e| ("create", e))
            .chain(axis.transitions.iter().map(|e| ("transition", e)));
        for (kind, edge) in all_edges {
            if let Some(tag) = &edge.sync {
                if sync_axes_by_tag.get(tag).is_some_and(|l| l.len() > 1) {
                    sync_buckets
                        .entry(tag.as_str())
                        .or_default()
                        .entry(axis.id.as_str())
                        .or_default()
                        .push(SyncEdge {
                            axis_id: axis.id.as_str(),
                            kind,
                            edge,
                        });
                    continue;
                }
            }
            let from_bdd = layout.encode_axis_cur(bdd, ai, &edge.from)?;
            let req_bdd = layout.encode_requires(bdd, edge.requires.as_ref(), fixed_flags)?;
            let guard = bdd.and(from_bdd, req_bdd)?;
            if guard == BDD_FALSE {
                continue;
            }
            let mut rel = guard;
            let to_bdd = layout.encode_axis_nxt(bdd, ai, &Some(edge.to.clone()))?;
            rel = bdd.and(rel, to_bdd)?;

            for (other_ai, other_ax) in layout.axes.iter().enumerate() {
                if other_ai != ai {
                    let eq = bdd.encode_eq(&other_ax.cur_vars, &other_ax.nxt_vars)?;
                    rel = bdd.and(rel, eq)?;
                }
            }
            for f in &layout.flags {
                if let Some(&val) = edge.set_flags.as_ref().and_then(|sf| sf.get(&f.id)) {
                    let nv = bdd.var(f.nxt_var)?;
                    let lit = if val { nv } else { bdd.not(nv)? };
                    rel = bdd.and(rel, lit)?;
                } else {
                    let cv = bdd.var(f.cur_var)?;
                    let nv = bdd.var(f.nxt_var)?;
                    let eq = bdd.iff(cv, nv)?;
                    rel = bdd.and(rel, eq)?;
                }
            }
            let key = format_state_transition_key(&axis.id, edge.from.as_deref(), &edge.to, &edge.event);
            transitions.push(BddTrans {
                keys: vec![key],
                guard,
                relation: rel,
                steps: vec![StateMachineTraceStep {
                    axis_id: axis.id.clone(),
                    kind: kind.to_owned(),
                    from: edge.from.clone(),
                    to: edge.to.clone(),
                    event: edge.event.clone(),
                    sync: None,
                }],
            });
        }
    }

    for (tag, required_axes) in sync_axes_by_tag.iter() {
        if required_axes.len() <= 1 {
            continue;
        }
        let Some(by_axis) = sync_buckets.get(tag.as_str()) else {
            continue;
        };
        if !required_axes
            .iter()
            .all(|a| by_axis.get(a.as_str()).is_some_and(|v| !v.is_empty()))
        {
            continue;
        }
        let per_axis: Vec<Vec<SyncEdge<'_>>> = required_axes
            .iter()
            .map(|a| by_axis.get(a.as_str()).unwrap().clone())
            .collect();
        for combo in expand_sync(&per_axis, 64) {
            let mut guard = BDD_TRUE;
            let mut touched_axes: HashSet<usize> = HashSet::new();
            let mut combined_flags: HashMap<&str, bool> = HashMap::new();
            let mut keys = Vec::new();
            let mut steps = Vec::new();
            let mut to_updates = Vec::new();

            for item in &combo {
                let ai = layout.axis_index(item.axis_id).unwrap();
                touched_axes.insert(ai);
                let fb = layout.encode_axis_cur(bdd, ai, &item.edge.from)?;
                let rb = layout.encode_requires(bdd, item.edge.requires.as_ref(), fixed_flags)?;
                guard = bdd.and(guard, fb)?;
                guard = bdd.and(guard, rb)?;
                to_updates.push((ai, item.edge.to.clone()));
                if let Some(sf) = &item.edge.set_flags {
                    for (fid, val) in sf.iter() {
                        combined_flags.insert(fid.as_str(), *val);
                    }
                }
                keys.push(format_state_transition_key(
                    item.axis_id,
                    item.edge.from.as_deref(),
                    &item.edge.to,
                    &item.edge.event,
                ));
                steps.push(StateMachineTraceStep {
                    axis_id: item.axis_id.to_owned(),
                    kind: item.kind.to_owned(),
                    from: item.edge.from.clone(),
                    to: item.edge.to.clone(),
                    event: item.edge.event.clone(),
                    sync: Some(tag.clone()),
                });
            }
            if guard == BDD_FALSE {
                continue;
            }
            let mut rel = guard;
            for (ai, to_st) in to_updates {
                let tb = layout.encode_axis_nxt(bdd, ai, &Some(to_st))?;
                rel = bdd.and(rel, tb)?;
            }
            for (ai, ax) in layout.axes.iter().enumerate() {
                if !touched_axes.contains(&ai) {
                    let eq = bdd.encode_eq(&ax.cur_vars, &ax.nxt_vars)?;
                    rel = bdd.and(rel, eq)?;
                }
            }
            for f in &layout.flags {
                if let Some(&val) = combined_flags.get(f.id.as_str()) {
                    let nv = bdd.var(f.nxt_var)?;
                    let lit = if val { nv } else { bdd.not(nv)? };
                    rel = bdd.and(rel, lit)?;
                } else {
                    let cv = bdd.var(f.cur_var)?;
                    let nv = bdd.var(f.nxt_var)?;
                    let eq = bdd.iff(cv, nv)?;
                    rel = bdd.and(rel, eq)?;
                }
            }
            transitions.push(BddTrans {
                keys,
                guard,
                relation: rel,
                steps,
            });
        }
    }

    Ok(transitions)
}

fn reconstruct_bdd_trace(
    bdd: &mut BddManager,
    layout: &BddLayout,
    rings: &[BddId],
    transitions: &[BddTrans],
    target_bdd: BddId,
    has_observer: bool,
) -> Result<Option<(OrderedMap<Option<String>>, Vec<StateMachineTraceStep>)>, BddBudgetExceeded> {
    let mut hit_ring = None;
    let mut hit_bdd = BDD_FALSE;
    for (k, &ring) in rings.iter().enumerate() {
        let inter = bdd.and(ring, target_bdd)?;
        if inter != BDD_FALSE {
            hit_ring = Some(k);
            hit_bdd = inter;
            break;
        }
    }
    let Some(k) = hit_ring else {
        return Ok(None);
    };
    let Some(bits) = bdd.any_sat(hit_bdd, &layout.all_cur_vars) else {
        return Ok(None);
    };
    let (final_snap, mut cur_axes, mut cur_flags) = layout.decode_snapshot(&bits);
    let mut cur_obs = if has_observer {
        bits.last().copied()
    } else {
        None
    };

    let mut reversed_chunks: Vec<Vec<StateMachineTraceStep>> = Vec::with_capacity(k);
    for prev_ring_idx in (0..k).rev() {
        let cur_nxt = layout.encode_concrete_state(bdd, &cur_axes, &cur_flags, cur_obs, true)?;
        let mut stepped = false;
        for tr in transitions {
            let pre_cur = bdd.and_exists(tr.relation, cur_nxt, &layout.quant_nxt)?;
            let prev_hit = bdd.and(pre_cur, rings[prev_ring_idx])?;
            if prev_hit != BDD_FALSE {
                if let Some(prev_bits) = bdd.any_sat(prev_hit, &layout.all_cur_vars) {
                    let (_, pa, pf) = layout.decode_snapshot(&prev_bits);
                    cur_axes = pa;
                    cur_flags = pf;
                    cur_obs = if has_observer {
                        prev_bits.last().copied()
                    } else {
                        None
                    };
                    reversed_chunks.push(tr.steps.clone());
                    stepped = true;
                    break;
                }
            }
        }
        if !stepped {
            break;
        }
    }

    reversed_chunks.reverse();
    let trace: Vec<StateMachineTraceStep> = reversed_chunks.into_iter().flatten().collect();
    Ok(Some((final_snap, trace)))
}

fn check_observer_invariant_bdd(
    model: &StateMachineModel,
    initial_axes: &OrderedMap<Option<String>>,
    base_flags: &OrderedMap<bool>,
    fixed_flags: Option<&OrderedMap<bool>>,
    dynamic_flag_ids: &[String],
    sync_axes_by_tag: &OrderedMap<Vec<String>>,
    inv: &StateMachineInvariant,
    max_nodes: usize,
    max_steps: usize,
) -> Result<(Option<StateMachineInvariantViolation>, bool), BddBudgetExceeded> {
    let mut bdd = BddManager::new(max_nodes);
    let layout = BddLayout::new(model, dynamic_flag_ids, true);
    let base_transitions =
        build_bdd_transitions(&mut bdd, &layout, model, fixed_flags, sync_axes_by_tag)?;
    let (obs_cur, obs_nxt) = layout.observer_vars();
    let obs_cur_bdd = bdd.var(obs_cur)?;
    let obs_nxt_bdd = bdd.var(obs_nxt)?;

    let mut init_state = BDD_TRUE;
    for (ai, ax) in layout.axes.iter().enumerate() {
        let init_val = initial_axes.get(&ax.id).cloned().flatten();
        let part = layout.encode_axis_cur(&mut bdd, ai, &init_val)?;
        init_state = bdd.and(init_state, part)?;
    }
    for f in &layout.flags {
        let val = base_flags.get(&f.id).copied().unwrap_or(false);
        let v = bdd.var(f.cur_var)?;
        let lit = if val { v } else { bdd.not(v)? };
        init_state = bdd.and(init_state, lit)?;
    }

    if let Some(prec) = &inv.precedence {
        let req_cur = layout.encode_condition(&mut bdd, &prec.requires, fixed_flags, false)?;
        let req_nxt = layout.encode_condition(&mut bdd, &prec.requires, fixed_flags, true)?;
        let tgt_cur = layout.encode_condition(&mut bdd, &prec.target, fixed_flags, false)?;

        let init_obs_eq = bdd.iff(obs_cur_bdd, req_cur)?;
        let init = bdd.and(init_state, init_obs_eq)?;

        let obs_next_expr = bdd.or(obs_cur_bdd, req_nxt)?;
        let obs_update = bdd.iff(obs_nxt_bdd, obs_next_expr)?;

        let mut obs_transitions = Vec::with_capacity(base_transitions.len());
        for tr in base_transitions {
            let rel = bdd.and(tr.relation, obs_update)?;
            obs_transitions.push(BddTrans {
                keys: tr.keys,
                guard: tr.guard,
                relation: rel,
                steps: tr.steps,
            });
        }

        let mut rings = vec![init];
        let mut reach = init;
        let not_obs = bdd.not(obs_cur_bdd)?;
        let viol_cond = bdd.and(tgt_cur, not_obs)?;

        let mut truncated = false;
        for step in 0..=max_steps {
            let cur_ring = *rings.last().unwrap();
            let hit = bdd.and(cur_ring, viol_cond)?;
            if hit != BDD_FALSE {
                if let Some((snap, trace)) = reconstruct_bdd_trace(
                    &mut bdd,
                    &layout,
                    &rings,
                    &obs_transitions,
                    viol_cond,
                    true,
                )? {
                    return Ok((
                        Some(StateMachineInvariantViolation {
                            invariant_id: inv.id.clone(),
                            description: inv.description.clone(),
                            kind: Some("precedence".to_owned()),
                            snapshot: snap,
                            trace,
                        }),
                        false,
                    ));
                }
            }
            if step == max_steps {
                truncated = true;
                break;
            }
            let mut next_img = BDD_FALSE;
            for tr in &obs_transitions {
                let img_nxt = bdd.and_exists(cur_ring, tr.relation, &layout.quant_cur)?;
                let img_cur = bdd.rename_order_preserving(img_nxt, &layout.nxt_to_cur)?;
                next_img = bdd.or(next_img, img_cur)?;
            }
            let fresh = bdd.diff(next_img, reach)?;
            if fresh == BDD_FALSE {
                break;
            }
            reach = bdd.or(reach, fresh)?;
            rings.push(fresh);
        }
        return Ok((None, truncated));
    }

    if let Some(irrev) = &inv.irreversible {
        let when_cur = layout.encode_condition(&mut bdd, &irrev.when, fixed_flags, false)?;
        let when_nxt = layout.encode_condition(&mut bdd, &irrev.when, fixed_flags, true)?;
        let viol_nxt = if let Some(fa) = &irrev.forbid_after {
            layout.encode_condition(&mut bdd, fa, fixed_flags, true)?
        } else {
            bdd.not(when_nxt)?
        };

        let init_obs_eq = bdd.iff(obs_cur_bdd, when_cur)?;
        let init = bdd.and(init_state, init_obs_eq)?;

        let obs_next_expr = bdd.or(obs_cur_bdd, when_nxt)?;
        let obs_update = bdd.iff(obs_nxt_bdd, obs_next_expr)?;

        let mut obs_transitions = Vec::with_capacity(base_transitions.len());
        for tr in base_transitions {
            let rel = bdd.and(tr.relation, obs_update)?;
            obs_transitions.push(BddTrans {
                keys: tr.keys,
                guard: tr.guard,
                relation: rel,
                steps: tr.steps,
            });
        }

        let mut rings = vec![init];
        let mut reach = init;
        let mut truncated = false;

        for step in 0..=max_steps {
            let cur_ring = *rings.last().unwrap();
            let latched_cur = bdd.and(cur_ring, obs_cur_bdd)?;
            if latched_cur != BDD_FALSE {
                for tr in &obs_transitions {
                    let bad_edge = bdd.and(tr.relation, viol_nxt)?;
                    let src_hit = bdd.and_exists(latched_cur, bad_edge, &layout.quant_nxt)?;
                    if src_hit != BDD_FALSE {
                        let (mut snap, mut trace) = reconstruct_bdd_trace(
                            &mut bdd,
                            &layout,
                            &rings,
                            &obs_transitions,
                            src_hit,
                            true,
                        )?
                        .unwrap_or_default();
                        for step in &tr.steps {
                            snap.insert(step.axis_id.clone(), Some(step.to.clone()));
                        }
                        trace.extend(tr.steps.clone());
                        return Ok((
                            Some(StateMachineInvariantViolation {
                                invariant_id: inv.id.clone(),
                                description: inv.description.clone(),
                                kind: Some("irreversible".to_owned()),
                                snapshot: snap,
                                trace,
                            }),
                            false,
                        ));
                    }
                }
            }
            if step == max_steps {
                truncated = true;
                break;
            }
            let mut next_img = BDD_FALSE;
            for tr in &obs_transitions {
                let img_nxt = bdd.and_exists(cur_ring, tr.relation, &layout.quant_cur)?;
                let img_cur = bdd.rename_order_preserving(img_nxt, &layout.nxt_to_cur)?;
                next_img = bdd.or(next_img, img_cur)?;
            }
            let fresh = bdd.diff(next_img, reach)?;
            if fresh == BDD_FALSE {
                break;
            }
            reach = bdd.or(reach, fresh)?;
            rings.push(fresh);
        }
        return Ok((None, truncated));
    }

    Ok((None, false))
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn verify_state_machine_bdd_core(
    model: &StateMachineModel,
    initial_axes: &OrderedMap<Option<String>>,
    base_flags: &OrderedMap<bool>,
    fixed_flags: Option<&OrderedMap<bool>>,
    dynamic_flag_ids: &[String],
    sync_axes_by_tag: &OrderedMap<Vec<String>>,
    all_transitions: &[StateMachineTransitionKey],
    invariants: &[StateMachineInvariant],
    max_nodes: usize,
    max_steps: usize,
) -> Result<(StateMachineAnalysis, u64, usize, usize), BddBudgetExceeded> {
    let mut bdd = BddManager::new(max_nodes);
    let layout = BddLayout::new(model, dynamic_flag_ids, false);
    let bdd_transitions =
        build_bdd_transitions(&mut bdd, &layout, model, fixed_flags, sync_axes_by_tag)?;

    // Encode initial state
    let mut init = BDD_TRUE;
    for (ai, ax) in layout.axes.iter().enumerate() {
        let init_val = initial_axes.get(&ax.id).cloned().flatten();
        let part = layout.encode_axis_cur(&mut bdd, ai, &init_val)?;
        init = bdd.and(init, part)?;
    }
    for f in &layout.flags {
        let val = base_flags.get(&f.id).copied().unwrap_or(false);
        let v = bdd.var(f.cur_var)?;
        let lit = if val { v } else { bdd.not(v)? };
        init = bdd.and(init, lit)?;
    }

    // Forward onion-ring reachability fixpoint
    let mut rings = vec![init];
    let mut reach = init;
    let mut truncated = false;
    for step in 0..max_steps {
        let frontier = *rings.last().unwrap();
        let mut next_img = BDD_FALSE;
        for tr in &bdd_transitions {
            let img_nxt = bdd.and_exists(frontier, tr.relation, &layout.quant_cur)?;
            let img_cur = bdd.rename_order_preserving(img_nxt, &layout.nxt_to_cur)?;
            next_img = bdd.or(next_img, img_cur)?;
        }
        let fresh = bdd.diff(next_img, reach)?;
        if fresh == BDD_FALSE {
            break;
        }
        reach = bdd.or(reach, fresh)?;
        rings.push(fresh);
        if step + 1 == max_steps {
            // Check if one more step would still discover new states
            let last_frontier = *rings.last().unwrap();
            let mut probe = BDD_FALSE;
            for tr in &bdd_transitions {
                let img_nxt = bdd.and_exists(last_frontier, tr.relation, &layout.quant_cur)?;
                let img_cur = bdd.rename_order_preserving(img_nxt, &layout.nxt_to_cur)?;
                probe = bdd.or(probe, img_cur)?;
            }
            if bdd.diff(probe, reach)? != BDD_FALSE {
                truncated = true;
            }
        }
    }

    let exact_count = bdd.sat_count(reach, &layout.all_cur_vars);

    // Reachable / unreachable states per axis
    let mut reachable_by_axis = OrderedMap::new();
    let mut unreachable_by_axis = OrderedMap::new();
    for (ai, axis) in model.axes.iter().enumerate() {
        let mut r_list = Vec::new();
        let mut u_list = Vec::new();
        for st in &axis.states {
            let st_bdd = layout.encode_axis_cur(&mut bdd, ai, &Some(st.name.clone()))?;
            let inter = bdd.and(reach, st_bdd)?;
            if inter != BDD_FALSE {
                r_list.push(st.name.clone());
            } else {
                u_list.push(st.name.clone());
            }
        }
        reachable_by_axis.insert(axis.id.clone(), r_list);
        unreachable_by_axis.insert(axis.id.clone(), u_list);
    }

    // Fireable transitions
    let mut fired_keys: HashSet<String> = HashSet::new();
    let mut any_enabled = BDD_FALSE;
    for tr in &bdd_transitions {
        any_enabled = bdd.or(any_enabled, tr.guard)?;
        if bdd.and(reach, tr.guard)? != BDD_FALSE {
            for k in &tr.keys {
                fired_keys.insert(k.clone());
            }
        }
    }
    let reachable_transitions: Vec<StateMachineTransitionKey> = all_transitions
        .iter()
        .filter(|t| fired_keys.contains(&t.key))
        .cloned()
        .collect();
    let unreachable_transitions: Vec<StateMachineTransitionKey> = all_transitions
        .iter()
        .filter(|t| !fired_keys.contains(&t.key))
        .cloned()
        .collect();

    // Deadlocks
    let mut deadlock_snapshots = Vec::new();
    let mut deadlock_traces = Vec::new();
    let has_any_terminal = model.axes.iter().any(|a| !a.terminal.is_empty());
    if has_any_terminal {
        let mut all_terminal = BDD_TRUE;
        for (ai, axis) in model.axes.iter().enumerate() {
            if axis.terminal.is_empty() {
                continue;
            }
            let mut axis_term = BDD_FALSE;
            for t in &axis.terminal {
                let lit = layout.encode_axis_cur(&mut bdd, ai, &Some(t.clone()))?;
                axis_term = bdd.or(axis_term, lit)?;
            }
            all_terminal = bdd.and(all_terminal, axis_term)?;
        }
        let not_term = bdd.not(all_terminal)?;
        let no_exit = bdd.not(any_enabled)?;
        let non_term_reach = bdd.and(reach, not_term)?;
        let dl_bdd = bdd.and(non_term_reach, no_exit)?;
        if dl_bdd != BDD_FALSE {
            if let Some((snap, trace)) = reconstruct_bdd_trace(
                &mut bdd,
                &layout,
                &rings,
                &bdd_transitions,
                dl_bdd,
                false,
            )? {
                deadlock_snapshots.push(snap.clone());
                deadlock_traces.push(StateMachineDeadlockWitness {
                    snapshot: snap,
                    trace,
                });
            }
        }
    }

    // Invariants: forbid + eventually + precedence + irreversible
    let mut invariant_violations = Vec::new();
    for inv in invariants {
        if let Some(forbid) = &inv.forbid {
            let f_bdd = layout.encode_condition(&mut bdd, forbid, fixed_flags, false)?;
            let viol = bdd.and(reach, f_bdd)?;
            if viol != BDD_FALSE {
                if let Some((snap, trace)) = reconstruct_bdd_trace(
                    &mut bdd,
                    &layout,
                    &rings,
                    &bdd_transitions,
                    viol,
                    false,
                )? {
                    invariant_violations.push(StateMachineInvariantViolation {
                        invariant_id: inv.id.clone(),
                        description: inv.description.clone(),
                        kind: None,
                        snapshot: snap,
                        trace,
                    });
                }
            }
        }
        if let Some(ev) = &inv.eventually {
            if !truncated {
                let from_bdd = layout.encode_condition(&mut bdd, &ev.from, fixed_flags, false)?;
                let tgt_bdd = layout.encode_condition(&mut bdd, &ev.target, fixed_flags, false)?;
                // Exact backward CTL fixpoint: EF(target) inside reach
                let mut ef = bdd.and(reach, tgt_bdd)?;
                let mut ef_converged = false;
                for _ in 0..=max_steps {
                    let ef_nxt = bdd.rename_order_preserving(ef, &layout.cur_to_nxt)?;
                    let mut pre_all = BDD_FALSE;
                    for tr in &bdd_transitions {
                        let pre = bdd.and_exists(tr.relation, ef_nxt, &layout.quant_nxt)?;
                        pre_all = bdd.or(pre_all, pre)?;
                    }
                    let pre_reach = bdd.and(pre_all, reach)?;
                    let next_ef = bdd.or(ef, pre_reach)?;
                    if next_ef == ef {
                        ef_converged = true;
                        break;
                    }
                    ef = next_ef;
                }
                if !ef_converged {
                    truncated = true;
                } else {
                    let reach_from = bdd.and(reach, from_bdd)?;
                    let bad = bdd.diff(reach_from, ef)?;
                    if bad != BDD_FALSE {
                        if let Some((snap, trace)) = reconstruct_bdd_trace(
                            &mut bdd,
                            &layout,
                            &rings,
                            &bdd_transitions,
                            bad,
                            false,
                        )? {
                            invariant_violations.push(StateMachineInvariantViolation {
                                invariant_id: inv.id.clone(),
                                description: inv.description.clone(),
                                kind: Some("eventually".to_owned()),
                                snapshot: snap,
                                trace,
                            });
                        }
                    }
                }
            }
        }
        if inv.precedence.is_some() || inv.irreversible.is_some() {
            let (viol, obs_trunc) = check_observer_invariant_bdd(
                model,
                initial_axes,
                base_flags,
                fixed_flags,
                dynamic_flag_ids,
                sync_axes_by_tag,
                inv,
                max_nodes,
                max_steps,
            )?;
            if obs_trunc {
                truncated = true;
            }
            if let Some(v) = viol {
                invariant_violations.push(v);
            }
        }
    }

    let analysis = StateMachineAnalysis {
        reachable_state_count: exact_count.min(usize::MAX as u64) as usize,
        truncated,
        reachable_by_axis,
        unreachable_by_axis,
        reachable_transitions,
        unreachable_transitions,
        deadlock_snapshots,
        deadlock_traces,
        invariant_violations,
        covering_traces: OrderedMap::new(),
    };
    let diameter = rings.len().saturating_sub(1);
    let node_count = bdd.node_count();
    Ok((analysis, exact_count, node_count, diameter))
}

/// Public entry point for direct symbolic ROBDD state-machine analysis.
pub fn analyze_state_machine_symbolic(
    block: &InputStateTransitionsBlock,
    options: &SymbolicStateOptions,
) -> StateMachineSymbolicAnalysis {
    let model = build_state_machine_model(block);
    let max_nodes = options.max_nodes.unwrap_or(DEFAULT_BDD_MAX_NODES).max(256);
    let max_steps = options.max_steps.unwrap_or(DEFAULT_MAX_SYMBOLIC_STEPS).max(1);
    let fixed_flags = options.fixed_flags.as_ref();

    let mut invariants = declared_state_machine_invariants(block);
    if let Some(extra) = &options.invariants {
        for inv in extra {
            if let Some(pos) = invariants.iter().position(|x| x.id == inv.id) {
                invariants[pos] = inv.clone();
            } else {
                invariants.push(inv.clone());
            }
        }
    }

    let mut all_transitions = Vec::new();
    let mut seen_keys = HashSet::new();
    let mut mutated_flags = HashSet::new();
    let mut sync_axes_by_tag: OrderedMap<Vec<String>> = OrderedMap::new();

    for axis in &model.axes {
        for edge in &axis.creations {
            if let Some(sf) = &edge.set_flags {
                for (f, _) in sf.iter() {
                    if !fixed_flags.is_some_and(|ff| ff.contains_key(f)) {
                        mutated_flags.insert(f.clone());
                    }
                }
            }
            if let Some(tag) = &edge.sync {
                let mut list = sync_axes_by_tag.get(tag).cloned().unwrap_or_default();
                if !list.iter().any(|a| a == &axis.id) {
                    list.push(axis.id.clone());
                    sync_axes_by_tag.insert(tag.clone(), list);
                }
            }
            let key = format_state_transition_key(&axis.id, None, &edge.to, &edge.event);
            if seen_keys.insert(key.clone()) {
                all_transitions.push(StateMachineTransitionKey {
                    key,
                    axis_id: axis.id.clone(),
                    kind: "create".to_owned(),
                    from: None,
                    to: edge.to.clone(),
                    event: edge.event.clone(),
                });
            }
        }
        for edge in &axis.transitions {
            if let Some(sf) = &edge.set_flags {
                for (f, _) in sf.iter() {
                    if !fixed_flags.is_some_and(|ff| ff.contains_key(f)) {
                        mutated_flags.insert(f.clone());
                    }
                }
            }
            if let Some(tag) = &edge.sync {
                let mut list = sync_axes_by_tag.get(tag).cloned().unwrap_or_default();
                if !list.iter().any(|a| a == &axis.id) {
                    list.push(axis.id.clone());
                    sync_axes_by_tag.insert(tag.clone(), list);
                }
            }
            let key = format_state_transition_key(&axis.id, edge.from.as_deref(), &edge.to, &edge.event);
            if seen_keys.insert(key.clone()) {
                all_transitions.push(StateMachineTransitionKey {
                    key,
                    axis_id: axis.id.clone(),
                    kind: "transition".to_owned(),
                    from: edge.from.clone(),
                    to: edge.to.clone(),
                    event: edge.event.clone(),
                });
            }
        }
    }

    let mut dynamic_flag_ids: Vec<String> = mutated_flags.into_iter().collect();
    dynamic_flag_ids.sort();

    let mut initial_axes = OrderedMap::new();
    for axis in &model.axes {
        let init_val = if !axis.creations.is_empty() {
            None
        } else {
            axis.initial.clone()
        };
        initial_axes.insert(axis.id.clone(), init_val);
    }
    let mut base_flags = OrderedMap::new();
    for f in &model.flags {
        base_flags.insert(f.id.clone(), f.default_value);
    }
    if let Some(ff) = fixed_flags {
        for &(ref fid, v) in ff.iter() {
            base_flags.insert(fid.clone(), v);
        }
    }

    match verify_state_machine_bdd_core(
        &model,
        &initial_axes,
        &base_flags,
        fixed_flags,
        &dynamic_flag_ids,
        &sync_axes_by_tag,
        &all_transitions,
        &invariants,
        max_nodes,
        max_steps,
    ) {
        Ok((analysis, exact_count, bdd_nodes, diameter)) => {
            let violated_ids: HashSet<&str> = analysis
                .invariant_violations
                .iter()
                .map(|v| v.invariant_id.as_str())
                .collect();
            let invariants_proved = if !analysis.truncated {
                invariants
                    .iter()
                    .filter(|inv| !violated_ids.contains(inv.id.as_str()))
                    .map(|inv| inv.id.clone())
                    .collect()
            } else {
                Vec::new()
            };
            StateMachineSymbolicAnalysis {
                block_id: block.id.clone(),
                method: "symbolic_bdd".to_owned(),
                complete: !analysis.truncated,
                truncated: analysis.truncated,
                reachable_state_count: exact_count,
                bdd_nodes,
                diameter_steps: diameter,
                invariants_proved,
                analysis,
            }
        }
        Err(BddBudgetExceeded) => {
            let fallback = crate::logic::state_machine::analyze_state_machine_full(
                block,
                &StateMachineAnalysisOptions {
                    max_states: Some(2048.0),
                    fixed_flags: options.fixed_flags.clone(),
                    invariants: options.invariants.clone(),
                },
            );
            let count = fallback.reachable_state_count as u64;
            StateMachineSymbolicAnalysis {
                block_id: block.id.clone(),
                method: "symbolic_bdd".to_owned(),
                complete: false,
                truncated: true,
                reachable_state_count: count,
                bdd_nodes: max_nodes,
                diameter_steps: 0,
                invariants_proved: Vec::new(),
                analysis: StateMachineAnalysis {
                    truncated: true,
                    ..fallback
                },
            }
        }
    }
}
