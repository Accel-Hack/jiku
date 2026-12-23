//! Pure Rust BFS state-machine model checker supporting single & multi-axis,
//! `requires.axes`, `requires.flags`, `set_flags`, `sync`, invariants, deadlocks,
//! cycles without terminal, and unreachable transitions.

use crate::model::{
    CreationTransition, StateAxis, StateTransition, StateTransitionsBlock, TransitionRequires,
};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};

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
    pub kind: String,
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

fn to_input_condition(c: &crate::model::StateCondition) -> crate::logic::InputInvariantForbid {
    crate::logic::InputInvariantForbid {
        axes: if c.axes.is_empty() {
            None
        } else {
            Some(crate::logic::OrderedMap(
                c.axes.iter().map(|(k, v)| (k.clone(), v.clone())).collect(),
            ))
        },
        states: if c.states.is_empty() {
            None
        } else {
            Some(c.states.clone())
        },
        flags: if c.flags.is_empty() {
            None
        } else {
            Some(crate::logic::OrderedMap(
                c.flags.iter().map(|(k, v)| (k.clone(), *v)).collect(),
            ))
        },
    }
}

fn to_input_requires(r: &Option<TransitionRequires>) -> Option<crate::logic::InputTransitionRequires> {
    let req = r.as_ref()?;
    Some(crate::logic::InputTransitionRequires {
        axes: if req.axes.is_empty() {
            None
        } else {
            Some(crate::logic::OrderedMap(
                req.axes.iter().map(|(k, v)| (k.clone(), v.clone())).collect(),
            ))
        },
        flags: if req.flags.is_empty() {
            None
        } else {
            Some(crate::logic::OrderedMap(
                req.flags.iter().map(|(k, v)| (k.clone(), *v)).collect(),
            ))
        },
    })
}

fn to_input_set_flags(sf: &BTreeMap<String, bool>) -> Option<crate::logic::OrderedMap<bool>> {
    if sf.is_empty() {
        None
    } else {
        Some(crate::logic::OrderedMap(
            sf.iter().map(|(k, v)| (k.clone(), *v)).collect(),
        ))
    }
}

