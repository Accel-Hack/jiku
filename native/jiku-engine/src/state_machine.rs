//! Pure Rust BFS state-machine model checker supporting single & multi-axis,
//! `requires.axes`, `requires.flags`, `set_flags`, `sync`, invariants, deadlocks,
//! cycles without terminal, and unreachable transitions.

use crate::model::{
    CreationTransition, StateAxis, StateInvariant, StateTransition, StateTransitionsBlock,
    TransitionRequires,
};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};

pub const MAX_STATE_SPACE: usize = 2048;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct TraceStep {
    pub axis_id: String,
    pub kind: String, // "create" | "transition"
    pub from: Option<String>,
    pub to: String,
    pub event: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct InvariantViolation {
    pub invariant_id: String,
    pub snapshot: BTreeMap<String, Option<String>>,
    pub flags: BTreeMap<String, bool>,
    pub trace: Vec<TraceStep>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct StateAnalysis {
    pub reachable_state_count: usize,
    pub truncated: bool,
    pub deadlocks: Vec<String>,
    pub cycles_without_terminal: Vec<String>,
    pub unreachable_transitions: Vec<String>,
    pub invariant_violations: Vec<InvariantViolation>,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash)]
struct MachineState {
    axes: BTreeMap<String, Option<String>>,
    flags: BTreeMap<String, bool>,
}

fn effective_axes(block: &StateTransitionsBlock) -> Vec<StateAxis> {
    if block.mode == "multi" {
        block.axes.clone()
    } else {
        vec![StateAxis {
            id: "_default".to_string(),
            title: block.title.clone(),
            initial: block.initial.clone(),
            terminal: block.terminal.clone(),
            states: block.states.clone(),
            creation_transitions: block.creation_transitions.clone(),
            transitions: block.transitions.clone(),
        }]
    }
}

fn initial_axis_state(axis: &StateAxis) -> Option<String> {
    if axis.initial.is_some() {
        return axis.initial.clone();
    }
    if !axis.creation_transitions.is_empty() {
        return None;
    }
    axis.states
        .first()
        .cloned()
        .or_else(|| axis.transitions.first().map(|t| t.from.clone()))
        .or_else(|| axis.terminal.first().cloned())
}

fn check_requires(req: &Option<TransitionRequires>, state: &MachineState) -> bool {
    let Some(r) = req else {
        return true;
    };
    for (ax, allowed) in &r.axes {
        let Some(Some(cur)) = state.axes.get(ax) else {
            return false;
        };
        if !allowed.iter().any(|s| s == cur) {
            return false;
        }
    }
    for (fl, expected) in &r.flags {
        let cur = state.flags.get(fl).copied().unwrap_or(false);
        if cur != *expected {
            return false;
        }
    }
    true
}

fn violates_invariant(inv: &StateInvariant, state: &MachineState, is_multi: bool) -> bool {
    if inv.forbid_states.is_empty() && inv.forbid_axes.is_empty() && inv.forbid_flags.is_empty() {
        return false;
    }
    if !is_multi && !inv.forbid_states.is_empty() {
        let cur = state.axes.get("_default").and_then(|o| o.as_deref());
        if !cur.is_some_and(|c| inv.forbid_states.iter().any(|s| s == c)) {
            return false;
        }
    }
    for (ax, forbidden) in &inv.forbid_axes {
        let cur = state.axes.get(ax).and_then(|o| o.as_deref());
        if !cur.is_some_and(|c| forbidden.iter().any(|s| s == c)) {
            return false;
        }
    }
    for (fl, expected) in &inv.forbid_flags {
        let cur = state.flags.get(fl).copied().unwrap_or(false);
        if cur != *expected {
            return false;
        }
    }
    true
}

fn axis_deadlocks_and_cycles(axis: &StateAxis) -> (Vec<String>, Vec<String>) {
    let mut nodes: BTreeSet<String> = BTreeSet::new();
    let mut adj: HashMap<String, Vec<String>> = HashMap::new();
    if let Some(init) = &axis.initial {
        nodes.insert(init.clone());
    }
    for ct in &axis.creation_transitions {
        nodes.insert(ct.to.clone());
    }
    for tr in &axis.transitions {
        nodes.insert(tr.from.clone());
        nodes.insert(tr.to.clone());
        adj.entry(tr.from.clone()).or_default().push(tr.to.clone());
    }
    let terminals: HashSet<&str> = axis.terminal.iter().map(String::as_str).collect();

    let mut deadlocks = Vec::new();
    for node in &nodes {
        let has_out = adj.get(node).is_some_and(|v| !v.is_empty());
        if !has_out && !terminals.contains(node.as_str()) {
            deadlocks.push(node.clone());
        }
    }

    let mut cycles = Vec::new();
    if !terminals.is_empty() {
        // Compute reverse reachability from terminal states.
        let mut rev: HashMap<String, Vec<String>> = HashMap::new();
        for (u, vs) in &adj {
            for v in vs {
                rev.entry(v.clone()).or_default().push(u.clone());
            }
        }
        let mut can_reach_terminal: HashSet<String> = HashSet::new();
        let mut q: VecDeque<String> = VecDeque::new();
        for t in &axis.terminal {
            if can_reach_terminal.insert(t.clone()) {
                q.push_back(t.clone());
            }
        }
        while let Some(u) = q.pop_front() {
            if let Some(prevs) = rev.get(&u) {
                for p in prevs {
                    if can_reach_terminal.insert(p.clone()) {
                        q.push_back(p.clone());
                    }
                }
            }
        }

        // Tarjan SCC on nodes that cannot reach terminal.
        let non_term_nodes: Vec<String> = nodes
            .iter()
            .filter(|n| !can_reach_terminal.contains(*n))
            .cloned()
            .collect();
        let non_term_set: HashSet<&str> = non_term_nodes.iter().map(String::as_str).collect();

        let mut index = 0usize;
        let mut indices: HashMap<String, usize> = HashMap::new();
        let mut lowlink: HashMap<String, usize> = HashMap::new();
        let mut on_stack: HashSet<String> = HashSet::new();
        let mut stack: Vec<String> = Vec::new();

        #[allow(clippy::too_many_arguments)]
        fn strongconnect(
            v: &str,
            adj: &HashMap<String, Vec<String>>,
            allowed: &HashSet<&str>,
            index: &mut usize,
            indices: &mut HashMap<String, usize>,
            lowlink: &mut HashMap<String, usize>,
            on_stack: &mut HashSet<String>,
            stack: &mut Vec<String>,
            sccs: &mut Vec<Vec<String>>,
        ) {
            indices.insert(v.to_string(), *index);
            lowlink.insert(v.to_string(), *index);
            *index += 1;
            stack.push(v.to_string());
            on_stack.insert(v.to_string());

            if let Some(ws) = adj.get(v) {
                for w in ws {
                    if !allowed.contains(w.as_str()) {
                        continue;
                    }
                    if !indices.contains_key(w) {
                        strongconnect(w, adj, allowed, index, indices, lowlink, on_stack, stack, sccs);
                        let lw = lowlink[w];
                        let lv = lowlink.get_mut(v).expect("v present");
                        if lw < *lv {
                            *lv = lw;
                        }
                    } else if on_stack.contains(w) {
                        let iw = indices[w];
                        let lv = lowlink.get_mut(v).expect("v present");
                        if iw < *lv {
                            *lv = iw;
                        }
                    }
                }
            }

            if lowlink[v] == indices[v] {
                let mut comp = Vec::new();
                while let Some(w) = stack.pop() {
                    on_stack.remove(&w);
                    let done = w == v;
                    comp.push(w);
                    if done {
                        break;
                    }
                }
                sccs.push(comp);
            }
        }

        let mut sccs = Vec::new();
        for n in &non_term_nodes {
            if !indices.contains_key(n) {
                strongconnect(
                    n,
                    &adj,
                    &non_term_set,
                    &mut index,
                    &mut indices,
                    &mut lowlink,
                    &mut on_stack,
                    &mut stack,
                    &mut sccs,
                );
            }
        }
        for mut comp in sccs {
            let is_cycle = comp.len() > 1
                || comp.first().is_some_and(|u| {
                    adj.get(u).is_some_and(|vs| vs.iter().any(|v| v == u))
                });
            if is_cycle {
                comp.sort();
                if let Some(first) = comp.first() {
                    cycles.push(first.clone());
                }
            }
        }
    }

    (deadlocks, cycles)
}

#[derive(Clone)]
enum CandidateTransition<'a> {
    Create(&'a str, &'a CreationTransition),
    Normal(&'a str, &'a StateTransition),
}

