//! Full Layer 3 acceptance-criteria cross-execution, permission-matrix behavioral diff,
//! document-wide behavioral diff, and test-oracle extraction — matching `src/specs/logic.ts`.

use crate::logic::decision::{
    DecisionTableBehaviorDiff, DecisionTableBehaviorDiffOptions, DecisionTableConflict,
    DecisionTableGapSummary, detect_decision_table_conflicts_full, detect_decision_table_gaps_full,
    diff_decision_table_behavior, evaluate_decision_table_full,
};
use crate::logic::state_machine::{
    StateMachineAnalysisOptions, StateMachineBehaviorDiff, StateMachineNegativeCase,
    StateMachineSnapshot, StateMachineTraceStep, StateMachineTransitionKey,
    diff_state_machine_behavior, explore_state_machine,
};
use crate::logic::{
    InputAcceptanceCriteriaBlock, InputConditionCell, InputDecisionTableBlock,
    InputPermissionMatrixBlock, InputSpecDocLite, InputStateTransitionsBlock, OrderedMap,
};
use serde::{Deserialize, Serialize};
use serde_json::Value as JsonValue;
use std::collections::HashMap;

// ============================================================================
// Acceptance Criteria Cross-Execution
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AcceptanceDecisionCheckResult {
    #[serde(rename = "blockId")]
    pub block_id: String,
    #[serde(rename = "blockTitle")]
    pub block_title: String,
    #[serde(rename = "scenarioTitle")]
    pub scenario_title: String,
    #[serde(rename = "caseId")]
    pub case_id: String,
    #[serde(rename = "targetSpecKey")]
    pub target_spec_key: String,
    #[serde(rename = "targetBlockId")]
    pub target_block_id: String,
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub selection: Option<Vec<String>>,
    #[serde(rename = "matchedIndices", skip_serializing_if = "Option::is_none")]
    pub matched_indices: Option<Vec<usize>>,
    #[serde(rename = "actualOutcomes", skip_serializing_if = "Option::is_none")]
    pub actual_outcomes: Option<Vec<Vec<String>>>,
    pub expected: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AcceptanceDecisionReport {
    #[serde(rename = "checkedCases")]
    pub checked_cases: usize,
    #[serde(rename = "passedCount")]
    pub passed_count: usize,
    #[serde(rename = "failedCount")]
    pub failed_count: usize,
    #[serde(rename = "skippedCount")]
    pub skipped_count: usize,
    pub results: Vec<AcceptanceDecisionCheckResult>,
}

fn parse_spec_ref(href: &str) -> Option<(&str, Option<&str>)> {
    let rest = href.strip_prefix("spec://")?;
    if let Some((key, anchor)) = rest.split_once('#') {
        if key.is_empty() || key.contains('?') {
            return None;
        }
        Some((key, if anchor.is_empty() { None } else { Some(anchor) }))
    } else if rest.is_empty() || rest.contains('?') {
        None
    } else {
        Some((rest, None))
    }
}

fn stringify_case_input_value(value: &JsonValue) -> Option<String> {
    match value {
        JsonValue::String(s) => Some(s.clone()),
        JsonValue::Bool(b) => Some(b.to_string()),
        JsonValue::Number(n) => {
            if let Some(f) = n.as_f64() {
                if f == 0.0 {
                    Some("0".to_owned())
                } else {
                    Some(f.to_string())
                }
            } else {
                Some(n.to_string())
            }
        }
        _ => None,
    }
}

fn outcomes_match_expected(outcomes: &[Vec<String>], expected: &str) -> bool {
    let norm_expected = expected.trim();
    if norm_expected.is_empty() {
        return false;
    }
    for row in outcomes {
        let cells: Vec<&str> = row
            .iter()
            .map(|c| c.trim())
            .filter(|c| !c.is_empty())
            .collect();
        if cells.is_empty() {
            continue;
        }
        if norm_expected == cells.join(" / ")
            || norm_expected == cells.join(", ")
            || norm_expected == cells.join(" | ")
        {
            return true;
        }
    }
    false
}

fn block_type_of(val: &JsonValue) -> Option<&str> {
    val.get("type").and_then(JsonValue::as_str)
}

fn block_id_of(val: &JsonValue) -> Option<&str> {
    val.get("id").and_then(JsonValue::as_str)
}

pub fn verify_acceptance_against_decision_tables(
    doc: &InputSpecDocLite,
    related_docs: &[InputSpecDocLite],
) -> AcceptanceDecisionReport {
    let mut docs_by_key: HashMap<&str, &InputSpecDocLite> = HashMap::new();
    for item in related_docs {
        docs_by_key.insert(item.spec_key.as_str(), item);
    }
    docs_by_key.insert(doc.spec_key.as_str(), doc);

    let mut results = Vec::new();
    let mut checked_cases = 0usize;
    let mut passed_count = 0usize;
    let mut failed_count = 0usize;
    let mut skipped_count = 0usize;

    for raw_block in &doc.blocks {
        if block_type_of(raw_block) != Some("acceptance_criteria") {
            continue;
        }
        let Ok(block) = serde_json::from_value::<InputAcceptanceCriteriaBlock>(raw_block.clone())
        else {
            continue;
        };
        for scenario in &block.scenarios {
            for test_case in scenario.cases.as_deref().unwrap_or(&[]) {
                let mut candidate_refs: Vec<&str> = Vec::new();
                if let Some(r) = test_case.requirement_ref.as_deref().filter(|s| !s.is_empty()) {
                    candidate_refs.push(r);
                }
                if let Some(r) = scenario.r#ref.as_deref().filter(|s| !s.is_empty()) {
                    candidate_refs.push(r);
                }

                let mut target_spec_key: Option<String> = None;
                let mut target_block: Option<InputDecisionTableBlock> = None;
                for ref_href in candidate_refs {
                    let Some((key, Some(anchor))) = parse_spec_ref(ref_href) else {
                        continue;
                    };
                    if anchor.contains('.') {
                        continue;
                    }
                    let Some(target_doc) = docs_by_key.get(key) else {
                        continue;
                    };
                    let Some(cand_raw) = target_doc
                        .blocks
                        .iter()
                        .find(|b| block_id_of(b) == Some(anchor))
                    else {
                        continue;
                    };
                    if block_type_of(cand_raw) == Some("decision_table")
                        && let Ok(dt) =
                            serde_json::from_value::<InputDecisionTableBlock>(cand_raw.clone())
                    {
                        target_spec_key = Some(key.to_owned());
                        target_block = Some(dt);
                        break;
                    }
                }
                let (Some(target_spec_key), Some(target_block)) = (target_spec_key, target_block)
                else {
                    continue;
                };

                let mut input_by_name: HashMap<String, String> = HashMap::new();
                for item in &test_case.inputs {
                    if let Some(s) = stringify_case_input_value(&item.value) {
                        input_by_name.insert(item.name.trim().to_owned(), s);
                    }
                }

                let mut selection: Vec<String> = Vec::new();
                let mut missing_col = false;
                for cond in &target_block.conditions {
                    match input_by_name.get(cond.trim()) {
                        Some(v) if !v.trim().is_empty() => selection.push(v.clone()),
                        _ => {
                            missing_col = true;
                            break;
                        }
                    }
                }

                if missing_col {
                    skipped_count += 1;
                    results.push(AcceptanceDecisionCheckResult {
                        block_id: block.id.clone(),
                        block_title: block.title.clone(),
                        scenario_title: scenario.title.clone(),
                        case_id: test_case.id.clone(),
                        target_spec_key,
                        target_block_id: target_block.id.clone(),
                        status: "skipped".to_owned(),
                        selection: None,
                        matched_indices: None,
                        actual_outcomes: None,
                        expected: test_case.expected.clone(),
                        message: format!(
                            "ケース #{} は判定表 (#{}) の全条件列を備えていないため評価を省略しました。",
                            test_case.id, target_block.id
                        ),
                    });
                    continue;
                }

                checked_cases += 1;
                let opt_sel: Vec<Option<String>> = selection.iter().cloned().map(Some).collect();
                let evaluation = evaluate_decision_table_full(&target_block, &opt_sel);
                if evaluation.uncovered {
                    failed_count += 1;
                    results.push(AcceptanceDecisionCheckResult {
                        block_id: block.id.clone(),
                        block_title: block.title.clone(),
                        scenario_title: scenario.title.clone(),
                        case_id: test_case.id.clone(),
                        target_spec_key,
                        target_block_id: target_block.id.clone(),
                        status: "uncovered".to_owned(),
                        selection: Some(selection.clone()),
                        matched_indices: Some(Vec::new()),
                        actual_outcomes: Some(Vec::new()),
                        expected: test_case.expected.clone(),
                        message: format!(
                            "受け入れケース「{}」の入力（{}）は参照先判定表「{}」(#{}) のどのルールにも一致しません。",
                            test_case.id,
                            selection.join(" / "),
                            target_block.title,
                            target_block.id
                        ),
                    });
                    continue;
                }

                let has_policy_conflict = (evaluation.hit_policy == "unique"
                    && evaluation.matched_indices.len() > 1)
                    || (evaluation.hit_policy == "any" && !evaluation.warnings.is_empty());
                if has_policy_conflict {
                    failed_count += 1;
                    results.push(AcceptanceDecisionCheckResult {
                        block_id: block.id.clone(),
                        block_title: block.title.clone(),
                        scenario_title: scenario.title.clone(),
                        case_id: test_case.id.clone(),
                        target_spec_key,
                        target_block_id: target_block.id.clone(),
                        status: "conflict".to_owned(),
                        selection: Some(selection.clone()),
                        matched_indices: Some(evaluation.matched_indices),
                        actual_outcomes: Some(evaluation.outcomes),
                        expected: test_case.expected.clone(),
                        message: format!(
                            "受け入れケース「{}」の入力（{}）が参照先判定表「{}」(#{}) で {} 違反を引き起こしました。",
                            test_case.id,
                            selection.join(" / "),
                            target_block.title,
                            target_block.id,
                            evaluation.hit_policy
                        ),
                    });
                    continue;
                }

                if outcomes_match_expected(&evaluation.outcomes, &test_case.expected) {
                    passed_count += 1;
                    results.push(AcceptanceDecisionCheckResult {
                        block_id: block.id.clone(),
                        block_title: block.title.clone(),
                        scenario_title: scenario.title.clone(),
                        case_id: test_case.id.clone(),
                        target_spec_key,
                        target_block_id: target_block.id.clone(),
                        status: "pass".to_owned(),
                        selection: Some(selection),
                        matched_indices: Some(evaluation.matched_indices),
                        actual_outcomes: Some(evaluation.outcomes),
                        expected: test_case.expected.clone(),
                        message: format!(
                            "受け入れケース「{}」は参照先判定表 (#{}) の結果と一致しました。",
                            test_case.id, target_block.id
                        ),
                    });
                } else {
                    failed_count += 1;
                    let actual_summary = evaluation
                        .outcomes
                        .iter()
                        .map(|row| row.join(" / "))
                        .collect::<Vec<_>>()
                        .join(" ; ");
                    results.push(AcceptanceDecisionCheckResult {
                        block_id: block.id.clone(),
                        block_title: block.title.clone(),
                        scenario_title: scenario.title.clone(),
                        case_id: test_case.id.clone(),
                        target_spec_key,
                        target_block_id: target_block.id.clone(),
                        status: "mismatch".to_owned(),
                        selection: Some(selection),
                        matched_indices: Some(evaluation.matched_indices),
                        actual_outcomes: Some(evaluation.outcomes),
                        expected: test_case.expected.clone(),
                        message: format!(
                            "受け入れケース「{}」の期待値「{}」が参照先判定表「{}」(#{}) の結果「{}」と一致しません。",
                            test_case.id,
                            test_case.expected,
                            target_block.title,
                            target_block.id,
                            actual_summary
                        ),
                    });
                }
            }
        }
    }

    AcceptanceDecisionReport {
        checked_cases,
        passed_count,
        failed_count,
        skipped_count,
        results,
    }
}