pub fn to_input_state_block(block: &StateTransitionsBlock) -> crate::logic::InputStateTransitionsBlock {
    let map_creation = |ct: &CreationTransition| crate::logic::InputCreationEdge {
        to: ct.to.clone(),
        event: ct.event.clone(),
        guard: ct.guard.clone(),
        requires: to_input_requires(&ct.requires),
        set_flags: to_input_set_flags(&ct.set_flags),
        sync: ct.sync.clone(),
        decision_ref: ct.decision_ref.clone(),
        decision_outcome: ct.decision_outcome.clone(),
        allowed_roles: if ct.allowed_roles.is_empty() {
            None
        } else {
            Some(ct.allowed_roles.clone())
        },
        r#ref: ct.r#ref.clone(),
    };
    let map_trans = |tr: &StateTransition| crate::logic::InputTransitionEdge {
        from: tr.from.clone(),
        to: tr.to.clone(),
        event: tr.event.clone(),
        guard: tr.guard.clone(),
        requires: to_input_requires(&tr.requires),
        set_flags: to_input_set_flags(&tr.set_flags),
        sync: tr.sync.clone(),
        decision_ref: tr.decision_ref.clone(),
        decision_outcome: tr.decision_outcome.clone(),
        allowed_roles: if tr.allowed_roles.is_empty() {
            None
        } else {
            Some(tr.allowed_roles.clone())
        },
        r#ref: tr.r#ref.clone(),
    };
    let invariants: Vec<crate::logic::InputDeclaredInvariant> = block
        .invariants
        .iter()
        .map(|inv| {
            let forbid_cond = crate::model::StateCondition {
                states: inv.forbid_states.clone(),
                axes: inv.forbid_axes.clone(),
                flags: inv.forbid_flags.clone(),
            };
            crate::logic::InputDeclaredInvariant {
                id: inv.id.clone(),
                description: Some(inv.description.clone()),
                forbid: if forbid_cond.is_empty() {
                    None
                } else {
                    Some(to_input_condition(&forbid_cond))
                },
                precedence: inv
                    .precedence
                    .as_ref()
                    .map(|(t, r)| crate::logic::InputInvariantPrecedence {
                        target: to_input_condition(t),
                        requires: to_input_condition(r),
                    }),
                eventually: inv
                    .eventually
                    .as_ref()
                    .map(|(f, t)| crate::logic::InputInvariantEventually {
                        from: to_input_condition(f),
                        target: to_input_condition(t),
                    }),
                irreversible: inv.irreversible.as_ref().map(|(w, fa)| {
                    crate::logic::InputInvariantIrreversible {
                        when: to_input_condition(w),
                        forbid_after: fa.as_ref().map(to_input_condition),
                    }
                }),
            }
        })
        .collect();

    crate::logic::InputStateTransitionsBlock {
        id: block.id.clone(),
        title: block.title.clone(),
        mode: block.mode.clone(),
        initial: block.initial.clone(),
        terminal: if block.terminal.is_empty() {
            None
        } else {
            Some(block.terminal.clone())
        },
        states: if block.states.is_empty() {
            None
        } else {
            Some(
                block
                    .states
                    .iter()
                    .map(|s| crate::logic::InputStateItem {
                        name: s.clone(),
                        description: None,
                        attributes: None,
                    })
                    .collect(),
            )
        },
        creation_transitions: if block.creation_transitions.is_empty() {
            None
        } else {
            Some(block.creation_transitions.iter().map(map_creation).collect())
        },
        transitions: if block.transitions.is_empty() {
            None
        } else {
            Some(block.transitions.iter().map(map_trans).collect())
        },
        axes: if block.axes.is_empty() {
            None
        } else {
            Some(
                block
                    .axes
                    .iter()
                    .map(|ax| crate::logic::InputAxis {
                        id: ax.id.clone(),
                        title: ax.title.clone(),
                        description: None,
                        initial: ax.initial.clone(),
                        terminal: if ax.terminal.is_empty() {
                            None
                        } else {
                            Some(ax.terminal.clone())
                        },
                        states: if ax.states.is_empty() {
                            None
                        } else {
                            Some(
                                ax.states
                                    .iter()
                                    .map(|s| crate::logic::InputStateItem {
                                        name: s.clone(),
                                        description: None,
                                        attributes: None,
                                    })
                                    .collect(),
                            )
                        },
                        creation_transitions: if ax.creation_transitions.is_empty() {
                            None
                        } else {
                            Some(ax.creation_transitions.iter().map(map_creation).collect())
                        },
                        transitions: ax.transitions.iter().map(map_trans).collect(),
                    })
                    .collect(),
            )
        },
        flags: if block.flags.is_empty() {
            None
        } else {
            Some(
                block
                    .flags
                    .iter()
                    .map(|f| crate::logic::InputFlag {
                        id: f.id.clone(),
                        title: f.title.clone(),
                        default: f.default,
                        description: None,
                        set_when: None,
                        clear_when: None,
                        impact: None,
                    })
                    .collect(),
            )
        },
        invariants: if invariants.is_empty() {
            None
        } else {
            Some(invariants)
        },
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

    let input = to_input_state_block(block);
    let full = crate::logic::state_machine::analyze_state_machine_full(&input, &Default::default());

    let unreachable_transitions = if is_multi && !full.truncated {
        full.unreachable_transitions.into_iter().map(|t| t.key).collect()
    } else {
        Vec::new()
    };

    let invariant_violations = full
        .invariant_violations
        .into_iter()
        .map(|v| InvariantViolation {
            invariant_id: v.invariant_id,
            kind: v.kind.unwrap_or_else(|| "forbid".to_string()),
            snapshot: v.snapshot.0.into_iter().collect(),
            flags: BTreeMap::new(),
            trace: v
                .trace
                .into_iter()
                .map(|s| TraceStep {
                    axis_id: s.axis_id,
                    kind: s.kind,
                    from: s.from,
                    to: s.to,
                    event: s.event,
                })
                .collect(),
        })
        .collect();

    StateAnalysis {
        reachable_state_count: full.reachable_state_count,
        truncated: full.truncated,
        deadlocks,
        cycles_without_terminal,
        unreachable_transitions,
        invariant_violations,
    }
}