impl<'a> CandidateTransition<'a> {
    fn key(&self) -> String {
        match self {
            CandidateTransition::Create(ax, ct) => format!("{ax}:*->{}:{}", ct.to, ct.event),
            CandidateTransition::Normal(ax, tr) => format!("{ax}:{}->{}:{}", tr.from, tr.to, tr.event),
        }
    }

    fn sync_group(&self) -> Option<&'a str> {
        match self {
            CandidateTransition::Create(_, ct) => ct.sync.as_deref(),
            CandidateTransition::Normal(_, tr) => tr.sync.as_deref(),
        }
    }

    fn axis_id(&self) -> &'a str {
        match self {
            CandidateTransition::Create(ax, _) | CandidateTransition::Normal(ax, _) => ax,
        }
    }

    fn enabled(&self, state: &MachineState) -> bool {
        match self {
            CandidateTransition::Create(ax, ct) => {
                state.axes.get(*ax).is_some_and(Option::is_none) && check_requires(&ct.requires, state)
            }
            CandidateTransition::Normal(ax, tr) => {
                state
                    .axes
                    .get(*ax)
                    .and_then(|o| o.as_deref())
                    == Some(tr.from.as_str())
                    && check_requires(&tr.requires, state)
            }
        }
    }

    fn apply(&self, state: &mut MachineState) -> TraceStep {
        match self {
            CandidateTransition::Create(ax, ct) => {
                state.axes.insert((*ax).to_string(), Some(ct.to.clone()));
                for (k, v) in &ct.set_flags {
                    state.flags.insert(k.clone(), *v);
                }
                TraceStep {
                    axis_id: (*ax).to_string(),
                    kind: "create".to_string(),
                    from: None,
                    to: ct.to.clone(),
                    event: ct.event.clone(),
                }
            }
            CandidateTransition::Normal(ax, tr) => {
                state.axes.insert((*ax).to_string(), Some(tr.to.clone()));
                for (k, v) in &tr.set_flags {
                    state.flags.insert(k.clone(), *v);
                }
                TraceStep {
                    axis_id: (*ax).to_string(),
                    kind: "transition".to_string(),
                    from: Some(tr.from.clone()),
                    to: tr.to.clone(),
                    event: tr.event.clone(),
                }
            }
        }
    }
}