// ============================================================================
// Permission Matrix Behavioral Diff & Document-Wide Behavioral Diff
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PermissionMatrixBehaviorChange {
    pub action: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resource: Option<String>,
    #[serde(rename = "roleId")]
    pub role_id: String,
    pub kind: String,
    #[serde(rename = "beforeLevel", skip_serializing_if = "Option::is_none")]
    pub before_level: Option<String>,
    #[serde(rename = "afterLevel", skip_serializing_if = "Option::is_none")]
    pub after_level: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PermissionMatrixBehaviorDiff {
    #[serde(rename = "blockId")]
    pub block_id: String,
    #[serde(rename = "blockTitle")]
    pub block_title: String,
    pub changes: Vec<PermissionMatrixBehaviorChange>,
}

struct PermEntry {
    action: String,
    resource: Option<String>,
    role_id: String,
    level: String,
}

pub fn diff_permission_matrix_behavior(
    before: &InputPermissionMatrixBlock,
    after: &InputPermissionMatrixBlock,
) -> PermissionMatrixBehaviorDiff {
    let mut before_map: OrderedMap<PermEntry> = OrderedMap::new();
    for act in &before.actions {
        for (role_id, level) in act.permissions.iter() {
            let key = format!(
                "{}\0{}\0{role_id}",
                act.action,
                act.resource.as_deref().unwrap_or("")
            );
            before_map.insert(
                key,
                PermEntry {
                    action: act.action.clone(),
                    resource: act.resource.clone(),
                    role_id: role_id.clone(),
                    level: level.clone(),
                },
            );
        }
    }

    let mut after_map: OrderedMap<PermEntry> = OrderedMap::new();
    for act in &after.actions {
        for (role_id, level) in act.permissions.iter() {
            let key = format!(
                "{}\0{}\0{role_id}",
                act.action,
                act.resource.as_deref().unwrap_or("")
            );
            after_map.insert(
                key,
                PermEntry {
                    action: act.action.clone(),
                    resource: act.resource.clone(),
                    role_id: role_id.clone(),
                    level: level.clone(),
                },
            );
        }
    }

    let mut changes = Vec::new();
    for (key, prev) in before_map.iter() {
        match after_map.get(key) {
            None => changes.push(PermissionMatrixBehaviorChange {
                action: prev.action.clone(),
                resource: prev.resource.clone(),
                role_id: prev.role_id.clone(),
                kind: "removed".to_owned(),
                before_level: Some(prev.level.clone()),
                after_level: None,
            }),
            Some(next) if prev.level != next.level => changes.push(PermissionMatrixBehaviorChange {
                action: next.action.clone(),
                resource: next.resource.clone(),
                role_id: next.role_id.clone(),
                kind: "changed".to_owned(),
                before_level: Some(prev.level.clone()),
                after_level: Some(next.level.clone()),
            }),
            _ => {}
        }
    }
    for (key, next) in after_map.iter() {
        if !before_map.contains_key(key) {
            changes.push(PermissionMatrixBehaviorChange {
                action: next.action.clone(),
                resource: next.resource.clone(),
                role_id: next.role_id.clone(),
                kind: "added".to_owned(),
                before_level: None,
                after_level: Some(next.level.clone()),
            });
        }
    }

    PermissionMatrixBehaviorDiff {
        block_id: after.id.clone(),
        block_title: after.title.clone(),
        changes,
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SpecBehaviorDiffOptions {
    #[serde(rename = "decisionTable", default)]
    pub decision_table: Option<DecisionTableBehaviorDiffOptions>,
    #[serde(rename = "stateMachine", default)]
    pub state_machine: Option<StateMachineAnalysisOptions>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpecBehaviorDiff {
    #[serde(rename = "specKey")]
    pub spec_key: String,
    #[serde(rename = "decisionTables")]
    pub decision_tables: Vec<DecisionTableBehaviorDiff>,
    #[serde(rename = "stateMachines")]
    pub state_machines: Vec<StateMachineBehaviorDiff>,
    #[serde(rename = "permissionMatrices")]
    pub permission_matrices: Vec<PermissionMatrixBehaviorDiff>,
}

pub fn diff_spec_behavior(
    before_doc: &InputSpecDocLite,
    after_doc: &InputSpecDocLite,
    options: &SpecBehaviorDiffOptions,
) -> SpecBehaviorDiff {
    let before_by_id: HashMap<&str, &JsonValue> = before_doc
        .blocks
        .iter()
        .filter_map(|b| block_id_of(b).map(|id| (id, b)))
        .collect();

    let dt_opts = options.decision_table.clone().unwrap_or_default();
    let sm_opts = options.state_machine.clone().unwrap_or_default();

    let mut decision_tables = Vec::new();
    let mut state_machines = Vec::new();
    let mut permission_matrices = Vec::new();

    for after_raw in &after_doc.blocks {
        let Some(id) = block_id_of(after_raw) else {
            continue;
        };
        let Some(before_raw) = before_by_id.get(id).copied() else {
            continue;
        };
        let Some(b_type) = block_type_of(before_raw) else {
            continue;
        };
        if Some(b_type) != block_type_of(after_raw) {
            continue;
        }
        match b_type {
            "decision_table" => {
                if let (Ok(bb), Ok(ab)) = (
                    serde_json::from_value::<InputDecisionTableBlock>(before_raw.clone()),
                    serde_json::from_value::<InputDecisionTableBlock>(after_raw.clone()),
                ) {
                    let diff = diff_decision_table_behavior(&bb, &ab, &dt_opts);
                    if !diff.comparable
                        || !diff.changed_outcomes.is_empty()
                        || !diff.newly_covered.is_empty()
                        || !diff.newly_uncovered.is_empty()
                        || !diff.added_conflicts.is_empty()
                        || !diff.removed_conflicts.is_empty()
                    {
                        decision_tables.push(diff);
                    }
                }
            }
            "state_transitions" => {
                if let (Ok(bb), Ok(ab)) = (
                    serde_json::from_value::<InputStateTransitionsBlock>(before_raw.clone()),
                    serde_json::from_value::<InputStateTransitionsBlock>(after_raw.clone()),
                ) {
                    let diff = diff_state_machine_behavior(&bb, &ab, &sm_opts);
                    if (diff.truncated && before_raw != after_raw)
                        || !diff.added_reachable_states.is_empty()
                        || !diff.removed_reachable_states.is_empty()
                        || !diff.added_transitions.is_empty()
                        || !diff.removed_transitions.is_empty()
                        || !diff.newly_unreachable_transitions.is_empty()
                        || !diff.resolved_unreachable_transitions.is_empty()
                        || !diff.newly_deadlocked.is_empty()
                        || !diff.resolved_deadlocks.is_empty()
                        || !diff.newly_violated_invariants.is_empty()
                        || !diff.resolved_invariant_violations.is_empty()
                    {
                        state_machines.push(diff);
                    }
                }
            }
            "permission_matrix" => {
                if let (Ok(bb), Ok(ab)) = (
                    serde_json::from_value::<InputPermissionMatrixBlock>(before_raw.clone()),
                    serde_json::from_value::<InputPermissionMatrixBlock>(after_raw.clone()),
                ) {
                    let diff = diff_permission_matrix_behavior(&bb, &ab);
                    if !diff.changes.is_empty() {
                        permission_matrices.push(diff);
                    }
                }
            }
            _ => {}
        }
    }

    SpecBehaviorDiff {
        spec_key: after_doc.spec_key.clone(),
        decision_tables,
        state_machines,
        permission_matrices,
    }
}

// ============================================================================
// Test Oracle Extraction
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DecisionTableOracleRule {
    pub index: usize,
    pub values: Vec<InputConditionCell>,
    pub outcomes: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DecisionTableOracle {
    #[serde(rename = "blockId")]
    pub block_id: String,
    pub title: String,
    #[serde(rename = "hitPolicy")]
    pub hit_policy: String,
    pub conditions: Vec<String>,
    #[serde(rename = "conditionDomains", skip_serializing_if = "Option::is_none")]
    pub condition_domains: Option<OrderedMap<Vec<String>>>,
    #[serde(rename = "outcomeColumns", skip_serializing_if = "Option::is_none")]
    pub outcome_columns: Option<Vec<String>>,
    pub rules: Vec<DecisionTableOracleRule>,
    pub conflicts: Vec<DecisionTableConflict>,
    pub gaps: DecisionTableGapSummary,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CoveringTraceEntry {
    pub target: String,
    pub trace: Vec<StateMachineTraceStep>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StateMachineOracle {
    #[serde(rename = "blockId")]
    pub block_id: String,
    pub title: String,
    pub mode: String,
    #[serde(rename = "initialSnapshot")]
    pub initial_snapshot: StateMachineSnapshot,
    #[serde(rename = "coveringTraces")]
    pub covering_traces: Vec<CoveringTraceEntry>,
    #[serde(rename = "negativeCases")]
    pub negative_cases: Vec<StateMachineNegativeCase>,
    #[serde(rename = "unreachableTransitions")]
    pub unreachable_transitions: Vec<StateMachineTransitionKey>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AcceptanceCaseOracle {
    #[serde(rename = "blockId")]
    pub block_id: String,
    pub title: String,
    #[serde(rename = "scenarioTitle")]
    pub scenario_title: String,
    #[serde(rename = "caseId")]
    pub case_id: String,
    pub inputs: OrderedMap<JsonValue>,
    pub expected: String,
    #[serde(rename = "ref", skip_serializing_if = "Option::is_none")]
    pub r#ref: Option<String>,
    #[serde(rename = "requirementRef", skip_serializing_if = "Option::is_none")]
    pub requirement_ref: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PermissionCheckOracle {
    #[serde(rename = "blockId")]
    pub block_id: String,
    pub title: String,
    #[serde(rename = "roleId")]
    pub role_id: String,
    #[serde(rename = "roleTitle")]
    pub role_title: String,
    pub action: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resource: Option<String>,
    #[serde(rename = "expectedLevel")]
    pub expected_level: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub condition: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpecTestOracle {
    #[serde(rename = "specKey")]
    pub spec_key: String,
    pub title: String,
    #[serde(rename = "decisionTables")]
    pub decision_tables: Vec<DecisionTableOracle>,
    #[serde(rename = "stateMachines")]
    pub state_machines: Vec<StateMachineOracle>,
    #[serde(rename = "acceptanceCases")]
    pub acceptance_cases: Vec<AcceptanceCaseOracle>,
    #[serde(rename = "permissionChecks")]
    pub permission_checks: Vec<PermissionCheckOracle>,
}

pub fn extract_spec_test_oracle(
    doc: &InputSpecDocLite,
    state_machine_options: &StateMachineAnalysisOptions,
) -> SpecTestOracle {
    let mut decision_tables = Vec::new();
    let mut state_machines = Vec::new();
    let mut acceptance_cases = Vec::new();
    let mut permission_checks = Vec::new();

    for raw_block in &doc.blocks {
        match block_type_of(raw_block) {
            Some("decision_table") => {
                if let Ok(block) =
                    serde_json::from_value::<InputDecisionTableBlock>(raw_block.clone())
                {
                    let conflicts = detect_decision_table_conflicts_full(&block);
                    let gaps = detect_decision_table_gaps_full(&block);
                    decision_tables.push(DecisionTableOracle {
                        block_id: block.id,
                        title: block.title,
                        hit_policy: block.hit_policy.unwrap_or_else(|| "first".to_owned()),
                        conditions: block.conditions,
                        condition_domains: block.condition_domains,
                        outcome_columns: block.outcome_columns,
                        rules: block
                            .rules
                            .into_iter()
                            .enumerate()
                            .map(|(index, rule)| DecisionTableOracleRule {
                                index,
                                values: rule.values,
                                outcomes: rule.outcomes,
                                reason: rule.reason.filter(|r| !r.is_empty()),
                            })
                            .collect(),
                        conflicts,
                        gaps,
                    });
                }
            }
            Some("state_transitions") => {
                if let Ok(block) =
                    serde_json::from_value::<InputStateTransitionsBlock>(raw_block.clone())
                {
                    let explored = explore_state_machine(&block, state_machine_options, true);
                    let covering_traces = explored
                        .analysis
                        .covering_traces
                        .0
                        .into_iter()
                        .map(|(target, trace)| CoveringTraceEntry { target, trace })
                        .collect();
                    state_machines.push(StateMachineOracle {
                        block_id: block.id,
                        title: block.title,
                        mode: block.mode,
                        initial_snapshot: explored.initial_snapshot,
                        covering_traces,
                        negative_cases: explored.negative_cases,
                        unreachable_transitions: explored.analysis.unreachable_transitions,
                    });
                }
            }
            Some("acceptance_criteria") => {
                if let Ok(block) =
                    serde_json::from_value::<InputAcceptanceCriteriaBlock>(raw_block.clone())
                {
                    for scenario in block.scenarios {
                        for test_case in scenario.cases.unwrap_or_default() {
                            let mut inputs = OrderedMap::new();
                            for input in test_case.inputs {
                                inputs.insert(input.name, input.value);
                            }
                            acceptance_cases.push(AcceptanceCaseOracle {
                                block_id: block.id.clone(),
                                title: block.title.clone(),
                                scenario_title: scenario.title.clone(),
                                case_id: test_case.id,
                                inputs,
                                expected: test_case.expected,
                                r#ref: scenario.r#ref.clone().filter(|s| !s.is_empty()),
                                requirement_ref: test_case
                                    .requirement_ref
                                    .filter(|s| !s.is_empty()),
                            });
                        }
                    }
                }
            }
            Some("permission_matrix") => {
                if let Ok(block) =
                    serde_json::from_value::<InputPermissionMatrixBlock>(raw_block.clone())
                {
                    let role_title_by_id: HashMap<&str, &str> = block
                        .roles
                        .iter()
                        .map(|r| (r.id.as_str(), r.title.as_str()))
                        .collect();
                    for act in &block.actions {
                        for (role_id, level) in act.permissions.iter() {
                            permission_checks.push(PermissionCheckOracle {
                                block_id: block.id.clone(),
                                title: block.title.clone(),
                                role_id: role_id.clone(),
                                role_title: role_title_by_id
                                    .get(role_id.as_str())
                                    .copied()
                                    .unwrap_or(role_id.as_str())
                                    .to_owned(),
                                action: act.action.clone(),
                                resource: act.resource.clone().filter(|s| !s.is_empty()),
                                expected_level: level.clone(),
                                condition: act.condition.clone().filter(|s| !s.is_empty()),
                            });
                        }
                    }
                }
            }
            _ => {}
        }
    }

    SpecTestOracle {
        spec_key: doc.spec_key.clone(),
        title: doc.title.clone(),
        decision_tables,
        state_machines,
        acceptance_cases,
        permission_checks,
    }
}
