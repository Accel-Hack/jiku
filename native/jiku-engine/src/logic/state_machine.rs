//! Full Layer 3 state-machine model, evaluation, BFS model checker, invariants,
//! `set_flags`/`sync` atomic transitions, and behavioral diff — matching `src/specs/logic.ts`.

use crate::logic::{
    InputCreationEdge, InputStateItem, InputStateTransitionsBlock, InputTransitionEdge,
    InputTransitionRequires, OrderedMap,
};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet, VecDeque};

const DEFAULT_MAX_STATE_EXPLORATION: usize = 2048;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateMachineTransitionEdge {
    pub from: Option<String>,
    pub to: String,
    pub event: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub guard: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub requires: Option<InputTransitionRequires>,
    #[serde(rename = "setFlags", skip_serializing_if = "Option::is_none")]
    pub set_flags: Option<OrderedMap<bool>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sync: Option<String>,
    #[serde(rename = "decisionRef", skip_serializing_if = "Option::is_none")]
    pub decision_ref: Option<String>,
    #[serde(rename = "decisionOutcome", skip_serializing_if = "Option::is_none")]
    pub decision_outcome: Option<String>,
    #[serde(rename = "allowedRoles", skip_serializing_if = "Option::is_none")]
    pub allowed_roles: Option<Vec<String>>,
    #[serde(rename = "ref", skip_serializing_if = "Option::is_none")]
    pub r#ref: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateMachineStateItem {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub attributes: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateMachineAxisModel {
    pub id: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub initial: Option<String>,
    pub terminal: Vec<String>,
    pub states: Vec<StateMachineStateItem>,
    pub creations: Vec<StateMachineTransitionEdge>,
    pub transitions: Vec<StateMachineTransitionEdge>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateMachineFlagModel {
    pub id: String,
    pub label: String,
    #[serde(rename = "defaultValue")]
    pub default_value: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(rename = "setWhen", skip_serializing_if = "Option::is_none")]
    pub set_when: Option<String>,
    #[serde(rename = "clearWhen", skip_serializing_if = "Option::is_none")]
    pub clear_when: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub impact: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateMachineModel {
    #[serde(rename = "multiAxis")]
    pub multi_axis: bool,
    pub axes: Vec<StateMachineAxisModel>,
    pub flags: Vec<StateMachineFlagModel>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateMachineSnapshot {
    #[serde(rename = "currentByAxis")]
    pub current_by_axis: OrderedMap<Option<String>>,
    pub flags: OrderedMap<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateTransitionAction {
    #[serde(rename = "axisId")]
    pub axis_id: String,
    #[serde(rename = "axisTitle")]
    pub axis_title: String,
    pub kind: String,
    pub from: Option<String>,
    pub to: String,
    pub event: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub guard: Option<String>,
    #[serde(rename = "setFlags", skip_serializing_if = "Option::is_none")]
    pub set_flags: Option<OrderedMap<bool>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sync: Option<String>,
    #[serde(rename = "ref", skip_serializing_if = "Option::is_none")]
    pub r#ref: Option<String>,
    pub allowed: bool,
    #[serde(rename = "blockedReasons")]
    pub blocked_reasons: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateMachineAxisEvaluation {
    pub id: String,
    pub title: String,
    pub current: Option<String>,
    #[serde(rename = "isTerminal")]
    pub is_terminal: bool,
    pub actions: Vec<StateTransitionAction>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateMachineEvaluation {
    pub axes: Vec<StateMachineAxisEvaluation>,
    #[serde(rename = "allowedCount")]
    pub allowed_count: usize,
    #[serde(rename = "blockedCount")]
    pub blocked_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ApplyStateTransitionResult {
    pub applied: bool,
    pub next: StateMachineSnapshot,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub action: Option<StateTransitionAction>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct StateMachineInvariantForbid {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub axes: Option<OrderedMap<Vec<Option<String>>>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub flags: Option<OrderedMap<bool>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateMachineInvariantPrecedence {
    pub target: StateMachineInvariantForbid,
    pub requires: StateMachineInvariantForbid,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateMachineInvariantEventually {
    pub from: StateMachineInvariantForbid,
    pub target: StateMachineInvariantForbid,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateMachineInvariantIrreversible {
    pub when: StateMachineInvariantForbid,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub forbid_after: Option<StateMachineInvariantForbid>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateMachineInvariant {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub forbid: Option<StateMachineInvariantForbid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub precedence: Option<StateMachineInvariantPrecedence>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub eventually: Option<StateMachineInvariantEventually>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub irreversible: Option<StateMachineInvariantIrreversible>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct StateMachineTraceStep {
    #[serde(rename = "axisId")]
    pub axis_id: String,
    pub kind: String,
    pub from: Option<String>,
    pub to: String,
    pub event: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sync: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct StateMachineTransitionKey {
    pub key: String,
    #[serde(rename = "axisId")]
    pub axis_id: String,
    pub kind: String,
    pub from: Option<String>,
    pub to: String,
    pub event: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateMachineInvariantViolation {
    #[serde(rename = "invariantId")]
    pub invariant_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    pub snapshot: OrderedMap<Option<String>>,
    pub trace: Vec<StateMachineTraceStep>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateMachineDeadlockWitness {
    pub snapshot: OrderedMap<Option<String>>,
    pub trace: Vec<StateMachineTraceStep>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct StateMachineAnalysisOptions {
    #[serde(rename = "maxStates", default)]
    pub max_states: Option<f64>,
    #[serde(rename = "fixedFlags", default)]
    pub fixed_flags: Option<OrderedMap<bool>>,
    #[serde(default)]
    pub invariants: Option<Vec<StateMachineInvariant>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateMachineAnalysis {
    #[serde(rename = "reachableStateCount")]
    pub reachable_state_count: usize,
    pub truncated: bool,
    #[serde(rename = "reachableByAxis")]
    pub reachable_by_axis: OrderedMap<Vec<String>>,
    #[serde(rename = "unreachableByAxis")]
    pub unreachable_by_axis: OrderedMap<Vec<String>>,
    #[serde(rename = "reachableTransitions")]
    pub reachable_transitions: Vec<StateMachineTransitionKey>,
    #[serde(rename = "unreachableTransitions")]
    pub unreachable_transitions: Vec<StateMachineTransitionKey>,
    #[serde(rename = "deadlockSnapshots")]
    pub deadlock_snapshots: Vec<OrderedMap<Option<String>>>,
    #[serde(rename = "deadlockTraces")]
    pub deadlock_traces: Vec<StateMachineDeadlockWitness>,
    #[serde(rename = "invariantViolations")]
    pub invariant_violations: Vec<StateMachineInvariantViolation>,
    #[serde(rename = "coveringTraces")]
    pub covering_traces: OrderedMap<Vec<StateMachineTraceStep>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateMachineNegativeCase {
    pub snapshot: StateMachineSnapshot,
    #[serde(rename = "axisId")]
    pub axis_id: String,
    pub kind: String,
    pub from: Option<String>,
    pub to: String,
    pub event: String,
    #[serde(rename = "blockedReasons")]
    pub blocked_reasons: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateMachineBehaviorDiff {
    #[serde(rename = "blockId")]
    pub block_id: String,
    #[serde(rename = "blockTitle")]
    pub block_title: String,
    pub truncated: bool,
    #[serde(rename = "addedReachableStates")]
    pub added_reachable_states: OrderedMap<Vec<String>>,
    #[serde(rename = "removedReachableStates")]
    pub removed_reachable_states: OrderedMap<Vec<String>>,
    #[serde(rename = "addedTransitions")]
    pub added_transitions: Vec<StateMachineTransitionKey>,
    #[serde(rename = "removedTransitions")]
    pub removed_transitions: Vec<StateMachineTransitionKey>,
    #[serde(rename = "newlyUnreachableTransitions")]
    pub newly_unreachable_transitions: Vec<StateMachineTransitionKey>,
    #[serde(rename = "resolvedUnreachableTransitions")]
    pub resolved_unreachable_transitions: Vec<StateMachineTransitionKey>,
    #[serde(rename = "newlyDeadlocked")]
    pub newly_deadlocked: Vec<OrderedMap<Option<String>>>,
    #[serde(rename = "resolvedDeadlocks")]
    pub resolved_deadlocks: Vec<OrderedMap<Option<String>>>,
    #[serde(rename = "newlyViolatedInvariants")]
    pub newly_violated_invariants: Vec<StateMachineInvariantViolation>,
    #[serde(rename = "resolvedInvariantViolations")]
    pub resolved_invariant_violations: Vec<StateMachineInvariantViolation>,
}

pub struct ExploredStateMachine {
    pub analysis: StateMachineAnalysis,
    pub initial_snapshot: StateMachineSnapshot,
    pub negative_cases: Vec<StateMachineNegativeCase>,
}

fn collect_axis_states(
    initial: Option<&str>,
    terminal: &[String],
    states: &[InputStateItem],
    creations: &[InputCreationEdge],
    transitions: &[InputTransitionEdge],
) -> Vec<StateMachineStateItem> {
    let mut by_name: OrderedMap<StateMachineStateItem> = OrderedMap::new();
    for s in states {
        by_name.insert(
            s.name.clone(),
            StateMachineStateItem {
                name: s.name.clone(),
                description: s.description.clone(),
                attributes: s.attributes.clone(),
            },
        );
    }
    let mut add = |name: Option<&str>| {
        if let Some(n) = name
            && !n.is_empty()
            && !by_name.contains_key(n)
        {
            by_name.insert(
                n.to_owned(),
                StateMachineStateItem {
                    name: n.to_owned(),
                    description: None,
                    attributes: None,
                },
            );
        }
    };
    add(initial);
    for c in creations {
        add(Some(&c.to));
    }
    for t in transitions {
        add(Some(&t.from));
        add(Some(&t.to));
    }
    for term in terminal {
        add(Some(term));
    }
    by_name.0.into_iter().map(|(_, v)| v).collect()
}

pub fn build_state_machine_model(block: &InputStateTransitionsBlock) -> StateMachineModel {
    let flags: Vec<StateMachineFlagModel> = block
        .flags
        .as_deref()
        .unwrap_or(&[])
        .iter()
        .map(|f| StateMachineFlagModel {
            id: f.id.clone(),
            label: f.title.clone(),
            default_value: f.default.unwrap_or(false),
            description: f.description.clone(),
            set_when: f.set_when.clone(),
            clear_when: f.clear_when.clone(),
            impact: f.impact.clone(),
        })
        .collect();

    if block.mode == "multi" {
        let axes = block
            .axes
            .as_deref()
            .unwrap_or(&[])
            .iter()
            .map(|axis| {
                let creations_in = axis.creation_transitions.as_deref().unwrap_or(&[]);
                let terminal = axis.terminal.clone().unwrap_or_default();
                let states = collect_axis_states(
                    axis.initial.as_deref(),
                    &terminal,
                    axis.states.as_deref().unwrap_or(&[]),
                    creations_in,
                    &axis.transitions,
                );
                let initial = axis.initial.clone().or_else(|| {
                    if !creations_in.is_empty() {
                        None
                    } else {
                        states.first().map(|s| s.name.clone())
                    }
                });
                StateMachineAxisModel {
                    id: axis.id.clone(),
                    title: axis.title.clone(),
                    description: axis.description.clone(),
                    initial,
                    terminal,
                    states,
                    creations: creations_in
                        .iter()
                        .map(|c| StateMachineTransitionEdge {
                            from: None,
                            to: c.to.clone(),
                            event: c.event.clone(),
                            guard: c.guard.clone(),
                            requires: c.requires.clone(),
                            set_flags: c.set_flags.clone(),
                            sync: c.sync.clone(),
                            decision_ref: c.decision_ref.clone(),
                            decision_outcome: c.decision_outcome.clone(),
                            allowed_roles: c.allowed_roles.clone(),
                            r#ref: c.r#ref.clone(),
                        })
                        .collect(),
                    transitions: axis
                        .transitions
                        .iter()
                        .map(|t| StateMachineTransitionEdge {
                            from: Some(t.from.clone()),
                            to: t.to.clone(),
                            event: t.event.clone(),
                            guard: t.guard.clone(),
                            requires: t.requires.clone(),
                            set_flags: t.set_flags.clone(),
                            sync: t.sync.clone(),
                            decision_ref: t.decision_ref.clone(),
                            decision_outcome: t.decision_outcome.clone(),
                            allowed_roles: t.allowed_roles.clone(),
                            r#ref: t.r#ref.clone(),
                        })
                        .collect(),
                }
            })
            .collect();
        return StateMachineModel {
            multi_axis: true,
            axes,
            flags,
        };
    }

    let creations_in = block.creation_transitions.as_deref().unwrap_or(&[]);
    let transitions_in = block.transitions.as_deref().unwrap_or(&[]);
    let terminal = block.terminal.clone().unwrap_or_default();
    let states = collect_axis_states(
        block.initial.as_deref(),
        &terminal,
        block.states.as_deref().unwrap_or(&[]),
        creations_in,
        transitions_in,
    );
    let initial = block.initial.clone().or_else(|| {
        if !creations_in.is_empty() {
            None
        } else {
            states.first().map(|s| s.name.clone())
        }
    });
    StateMachineModel {
        multi_axis: false,
        axes: vec![StateMachineAxisModel {
            id: "main".to_owned(),
            title: block.title.clone(),
            description: None,
            initial,
            terminal,
            states,
            creations: creations_in
                .iter()
                .map(|c| StateMachineTransitionEdge {
                    from: None,
                    to: c.to.clone(),
                    event: c.event.clone(),
                    guard: c.guard.clone(),
                    requires: c.requires.clone(),
                    set_flags: c.set_flags.clone(),
                    sync: None,
                    decision_ref: c.decision_ref.clone(),
                    decision_outcome: c.decision_outcome.clone(),
                    allowed_roles: c.allowed_roles.clone(),
                    r#ref: c.r#ref.clone(),
                })
                .collect(),
            transitions: transitions_in
                .iter()
                .map(|t| StateMachineTransitionEdge {
                    from: Some(t.from.clone()),
                    to: t.to.clone(),
                    event: t.event.clone(),
                    guard: t.guard.clone(),
                    requires: t.requires.clone(),
                    set_flags: t.set_flags.clone(),
                    sync: None,
                    decision_ref: t.decision_ref.clone(),
                    decision_outcome: t.decision_outcome.clone(),
                    allowed_roles: t.allowed_roles.clone(),
                    r#ref: t.r#ref.clone(),
                })
                .collect(),
        }],
        flags,
    }
}

pub fn initial_state_machine_snapshot(block: &InputStateTransitionsBlock) -> StateMachineSnapshot {
    let model = build_state_machine_model(block);
    let mut current_by_axis = OrderedMap::new();
    for axis in &model.axes {
        current_by_axis.insert(axis.id.clone(), axis.initial.clone());
    }
    let mut flags = OrderedMap::new();
    for flag in &model.flags {
        flags.insert(flag.id.clone(), flag.default_value);
    }
    StateMachineSnapshot {
        current_by_axis,
        flags,
    }
}

fn check_requires(
    requires: Option<&InputTransitionRequires>,
    snapshot: &StateMachineSnapshot,
    axis_title_by_id: &HashMap<&str, &str>,
    flag_label_by_id: &HashMap<&str, &str>,
) -> Vec<String> {
    let Some(req) = requires else {
        return Vec::new();
    };
    let mut reasons = Vec::new();
    if let Some(axes) = &req.axes {
        for (axis_id, expected_states) in axes.iter() {
            let actual = snapshot
                .current_by_axis
                .get(axis_id)
                .and_then(|o| o.as_deref());
            if actual.is_none() || !expected_states.iter().any(|s| Some(s.as_str()) == actual) {
                let title = axis_title_by_id
                    .get(axis_id.as_str())
                    .copied()
                    .unwrap_or(axis_id.as_str());
                reasons.push(format!(
                    "軸「{title}」が「{}」である必要があります（現在: {}）",
                    expected_states.join(" / "),
                    actual.unwrap_or("未作成")
                ));
            }
        }
    }
    if let Some(flags) = &req.flags {
        for &(ref flag_id, expected) in flags.iter() {
            let actual = snapshot.flags.get(flag_id).copied().unwrap_or(false);
            if actual != expected {
                let label = flag_label_by_id
                    .get(flag_id.as_str())
                    .copied()
                    .unwrap_or(flag_id.as_str());
                reasons.push(format!(
                    "フラグ「{label}」が {} である必要があります（現在: {}）",
                    if expected { "ON" } else { "OFF" },
                    if actual { "ON" } else { "OFF" }
                ));
            }
        }
    }
    reasons
}

pub fn evaluate_state_machine(
    block: &InputStateTransitionsBlock,
    snapshot: &StateMachineSnapshot,
) -> StateMachineEvaluation {
    let model = build_state_machine_model(block);
    let axis_title_by_id: HashMap<&str, &str> = model
        .axes
        .iter()
        .map(|a| (a.id.as_str(), a.title.as_str()))
        .collect();
    let flag_label_by_id: HashMap<&str, &str> = model
        .flags
        .iter()
        .map(|f| (f.id.as_str(), f.label.as_str()))
        .collect();

    let mut allowed_count = 0usize;
    let mut blocked_count = 0usize;
    let mut axes_out = Vec::with_capacity(model.axes.len());

    for axis in &model.axes {
        let current = snapshot.current_by_axis.get(&axis.id).cloned().flatten();
        let is_terminal = current
            .as_deref()
            .is_some_and(|c| axis.terminal.iter().any(|t| t == c));

        let candidates: Vec<(&str, &StateMachineTransitionEdge)> = match current.as_deref() {
            None => axis.creations.iter().map(|e| ("create", e)).collect(),
            Some(cur) => axis
                .transitions
                .iter()
                .filter(|e| e.from.as_deref() == Some(cur))
                .map(|e| ("transition", e))
                .collect(),
        };

        let mut actions = Vec::with_capacity(candidates.len());
        for (kind, edge) in candidates {
            let blocked_reasons = check_requires(
                edge.requires.as_ref(),
                snapshot,
                &axis_title_by_id,
                &flag_label_by_id,
            );
            let allowed = blocked_reasons.is_empty();
            if allowed {
                allowed_count += 1;
            } else {
                blocked_count += 1;
            }
            actions.push(StateTransitionAction {
                axis_id: axis.id.clone(),
                axis_title: axis.title.clone(),
                kind: kind.to_owned(),
                from: edge.from.clone(),
                to: edge.to.clone(),
                event: edge.event.clone(),
                guard: edge.guard.clone(),
                set_flags: edge.set_flags.clone(),
                sync: edge.sync.clone(),
                r#ref: edge.r#ref.clone(),
                allowed,
                blocked_reasons,
            });
        }

        axes_out.push(StateMachineAxisEvaluation {
            id: axis.id.clone(),
            title: axis.title.clone(),
            current,
            is_terminal,
            actions,
        });
    }

    StateMachineEvaluation {
        axes: axes_out,
        allowed_count,
        blocked_count,
    }
}

pub fn apply_state_transition(
    block: &InputStateTransitionsBlock,
    snapshot: &StateMachineSnapshot,
    axis_id: &str,
    event: &str,
    to: Option<&str>,
) -> ApplyStateTransitionResult {
    let evaluation = evaluate_state_machine(block, snapshot);
    let Some(axis_eval) = evaluation.axes.iter().find(|a| a.id == axis_id) else {
        return ApplyStateTransitionResult {
            applied: false,
            next: snapshot.clone(),
            action: None,
            reason: Some(format!("指定された状態軸「{axis_id}」が見つかりません。")),
        };
    };
    let Some(action) = axis_eval
        .actions
        .iter()
        .find(|a| a.event == event && to.is_none_or(|t| a.to == t))
        .cloned()
    else {
        return ApplyStateTransitionResult {
            applied: false,
            next: snapshot.clone(),
            action: None,
            reason: Some(format!(
                "現在の状態（{}）から「{event}」は実行できません。",
                axis_eval.current.as_deref().unwrap_or("未作成")
            )),
        };
    };
    if !action.allowed {
        return ApplyStateTransitionResult {
            applied: false,
            next: snapshot.clone(),
            reason: Some(action.blocked_reasons.join(" / ")),
            action: Some(action),
        };
    }

    let mut next_by_axis = snapshot.current_by_axis.clone();
    next_by_axis.insert(axis_id.to_owned(), Some(action.to.clone()));
    let mut next_flags = snapshot.flags.clone();
    if let Some(sf) = &action.set_flags {
        for &(ref k, v) in sf.iter() {
            next_flags.insert(k.clone(), v);
        }
    }

    if let Some(sync_tag) = action.sync.as_deref() {
        let model = build_state_machine_model(block);
        let participating: Vec<&StateMachineAxisModel> = model
            .axes
            .iter()
            .filter(|a| {
                a.id != axis_id
                    && (a.creations.iter().any(|e| e.sync.as_deref() == Some(sync_tag))
                        || a.transitions
                            .iter()
                            .any(|e| e.sync.as_deref() == Some(sync_tag)))
            })
            .collect();
        for partner_axis in participating {
            let partner_eval = evaluation.axes.iter().find(|a| a.id == partner_axis.id);
            let partner_action = partner_eval.and_then(|pe| {
                pe.actions
                    .iter()
                    .find(|a| a.sync.as_deref() == Some(sync_tag) && a.allowed)
            });
            let Some(pa) = partner_action else {
                let reason = format!(
                    "同期遷移「{sync_tag}」に必要な軸「{}」の遷移が実行できません。",
                    partner_axis.title
                );
                return ApplyStateTransitionResult {
                    applied: false,
                    next: snapshot.clone(),
                    action: Some(action),
                    reason: Some(reason),
                };
            };
            next_by_axis.insert(partner_axis.id.clone(), Some(pa.to.clone()));
            if let Some(sf) = &pa.set_flags {
                for &(ref k, v) in sf.iter() {
                    next_flags.insert(k.clone(), v);
                }
            }
        }
    }

    ApplyStateTransitionResult {
        applied: true,
        action: Some(action),
        next: StateMachineSnapshot {
            current_by_axis: next_by_axis,
            flags: next_flags,
        },
        reason: None,
    }
}

pub fn format_state_transition_key(
    axis_id: &str,
    from: Option<&str>,
    to: &str,
    event: &str,
) -> String {
    format!("{axis_id}:{}->{to}:{event}", from.unwrap_or("*"))
}

fn lower_input_condition(cond: &crate::logic::InputInvariantForbid) -> StateMachineInvariantForbid {
    let mut axes: OrderedMap<Vec<Option<String>>> = OrderedMap::new();
    if let Some(ax_map) = &cond.axes {
        for (ax_id, states) in ax_map.iter() {
            axes.insert(
                ax_id.clone(),
                states.iter().map(|s| Some(s.clone())).collect(),
            );
        }
    }
    if let Some(states) = &cond.states {
        axes.insert(
            "main".to_owned(),
            states.iter().map(|s| Some(s.clone())).collect(),
        );
    }
    StateMachineInvariantForbid {
        axes: if axes.is_empty() { None } else { Some(axes) },
        flags: cond.flags.clone(),
    }
}

pub fn declared_state_machine_invariants(
    block: &InputStateTransitionsBlock,
) -> Vec<StateMachineInvariant> {
    let Some(invs) = &block.invariants else {
        return Vec::new();
    };
    invs.iter()
        .map(|inv| StateMachineInvariant {
            id: inv.id.clone(),
            description: inv.description.clone(),
            forbid: inv.forbid.as_ref().map(lower_input_condition),
            precedence: inv.precedence.as_ref().map(|p| StateMachineInvariantPrecedence {
                target: lower_input_condition(&p.target),
                requires: lower_input_condition(&p.requires),
            }),
            eventually: inv.eventually.as_ref().map(|e| StateMachineInvariantEventually {
                from: lower_input_condition(&e.from),
                target: lower_input_condition(&e.target),
            }),
            irreversible: inv.irreversible.as_ref().map(|ir| StateMachineInvariantIrreversible {
                when: lower_input_condition(&ir.when),
                forbid_after: ir.forbid_after.as_ref().map(lower_input_condition),
            }),
        })
        .collect()
}

fn merge_invariants(
    declared: Vec<StateMachineInvariant>,
    supplied: Option<&[StateMachineInvariant]>,
) -> Vec<StateMachineInvariant> {
    let Some(sup) = supplied else {
        return declared;
    };
    if sup.is_empty() {
        return declared;
    }
    if declared.is_empty() {
        return sup.to_vec();
    }
    let mut by_id: OrderedMap<StateMachineInvariant> = OrderedMap::new();
    for inv in declared {
        by_id.insert(inv.id.clone(), inv);
    }
    for inv in sup {
        by_id.insert(inv.id.clone(), inv.clone());
    }
    by_id.0.into_iter().map(|(_, v)| v).collect()
}

fn encode_composite_axes(
    axes: &[StateMachineAxisModel],
    current_by_axis: &OrderedMap<Option<String>>,
) -> String {
    let mut out = String::new();
    for (i, axis) in axes.iter().enumerate() {
        if i > 0 {
            out.push('\0');
        }
        match current_by_axis.get(&axis.id).and_then(|o| o.as_deref()) {
            Some(v) => out.push_str(v),
            None => out.push_str("\x01NULL"),
        }
    }
    out
}

fn encode_composite_state(
    axes: &[StateMachineAxisModel],
    current_by_axis: &OrderedMap<Option<String>>,
    dynamic_flag_ids: &[String],
    flags: &OrderedMap<bool>,
) -> String {
    let mut out = encode_composite_axes(axes, current_by_axis);
    if !dynamic_flag_ids.is_empty() {
        out.push('\x02');
        for id in dynamic_flag_ids {
            out.push(if flags.get(id).copied().unwrap_or(false) {
                '1'
            } else {
                '0'
            });
        }
    }
    out
}

fn requires_satisfied(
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

fn matches_forbidden_invariant(
    inv: &StateMachineInvariant,
    current_by_axis: &OrderedMap<Option<String>>,
    fixed_flags: Option<&OrderedMap<bool>>,
    dynamic_flags: Option<&OrderedMap<bool>>,
) -> bool {
    let Some(forbid) = &inv.forbid else {
        return false;
    };
    crate::logic::symbolic_state::matches_condition_explicit(
        forbid,
        current_by_axis,
        fixed_flags,
        dynamic_flags,
    )
}

#[derive(Clone)]
struct SyncEdgeCandidate<'a> {
    axis_id: &'a str,
    kind: &'a str,
    edge: &'a StateMachineTransitionEdge,
    t_key: String,
}

fn expand_sync_combinations<'a>(
    per_axis: &[Vec<SyncEdgeCandidate<'a>>],
    max_combos: usize,
) -> Vec<Vec<SyncEdgeCandidate<'a>>> {
    fn walk<'a>(
        per_axis: &[Vec<SyncEdgeCandidate<'a>>],
        idx: usize,
        max_combos: usize,
        acc: &mut Vec<SyncEdgeCandidate<'a>>,
        out: &mut Vec<Vec<SyncEdgeCandidate<'a>>>,
    ) {
        if out.len() >= max_combos {
            return;
        }
        if idx == per_axis.len() {
            out.push(acc.clone());
            return;
        }
        for cand in &per_axis[idx] {
            acc.push(cand.clone());
            walk(per_axis, idx + 1, max_combos, acc, out);
            acc.pop();
        }
    }
    let mut out = Vec::new();
    let mut acc = Vec::new();
    walk(per_axis, 0, max_combos, &mut acc, &mut out);
    out
}

struct BfsNode {
    axes: OrderedMap<Option<String>>,
    flags: OrderedMap<bool>,
    trace: Vec<StateMachineTraceStep>,
}

pub fn explore_state_machine(
    block: &InputStateTransitionsBlock,
    options: &StateMachineAnalysisOptions,
    collect_negative_cases: bool,
) -> ExploredStateMachine {
    let model = build_state_machine_model(block);
    let max_states = options
        .max_states
        .map(|n| (n.floor() as isize).max(1) as usize)
        .unwrap_or(DEFAULT_MAX_STATE_EXPLORATION);
    let fixed_flags = options.fixed_flags.as_ref();
    let invariants = merge_invariants(
        declared_state_machine_invariants(block),
        options.invariants.as_deref(),
    );
    let axis_title_by_id: HashMap<&str, &str> = model
        .axes
        .iter()
        .map(|a| (a.id.as_str(), a.title.as_str()))
        .collect();
    let flag_label_by_id: HashMap<&str, &str> = model
        .flags
        .iter()
        .map(|f| (f.id.as_str(), f.label.as_str()))
        .collect();

    let mut all_transitions: Vec<StateMachineTransitionKey> = Vec::new();
    let mut seen_transition_keys: HashSet<String> = HashSet::new();
    let mut mutated_flag_set: HashSet<String> = HashSet::new();
    let mut sync_axes_by_tag: OrderedMap<Vec<String>> = OrderedMap::new();

    let mut register_edge_meta = |axis_id: &str, edge: &StateMachineTransitionEdge| {
        if let Some(sf) = &edge.set_flags {
            for (f_id, _) in sf.iter() {
                if !fixed_flags.is_some_and(|ff| ff.contains_key(f_id)) {
                    mutated_flag_set.insert(f_id.clone());
                }
            }
        }
        if let Some(tag) = &edge.sync {
            let mut list = sync_axes_by_tag.get(tag).cloned().unwrap_or_default();
            if !list.iter().any(|x| x == axis_id) {
                list.push(axis_id.to_owned());
                sync_axes_by_tag.insert(tag.clone(), list);
            }
        }
    };

    for axis in &model.axes {
        for edge in &axis.creations {
            register_edge_meta(&axis.id, edge);
            let key = format_state_transition_key(&axis.id, None, &edge.to, &edge.event);
            if seen_transition_keys.insert(key.clone()) {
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
            register_edge_meta(&axis.id, edge);
            let key = format_state_transition_key(
                &axis.id,
                edge.from.as_deref(),
                &edge.to,
                &edge.event,
            );
            if seen_transition_keys.insert(key.clone()) {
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

    let mut dynamic_flag_ids: Vec<String> = mutated_flag_set.into_iter().collect();
    dynamic_flag_ids.sort();
    let dynamic_flag_set: HashSet<&str> = dynamic_flag_ids.iter().map(String::as_str).collect();

    let mut initial_axes: OrderedMap<Option<String>> = OrderedMap::new();
    for axis in &model.axes {
        let init_val = if !axis.creations.is_empty() {
            None
        } else {
            axis.initial.clone()
        };
        initial_axes.insert(axis.id.clone(), init_val);
    }
    let mut base_flags: OrderedMap<bool> = OrderedMap::new();
    for flag in &model.flags {
        base_flags.insert(flag.id.clone(), flag.default_value);
    }
    if let Some(ff) = fixed_flags {
        for &(ref flag_id, val) in ff.iter() {
            base_flags.insert(flag_id.clone(), val);
        }
    }
    let initial_snapshot = StateMachineSnapshot {
        current_by_axis: initial_axes.clone(),
        flags: base_flags.clone(),
    };

    let extract_dynamic_flags = |flags: &OrderedMap<bool>| -> Option<OrderedMap<bool>> {
        if dynamic_flag_ids.is_empty() {
            return None;
        }
        let mut out = OrderedMap::new();
        for f_id in &dynamic_flag_ids {
            out.insert(f_id.clone(), flags.get(f_id).copied().unwrap_or(false));
        }
        Some(out)
    };

    let apply_edge_flags =
        |flags: &OrderedMap<bool>, set_flags: Option<&OrderedMap<bool>>| -> OrderedMap<bool> {
            let mut next = flags.clone();
            if let Some(sf) = set_flags
                && !dynamic_flag_ids.is_empty()
            {
                for &(ref f_id, val) in sf.iter() {
                    if dynamic_flag_set.contains(f_id.as_str()) {
                        next.insert(f_id.clone(), val);
                    }
                }
            }
            next
        };

    let mut visited: HashSet<String> = HashSet::new();
    visited.insert(encode_composite_state(
        &model.axes,
        &initial_axes,
        &dynamic_flag_ids,
        &base_flags,
    ));
    let mut queue: VecDeque<BfsNode> = VecDeque::new();
    queue.push_back(BfsNode {
        axes: initial_axes.clone(),
        flags: base_flags.clone(),
        trace: Vec::new(),
    });

    let mut reachable_sets: HashMap<&str, HashSet<String>> = model
        .axes
        .iter()
        .map(|a| (a.id.as_str(), HashSet::new()))
        .collect();
    let mut fired_keys: HashSet<String> = HashSet::new();
    let mut covering_traces: OrderedMap<Vec<StateMachineTraceStep>> = OrderedMap::new();
    let mut deadlock_snapshots: Vec<OrderedMap<Option<String>>> = Vec::new();
    let mut deadlock_traces: Vec<StateMachineDeadlockWitness> = Vec::new();
    let mut invariant_violations: Vec<StateMachineInvariantViolation> = Vec::new();
    let mut violated_invariant_ids: HashSet<String> = HashSet::new();
    let mut negative_cases: Vec<StateMachineNegativeCase> = Vec::new();
    let mut seen_negative_keys: HashSet<String> = HashSet::new();
    let has_any_terminal_axis = model.axes.iter().any(|a| !a.terminal.is_empty());
    let mut truncated = false;

    while let Some(current) = queue.pop_front() {
        let current_dynamic_flags = extract_dynamic_flags(&current.flags);

        for axis in &model.axes {
            if let Some(Some(val)) = current.axes.get(&axis.id) {
                if let Some(set) = reachable_sets.get_mut(axis.id.as_str()) {
                    set.insert(val.clone());
                }
            }
        }

        for inv in &invariants {
            if violated_invariant_ids.contains(&inv.id) {
                continue;
            }
            if matches_forbidden_invariant(
                inv,
                &current.axes,
                fixed_flags,
                current_dynamic_flags.as_ref(),
            ) {
                violated_invariant_ids.insert(inv.id.clone());
                invariant_violations.push(StateMachineInvariantViolation {
                    invariant_id: inv.id.clone(),
                    description: inv.description.clone(),
                    kind: None,
                    snapshot: current.axes.clone(),
                    trace: current.trace.clone(),
                });
            }
        }

        let mut exit_count = 0usize;
        let mut sync_buckets: HashMap<&str, HashMap<&str, Vec<SyncEdgeCandidate<'_>>>> =
            HashMap::new();

        for axis in &model.axes {
            let current_state = current.axes.get(&axis.id).and_then(|o| o.as_deref());
            let candidates: Vec<(&str, &StateMachineTransitionEdge)> = match current_state {
                None => axis.creations.iter().map(|e| ("create", e)).collect(),
                Some(cur) => axis
                    .transitions
                    .iter()
                    .filter(|e| e.from.as_deref() == Some(cur))
                    .map(|e| ("transition", e))
                    .collect(),
            };

            for (kind, edge) in candidates {
                let t_key = format_state_transition_key(
                    &axis.id,
                    edge.from.as_deref(),
                    &edge.to,
                    &edge.event,
                );
                if collect_negative_cases
                    && !seen_negative_keys.contains(&t_key)
                    && edge.requires.is_some()
                {
                    let snap = StateMachineSnapshot {
                        current_by_axis: current.axes.clone(),
                        flags: current.flags.clone(),
                    };
                    let blocked_reasons = check_requires(
                        edge.requires.as_ref(),
                        &snap,
                        &axis_title_by_id,
                        &flag_label_by_id,
                    );
                    if !blocked_reasons.is_empty() {
                        seen_negative_keys.insert(t_key.clone());
                        negative_cases.push(StateMachineNegativeCase {
                            snapshot: snap,
                            axis_id: axis.id.clone(),
                            kind: kind.to_owned(),
                            from: edge.from.clone(),
                            to: edge.to.clone(),
                            event: edge.event.clone(),
                            blocked_reasons,
                        });
                    }
                }
                if !requires_satisfied(
                    edge.requires.as_ref(),
                    &current.axes,
                    fixed_flags,
                    current_dynamic_flags.as_ref(),
                ) {
                    continue;
                }
                if let Some(sync_tag) = edge.sync.as_deref()
                    && sync_axes_by_tag.get(sync_tag).is_some_and(|v| v.len() > 1)
                {
                    sync_buckets
                        .entry(sync_tag)
                        .or_default()
                        .entry(axis.id.as_str())
                        .or_default()
                        .push(SyncEdgeCandidate {
                            axis_id: axis.id.as_str(),
                            kind,
                            edge,
                            t_key,
                        });
                    continue;
                }
                exit_count += 1;
                let step = StateMachineTraceStep {
                    axis_id: axis.id.clone(),
                    kind: kind.to_owned(),
                    from: edge.from.clone(),
                    to: edge.to.clone(),
                    event: edge.event.clone(),
                    sync: edge.sync.clone(),
                };
                let mut next_trace = current.trace.clone();
                next_trace.push(step);
                if fired_keys.insert(t_key.clone()) {
                    covering_traces.insert(t_key, next_trace.clone());
                }
                let mut next_axes = current.axes.clone();
                next_axes.insert(axis.id.clone(), Some(edge.to.clone()));
                let next_flags = apply_edge_flags(&current.flags, edge.set_flags.as_ref());
                let encoded =
                    encode_composite_state(&model.axes, &next_axes, &dynamic_flag_ids, &next_flags);
                if !visited.contains(&encoded) {
                    if visited.len() >= max_states {
                        truncated = true;
                    } else {
                        visited.insert(encoded);
                        queue.push_back(BfsNode {
                            axes: next_axes,
                            flags: next_flags,
                            trace: next_trace,
                        });
                    }
                }
            }
        }

        // Fire atomic multi-axis synchronized transitions (`sync` tag shared across axes).
        for (tag, required_axes) in sync_axes_by_tag.iter() {
            if required_axes.len() <= 1 {
                continue;
            }
            let Some(by_axis) = sync_buckets.get(tag.as_str()) else {
                continue;
            };
            if !required_axes
                .iter()
                .all(|a_id| by_axis.get(a_id.as_str()).is_some_and(|v| !v.is_empty()))
            {
                continue;
            }
            let per_axis: Vec<Vec<SyncEdgeCandidate<'_>>> = required_axes
                .iter()
                .map(|a_id| by_axis.get(a_id.as_str()).unwrap().clone())
                .collect();
            for combo in expand_sync_combinations(&per_axis, 32) {
                exit_count += 1;
                let mut next_axes = current.axes.clone();
                let mut next_flags = current.flags.clone();
                let mut combined_trace = current.trace.clone();
                for item in &combo {
                    next_axes.insert(item.axis_id.to_owned(), Some(item.edge.to.clone()));
                    next_flags = apply_edge_flags(&next_flags, item.edge.set_flags.as_ref());
                    combined_trace.push(StateMachineTraceStep {
                        axis_id: item.axis_id.to_owned(),
                        kind: item.kind.to_owned(),
                        from: item.edge.from.clone(),
                        to: item.edge.to.clone(),
                        event: item.edge.event.clone(),
                        sync: Some(tag.clone()),
                    });
                }
                for item in &combo {
                    if fired_keys.insert(item.t_key.clone()) {
                        covering_traces.insert(item.t_key.clone(), combined_trace.clone());
                    }
                }
                let encoded =
                    encode_composite_state(&model.axes, &next_axes, &dynamic_flag_ids, &next_flags);
                if !visited.contains(&encoded) {
                    if visited.len() >= max_states {
                        truncated = true;
                    } else {
                        visited.insert(encoded);
                        queue.push_back(BfsNode {
                            axes: next_axes,
                            flags: next_flags,
                            trace: combined_trace,
                        });
                    }
                }
            }
        }

        if exit_count == 0 && has_any_terminal_axis {
            let any_non_terminal = model.axes.iter().any(|axis| {
                match current.axes.get(&axis.id).and_then(|o| o.as_deref()) {
                    None => true,
                    Some(v) => !axis.terminal.is_empty() && !axis.terminal.iter().any(|t| t == v),
                }
            });
            if any_non_terminal {
                let snap = current.axes.clone();
                deadlock_snapshots.push(snap.clone());
                deadlock_traces.push(StateMachineDeadlockWitness {
                    snapshot: snap,
                    trace: current.trace.clone(),
                });
            }
        }
    }

    // External flag invariant sub-BFS when fixedFlags is omitted.
    if fixed_flags.is_none() {
        for inv in &invariants {
            if violated_invariant_ids.contains(&inv.id) {
                continue;
            }
            let Some(inv_flags) = inv.forbid.as_ref().and_then(|f| f.flags.as_ref()) else {
                continue;
            };
            if inv_flags.is_empty() {
                continue;
            }
            let mut external_inv_flags: OrderedMap<bool> = OrderedMap::new();
            for &(ref f_id, expected) in inv_flags.iter() {
                if !dynamic_flag_set.contains(f_id.as_str()) {
                    external_inv_flags.insert(f_id.clone(), expected);
                }
            }
            if external_inv_flags.is_empty() {
                continue;
            }

            let flag_requires_ok = |req: Option<&InputTransitionRequires>,
                                    axes_snap: &OrderedMap<Option<String>>,
                                    cur_dyn: Option<&OrderedMap<bool>>|
             -> bool {
                let Some(r) = req else { return true };
                if let Some(axes) = &r.axes {
                    for (ax_id, expected_states) in axes.iter() {
                        let actual = axes_snap.get(ax_id).and_then(|o| o.as_deref());
                        if actual.is_none()
                            || !expected_states.iter().any(|s| Some(s.as_str()) == actual)
                        {
                            return false;
                        }
                    }
                }
                if let Some(flags) = &r.flags {
                    for &(ref flag_id, expected) in flags.iter() {
                        if let Some(actual) = cur_dyn.and_then(|d| d.get(flag_id).copied()) {
                            if actual != expected {
                                return false;
                            }
                        } else if let Some(&ext_val) = external_inv_flags.get(flag_id) {
                            if ext_val != expected {
                                return false;
                            }
                        }
                    }
                }
                true
            };

            let mut sub_visited: HashSet<String> = HashSet::new();
            sub_visited.insert(encode_composite_state(
                &model.axes,
                &initial_axes,
                &dynamic_flag_ids,
                &base_flags,
            ));
            let mut sub_queue: VecDeque<BfsNode> = VecDeque::new();
            sub_queue.push_back(BfsNode {
                axes: initial_axes.clone(),
                flags: base_flags.clone(),
                trace: Vec::new(),
            });

            while let Some(cur) = sub_queue.pop_front() {
                let cur_dyn = extract_dynamic_flags(&cur.flags);
                if matches_forbidden_invariant(
                    inv,
                    &cur.axes,
                    Some(&external_inv_flags),
                    cur_dyn.as_ref(),
                ) {
                    violated_invariant_ids.insert(inv.id.clone());
                    invariant_violations.push(StateMachineInvariantViolation {
                        invariant_id: inv.id.clone(),
                        description: inv.description.clone(),
                        kind: None,
                        snapshot: cur.axes.clone(),
                        trace: cur.trace.clone(),
                    });
                    break;
                }
                let mut sub_sync_buckets: HashMap<&str, HashMap<&str, Vec<SyncEdgeCandidate<'_>>>> =
                    HashMap::new();
                for axis in &model.axes {
                    let current_state = cur.axes.get(&axis.id).and_then(|o| o.as_deref());
                    let candidates: Vec<(&str, &StateMachineTransitionEdge)> = match current_state {
                        None => axis.creations.iter().map(|e| ("create", e)).collect(),
                        Some(cs) => axis
                            .transitions
                            .iter()
                            .filter(|e| e.from.as_deref() == Some(cs))
                            .map(|e| ("transition", e))
                            .collect(),
                    };
                    for (kind, edge) in candidates {
                        if !flag_requires_ok(edge.requires.as_ref(), &cur.axes, cur_dyn.as_ref()) {
                            continue;
                        }
                        if let Some(sync_tag) = edge.sync.as_deref()
                            && sync_axes_by_tag.get(sync_tag).is_some_and(|v| v.len() > 1)
                        {
                            sub_sync_buckets
                                .entry(sync_tag)
                                .or_default()
                                .entry(axis.id.as_str())
                                .or_default()
                                .push(SyncEdgeCandidate {
                                    axis_id: axis.id.as_str(),
                                    kind,
                                    edge,
                                    t_key: format_state_transition_key(
                                        &axis.id,
                                        edge.from.as_deref(),
                                        &edge.to,
                                        &edge.event,
                                    ),
                                });
                            continue;
                        }
                        let mut next_axes = cur.axes.clone();
                        next_axes.insert(axis.id.clone(), Some(edge.to.clone()));
                        let next_flags = apply_edge_flags(&cur.flags, edge.set_flags.as_ref());
                        let encoded = encode_composite_state(
                            &model.axes,
                            &next_axes,
                            &dynamic_flag_ids,
                            &next_flags,
                        );
                        if !sub_visited.contains(&encoded) && sub_visited.len() < max_states {
                            sub_visited.insert(encoded);
                            let mut next_trace = cur.trace.clone();
                            next_trace.push(StateMachineTraceStep {
                                axis_id: axis.id.clone(),
                                kind: kind.to_owned(),
                                from: edge.from.clone(),
                                to: edge.to.clone(),
                                event: edge.event.clone(),
                                sync: None,
                            });
                            sub_queue.push_back(BfsNode {
                                axes: next_axes,
                                flags: next_flags,
                                trace: next_trace,
                            });
                        }
                    }
                }
                for (tag, required_axes) in sync_axes_by_tag.iter() {
                    if required_axes.len() <= 1 {
                        continue;
                    }
                    let Some(by_axis) = sub_sync_buckets.get(tag.as_str()) else {
                        continue;
                    };
                    if !required_axes
                        .iter()
                        .all(|a_id| by_axis.get(a_id.as_str()).is_some_and(|v| !v.is_empty()))
                    {
                        continue;
                    }
                    let per_axis: Vec<Vec<SyncEdgeCandidate<'_>>> = required_axes
                        .iter()
                        .map(|a_id| by_axis.get(a_id.as_str()).unwrap().clone())
                        .collect();
                    for combo in expand_sync_combinations(&per_axis, 32) {
                        let mut next_axes = cur.axes.clone();
                        let mut next_flags = cur.flags.clone();
                        let mut next_trace = cur.trace.clone();
                        for item in &combo {
                            next_axes.insert(item.axis_id.to_owned(), Some(item.edge.to.clone()));
                            next_flags =
                                apply_edge_flags(&next_flags, item.edge.set_flags.as_ref());
                            next_trace.push(StateMachineTraceStep {
                                axis_id: item.axis_id.to_owned(),
                                kind: item.kind.to_owned(),
                                from: item.edge.from.clone(),
                                to: item.edge.to.clone(),
                                event: item.edge.event.clone(),
                                sync: Some(tag.clone()),
                            });
                        }
                        let encoded = encode_composite_state(
                            &model.axes,
                            &next_axes,
                            &dynamic_flag_ids,
                            &next_flags,
                        );
                        if !sub_visited.contains(&encoded) && sub_visited.len() < max_states {
                            sub_visited.insert(encoded);
                            sub_queue.push_back(BfsNode {
                                axes: next_axes,
                                flags: next_flags,
                                trace: next_trace,
                            });
                        }
                    }
                }
            }
        }
    }

    // Automatically promote to Pure Rust ROBDD symbolic model checking when explicit BFS
    // exceeds the default state budget (unless caller passed an explicit `maxStates` cap).
    if truncated && options.max_states.is_none() {
        if let Ok((mut sym_analysis, _, _, _)) =
            crate::logic::symbolic_state::verify_state_machine_bdd_core(
                &model,
                &initial_axes,
                &base_flags,
                fixed_flags,
                &dynamic_flag_ids,
                &sync_axes_by_tag,
                &all_transitions,
                &invariants,
                crate::logic::bdd::DEFAULT_BDD_MAX_NODES,
                crate::logic::symbolic_state::DEFAULT_MAX_SYMBOLIC_STEPS,
            )
        {
            if !sym_analysis.truncated {
                sym_analysis.covering_traces = covering_traces;
                return ExploredStateMachine {
                    analysis: sym_analysis,
                    initial_snapshot,
                    negative_cases,
                };
            }
        }
    }

    // Verify temporal properties (precedence, eventually, irreversible) on explicit graph.
    let temporal_violations = crate::logic::symbolic_state::verify_temporal_invariants_explicit(
        &model,
        &initial_axes,
        &base_flags,
        fixed_flags,
        &dynamic_flag_ids,
        &sync_axes_by_tag,
        &invariants,
        max_states,
        truncated,
    );
    for tv in temporal_violations {
        if violated_invariant_ids.insert(tv.invariant_id.clone()) {
            invariant_violations.push(tv);
        }
    }

    let mut reachable_by_axis: OrderedMap<Vec<String>> = OrderedMap::new();
    let mut unreachable_by_axis: OrderedMap<Vec<String>> = OrderedMap::new();
    for axis in &model.axes {
        let reached = reachable_sets.get(axis.id.as_str());
        let mut r_list = Vec::new();
        let mut u_list = Vec::new();
        for s in &axis.states {
            if reached.is_some_and(|set| set.contains(&s.name)) {
                r_list.push(s.name.clone());
            } else {
                u_list.push(s.name.clone());
            }
        }
        reachable_by_axis.insert(axis.id.clone(), r_list);
        unreachable_by_axis.insert(axis.id.clone(), u_list);
    }

    let reachable_transitions: Vec<StateMachineTransitionKey> = all_transitions
        .iter()
        .filter(|t| fired_keys.contains(&t.key))
        .cloned()
        .collect();
    let unreachable_transitions: Vec<StateMachineTransitionKey> = all_transitions
        .into_iter()
        .filter(|t| !fired_keys.contains(&t.key))
        .collect();

    ExploredStateMachine {
        analysis: StateMachineAnalysis {
            reachable_state_count: visited.len(),
            truncated,
            reachable_by_axis,
            unreachable_by_axis,
            reachable_transitions,
            unreachable_transitions,
            deadlock_snapshots,
            deadlock_traces,
            invariant_violations,
            covering_traces,
        },
        initial_snapshot,
        negative_cases,
    }
}

pub fn analyze_state_machine_full(
    block: &InputStateTransitionsBlock,
    options: &StateMachineAnalysisOptions,
) -> StateMachineAnalysis {
    explore_state_machine(block, options, false).analysis
}

fn canonical_snapshot_key(snap: &OrderedMap<Option<String>>) -> String {
    let mut pairs: Vec<(&str, Option<&str>)> = snap
        .iter()
        .map(|(k, v)| (k.as_str(), v.as_deref()))
        .collect();
    pairs.sort_by(|a, b| a.0.cmp(b.0));
    serde_json::to_string(&pairs).unwrap_or_default()
}

pub fn diff_state_machine_behavior(
    before: &InputStateTransitionsBlock,
    after: &InputStateTransitionsBlock,
    options: &StateMachineAnalysisOptions,
) -> StateMachineBehaviorDiff {
    let prev = analyze_state_machine_full(before, options);
    let next = analyze_state_machine_full(after, options);

    let mut all_axis_ids: Vec<String> = Vec::new();
    let mut seen_axes: HashSet<String> = HashSet::new();
    for (k, _) in prev.reachable_by_axis.iter().chain(next.reachable_by_axis.iter()) {
        if seen_axes.insert(k.clone()) {
            all_axis_ids.push(k.clone());
        }
    }

    let mut added_reachable_states = OrderedMap::new();
    let mut removed_reachable_states = OrderedMap::new();
    for axis_id in all_axis_ids {
        let prev_list = prev.reachable_by_axis.get(&axis_id).map(Vec::as_slice).unwrap_or(&[]);
        let next_list = next.reachable_by_axis.get(&axis_id).map(Vec::as_slice).unwrap_or(&[]);
        let prev_set: HashSet<&str> = prev_list.iter().map(String::as_str).collect();
        let next_set: HashSet<&str> = next_list.iter().map(String::as_str).collect();
        let added: Vec<String> = next_list
            .iter()
            .filter(|s| !prev_set.contains(s.as_str()))
            .cloned()
            .collect();
        let removed: Vec<String> = prev_list
            .iter()
            .filter(|s| !next_set.contains(s.as_str()))
            .cloned()
            .collect();
        if !added.is_empty() {
            added_reachable_states.insert(axis_id.clone(), added);
        }
        if !removed.is_empty() {
            removed_reachable_states.insert(axis_id, removed);
        }
    }

    let prev_reach_keys: HashSet<&str> = prev
        .reachable_transitions
        .iter()
        .map(|t| t.key.as_str())
        .collect();
    let next_reach_keys: HashSet<&str> = next
        .reachable_transitions
        .iter()
        .map(|t| t.key.as_str())
        .collect();
    let added_transitions = next
        .reachable_transitions
        .iter()
        .filter(|t| !prev_reach_keys.contains(t.key.as_str()))
        .cloned()
        .collect();
    let removed_transitions = prev
        .reachable_transitions
        .iter()
        .filter(|t| !next_reach_keys.contains(t.key.as_str()))
        .cloned()
        .collect();

    let prev_unreach_keys: HashSet<&str> = prev
        .unreachable_transitions
        .iter()
        .map(|t| t.key.as_str())
        .collect();
    let next_unreach_keys: HashSet<&str> = next
        .unreachable_transitions
        .iter()
        .map(|t| t.key.as_str())
        .collect();
    let newly_unreachable_transitions = next
        .unreachable_transitions
        .iter()
        .filter(|t| !prev_unreach_keys.contains(t.key.as_str()))
        .cloned()
        .collect();
    let resolved_unreachable_transitions = prev
        .unreachable_transitions
        .iter()
        .filter(|t| !next_unreach_keys.contains(t.key.as_str()))
        .cloned()
        .collect();

    let prev_deadlocks: HashSet<String> = prev
        .deadlock_snapshots
        .iter()
        .map(canonical_snapshot_key)
        .collect();
    let next_deadlocks: HashSet<String> = next
        .deadlock_snapshots
        .iter()
        .map(canonical_snapshot_key)
        .collect();
    let newly_deadlocked = next
        .deadlock_snapshots
        .iter()
        .filter(|s| !prev_deadlocks.contains(&canonical_snapshot_key(s)))
        .cloned()
        .collect();
    let resolved_deadlocks = prev
        .deadlock_snapshots
        .iter()
        .filter(|s| !next_deadlocks.contains(&canonical_snapshot_key(s)))
        .cloned()
        .collect();

    let prev_viol_ids: HashSet<&str> = prev
        .invariant_violations
        .iter()
        .map(|v| v.invariant_id.as_str())
        .collect();
    let next_viol_ids: HashSet<&str> = next
        .invariant_violations
        .iter()
        .map(|v| v.invariant_id.as_str())
        .collect();
    let newly_violated_invariants = next
        .invariant_violations
        .iter()
        .filter(|v| !prev_viol_ids.contains(v.invariant_id.as_str()))
        .cloned()
        .collect();
    let resolved_invariant_violations = prev
        .invariant_violations
        .iter()
        .filter(|v| !next_viol_ids.contains(v.invariant_id.as_str()))
        .cloned()
        .collect();

    StateMachineBehaviorDiff {
        block_id: after.id.clone(),
        block_title: after.title.clone(),
        truncated: prev.truncated || next.truncated,
        added_reachable_states,
        removed_reachable_states,
        added_transitions,
        removed_transitions,
        newly_unreachable_transitions,
        resolved_unreachable_transitions,
        newly_deadlocked,
        resolved_deadlocks,
        newly_violated_invariants,
        resolved_invariant_violations,
    }
}