pub fn analyze_state_machine(block: &StateTransitionsBlock) -> StateAnalysis {
    let axes = effective_axes(block);
    let is_multi = block.mode == "multi";

    let mut deadlocks = Vec::new();
    let mut cycles_without_terminal = Vec::new();
    for ax in &axes {
        let (d, c) = axis_deadlocks_and_cycles(ax);
        deadlocks.extend(d);
        cycles_without_terminal.extend(c);
    }

    // Build initial state
    let mut init_axes = BTreeMap::new();
    for ax in &axes {
        init_axes.insert(ax.id.clone(), initial_axis_state(ax));
    }
    let mut init_flags = BTreeMap::new();
    for f in &block.flags {
        init_flags.insert(f.id.clone(), f.default.unwrap_or(false));
    }
    let initial = MachineState {
        axes: init_axes,
        flags: init_flags,
    };

    // Collect all candidate transitions & sync groups
    let mut all_candidates: Vec<CandidateTransition<'_>> = Vec::new();
    let mut sync_groups: BTreeMap<String, Vec<usize>> = BTreeMap::new();
    for ax in &axes {
        for ct in &ax.creation_transitions {
            let idx = all_candidates.len();
            if let Some(sg) = &ct.sync {
                sync_groups.entry(sg.clone()).or_default().push(idx);
            }
            all_candidates.push(CandidateTransition::Create(&ax.id, ct));
        }
        for tr in &ax.transitions {
            let idx = all_candidates.len();
            if let Some(sg) = &tr.sync {
                sync_groups.entry(sg.clone()).or_default().push(idx);
            }
            all_candidates.push(CandidateTransition::Normal(&ax.id, tr));
        }
    }

    // BFS state exploration
    let mut visited: HashSet<MachineState> = HashSet::new();
    let mut queue: VecDeque<(MachineState, Vec<TraceStep>)> = VecDeque::new();
    let mut fired_keys: HashSet<String> = HashSet::new();
    let mut violated_ids: HashSet<String> = HashSet::new();
    let mut invariant_violations: Vec<InvariantViolation> = Vec::new();
    let mut truncated = false;

    visited.insert(initial.clone());
    queue.push_back((initial, Vec::new()));

    while let Some((cur, trace)) = queue.pop_front() {
        for inv in &block.invariants {
            if !violated_ids.contains(&inv.id) && violates_invariant(inv, &cur, is_multi) {
                violated_ids.insert(inv.id.clone());
                invariant_violations.push(InvariantViolation {
                    invariant_id: inv.id.clone(),
                    snapshot: cur.axes.clone(),
                    flags: cur.flags.clone(),
                    trace: trace.clone(),
                });
            }
        }

        // Fire unsynchronized transitions
        for cand in &all_candidates {
            if cand.sync_group().is_some() {
                continue;
            }
            if !cand.enabled(&cur) {
                continue;
            }
            fired_keys.insert(cand.key());
            let mut next = cur.clone();
            let step = cand.apply(&mut next);
            if visited.len() >= MAX_STATE_SPACE {
                truncated = true;
                break;
            }
            if visited.insert(next.clone()) {
                let mut next_trace = trace.clone();
                next_trace.push(step);
                queue.push_back((next, next_trace));
            }
        }

        if truncated {
            break;
        }

        // Fire synchronized transitions (all axes in sync group must have an enabled transition)
        for indices in sync_groups.values() {
            let mut by_axis: BTreeMap<&str, Vec<&CandidateTransition<'_>>> = BTreeMap::new();
            for &idx in indices {
                let cand = &all_candidates[idx];
                by_axis.entry(cand.axis_id()).or_default().push(cand);
            }
            let enabled_per_axis: Vec<Vec<&CandidateTransition<'_>>> = by_axis
                .values()
                .map(|cands| cands.iter().copied().filter(|c| c.enabled(&cur)).collect())
                .collect();
            if enabled_per_axis.iter().any(Vec::is_empty) {
                continue;
            }
            // Cartesian product of enabled transitions across synchronized axes
            let mut combos: Vec<Vec<&CandidateTransition<'_>>> = vec![Vec::new()];
            for axis_cands in enabled_per_axis {
                let mut next_combos = Vec::new();
                for prefix in &combos {
                    for c in &axis_cands {
                        let mut row = prefix.clone();
                        row.push(*c);
                        next_combos.push(row);
                    }
                }
                combos = next_combos;
            }
            for combo in combos {
                let mut next = cur.clone();
                let mut next_trace = trace.clone();
                for c in combo {
                    fired_keys.insert(c.key());
                    next_trace.push(c.apply(&mut next));
                }
                if visited.len() >= MAX_STATE_SPACE {
                    truncated = true;
                    break;
                }
                if visited.insert(next.clone()) {
                    queue.push_back((next, next_trace));
                }
            }
        }

        if truncated {
            break;
        }
    }

    let unreachable_transitions = if is_multi && !truncated {
        all_candidates
            .iter()
            .map(CandidateTransition::key)
            .filter(|k| !fired_keys.contains(k))
            .collect()
    } else {
        Vec::new()
    };

    StateAnalysis {
        reachable_state_count: visited.len(),
        truncated,
        deadlocks,
        cycles_without_terminal,
        unreachable_transitions,
        invariant_violations,
    }
}
