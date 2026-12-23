//! JSON RPC dispatcher for Layer 3 declarative verification logic & JSON Schema validation.

use jiku_engine::json_schema::validate_json_schema_example_with_locale;
use jiku_engine::logic::acceptance_oracle::{
    SpecBehaviorDiffOptions, diff_permission_matrix_behavior, diff_spec_behavior,
    extract_spec_test_oracle, verify_acceptance_against_decision_tables,
};
use jiku_engine::logic::decision::{
    DecisionTableBehaviorDiffOptions, collect_condition_choices,
    detect_decision_table_conflicts_full, detect_decision_table_gaps_full,
    diff_decision_table_behavior, evaluate_decision_table_full, is_decision_wildcard,
    matches_decision_condition_cell,
};
use jiku_engine::logic::state_machine::{
    StateMachineAnalysisOptions, StateMachineSnapshot, analyze_state_machine_full,
    apply_state_transition, build_state_machine_model, declared_state_machine_invariants,
    diff_state_machine_behavior, evaluate_state_machine, format_state_transition_key,
    initial_state_machine_snapshot,
};
use jiku_engine::logic::symbolic_decision::{
    SymbolicDecisionOptions, analyze_decision_table_symbolic, check_decision_table_equivalence,
};
use jiku_engine::logic::symbolic_state::{SymbolicStateOptions, analyze_state_machine_symbolic};
use jiku_engine::logic::{
    InputConditionCell, InputDecisionTableBlock, InputPermissionMatrixBlock, InputSpecDocLite,
    InputStateTransitionsBlock,
};
use serde::{Deserialize, Serialize};
use serde_json::Value as JsonValue;

fn to_json<T: Serialize>(value: &T) -> String {
    serde_json::to_string(value).unwrap_or_else(|e| format!("{{\"__wasm_error\":\"{e}\"}}"))
}

fn err_json(msg: impl std::fmt::Display) -> String {
    serde_json::json!({ "__wasm_error": msg.to_string() }).to_string()
}

#[derive(Deserialize)]
struct EvaluateStateMachineReq {
    block: InputStateTransitionsBlock,
    snapshot: StateMachineSnapshot,
}

#[derive(Deserialize)]
struct ApplyStateTransitionReq {
    block: InputStateTransitionsBlock,
    snapshot: StateMachineSnapshot,
    #[serde(rename = "axisId")]
    axis_id: String,
    event: String,
    #[serde(default)]
    to: Option<String>,
}

#[derive(Deserialize)]
struct FormatTransitionKeyReq {
    #[serde(rename = "axisId")]
    axis_id: String,
    #[serde(default)]
    from: Option<String>,
    to: String,
    event: String,
}

#[derive(Deserialize)]
struct AnalyzeStateMachineReq {
    block: InputStateTransitionsBlock,
    #[serde(default)]
    options: StateMachineAnalysisOptions,
}

#[derive(Deserialize)]
struct MatchesCellReq {
    #[serde(default)]
    cell: Option<InputConditionCell>,
    #[serde(rename = "selectedValue")]
    selected_value: String,
}

#[derive(Deserialize)]
struct EvaluateDecisionTableReq {
    block: InputDecisionTableBlock,
    #[serde(rename = "selectedValues")]
    selected_values: Vec<Option<String>>,
}

#[derive(Deserialize)]
struct VerifyAcceptanceReq {
    doc: InputSpecDocLite,
    #[serde(rename = "relatedDocs", default)]
    related_docs: Vec<InputSpecDocLite>,
}

#[derive(Deserialize)]
struct DiffDecisionTableReq {
    before: InputDecisionTableBlock,
    after: InputDecisionTableBlock,
    #[serde(default)]
    options: DecisionTableBehaviorDiffOptions,
}

#[derive(Deserialize)]
struct DiffStateMachineReq {
    before: InputStateTransitionsBlock,
    after: InputStateTransitionsBlock,
    #[serde(default)]
    options: StateMachineAnalysisOptions,
}

#[derive(Deserialize)]
struct DiffPermissionMatrixReq {
    before: InputPermissionMatrixBlock,
    after: InputPermissionMatrixBlock,
}

#[derive(Deserialize)]
struct DiffSpecBehaviorReq {
    before: InputSpecDocLite,
    after: InputSpecDocLite,
    #[serde(default)]
    options: SpecBehaviorDiffOptions,
}

#[derive(Deserialize)]
struct ExtractOracleReq {
    doc: InputSpecDocLite,
    #[serde(rename = "stateMachine", default)]
    state_machine: StateMachineAnalysisOptions,
}

#[derive(Deserialize)]
struct ValidateJsonSchemaReq {
    schema: JsonValue,
    value: JsonValue,
    #[serde(rename = "rootPath", default = "default_root_path")]
    root_path: String,
    #[serde(default)]
    locale: Option<String>,
}

fn default_root_path() -> String {
    "$".to_owned()
}

pub fn dispatch_logic_op(op: &str, payload: &str) -> Option<String> {
    let out = match op {
        "logic.contract_changes" => match serde_json::from_str::<[JsonValue; 2]>(payload) {
            Ok([before, after]) => to_json(&jiku_engine::logic::contracts::compare(&before, &after)),
            Err(e) => err_json(e),
        },
        "logic.build_state_machine_model" => {
            match serde_json::from_str::<InputStateTransitionsBlock>(payload) {
                Ok(block) => to_json(&build_state_machine_model(&block)),
                Err(e) => err_json(e),
            }
        }
        "logic.initial_state_machine_snapshot" => {
            match serde_json::from_str::<InputStateTransitionsBlock>(payload) {
                Ok(block) => to_json(&initial_state_machine_snapshot(&block)),
                Err(e) => err_json(e),
            }
        }
        "logic.evaluate_state_machine" => {
            match serde_json::from_str::<EvaluateStateMachineReq>(payload) {
                Ok(req) => to_json(&evaluate_state_machine(&req.block, &req.snapshot)),
                Err(e) => err_json(e),
            }
        }
        "logic.apply_state_transition" => {
            match serde_json::from_str::<ApplyStateTransitionReq>(payload) {
                Ok(req) => to_json(&apply_state_transition(
                    &req.block,
                    &req.snapshot,
                    &req.axis_id,
                    &req.event,
                    req.to.as_deref(),
                )),
                Err(e) => err_json(e),
            }
        }
        "logic.format_state_transition_key" => {
            match serde_json::from_str::<FormatTransitionKeyReq>(payload) {
                Ok(req) => to_json(&format_state_transition_key(
                    &req.axis_id,
                    req.from.as_deref(),
                    &req.to,
                    &req.event,
                )),
                Err(e) => err_json(e),
            }
        }
        "logic.declared_state_machine_invariants" => {
            match serde_json::from_str::<InputStateTransitionsBlock>(payload) {
                Ok(block) => to_json(&declared_state_machine_invariants(&block)),
                Err(e) => err_json(e),
            }
        }
        "logic.analyze_state_machine" => {
            match serde_json::from_str::<AnalyzeStateMachineReq>(payload) {
                Ok(req) => to_json(&analyze_state_machine_full(&req.block, &req.options)),
                Err(e) => err_json(e),
            }
        }
        "logic.analyze_state_machine_symbolic" => {
            #[derive(Deserialize)]
            struct Req {
                block: InputStateTransitionsBlock,
                #[serde(default)]
                options: SymbolicStateOptions,
            }
            match serde_json::from_str::<Req>(payload) {
                Ok(req) => to_json(&analyze_state_machine_symbolic(&req.block, &req.options)),
                Err(e) => err_json(e),
            }
        }
        "logic.is_decision_wildcard" => {
            match serde_json::from_str::<InputConditionCell>(payload) {
                Ok(cell) => to_json(&is_decision_wildcard(&cell)),
                Err(e) => err_json(e),
            }
        }
        "logic.matches_decision_condition_cell" => {
            match serde_json::from_str::<MatchesCellReq>(payload) {
                Ok(req) => to_json(&matches_decision_condition_cell(
                    req.cell.as_ref(),
                    &req.selected_value,
                )),
                Err(e) => err_json(e),
            }
        }
        "logic.collect_condition_choices" => {
            match serde_json::from_str::<InputDecisionTableBlock>(payload) {
                Ok(block) => to_json(&collect_condition_choices(&block)),
                Err(e) => err_json(e),
            }
        }
        "logic.evaluate_decision_table" => {
            match serde_json::from_str::<EvaluateDecisionTableReq>(payload) {
                Ok(req) => to_json(&evaluate_decision_table_full(
                    &req.block,
                    &req.selected_values,
                )),
                Err(e) => err_json(e),
            }
        }
        "logic.detect_decision_table_gaps" => {
            match serde_json::from_str::<InputDecisionTableBlock>(payload) {
                Ok(block) => to_json(&detect_decision_table_gaps_full(&block)),
                Err(e) => err_json(e),
            }
        }
        "logic.detect_decision_table_conflicts" => {
            match serde_json::from_str::<InputDecisionTableBlock>(payload) {
                Ok(block) => to_json(&detect_decision_table_conflicts_full(&block)),
                Err(e) => err_json(e),
            }
        }
        "logic.analyze_decision_table_symbolic" => {
            #[derive(Deserialize)]
            struct Req {
                block: InputDecisionTableBlock,
                #[serde(default)]
                options: SymbolicDecisionOptions,
            }
            match serde_json::from_str::<Req>(payload) {
                Ok(req) => to_json(&analyze_decision_table_symbolic(&req.block, &req.options)),
                Err(e) => err_json(e),
            }
        }
        "logic.check_decision_table_equivalence" => {
            #[derive(Deserialize)]
            struct Req {
                before: InputDecisionTableBlock,
                after: InputDecisionTableBlock,
                #[serde(default)]
                options: SymbolicDecisionOptions,
            }
            match serde_json::from_str::<Req>(payload) {
                Ok(req) => to_json(&check_decision_table_equivalence(
                    &req.before,
                    &req.after,
                    &req.options,
                )),
                Err(e) => err_json(e),
            }
        }
        "logic.verify_acceptance_against_decision_tables" => {
            match serde_json::from_str::<VerifyAcceptanceReq>(payload) {
                Ok(req) => to_json(&verify_acceptance_against_decision_tables(
                    &req.doc,
                    &req.related_docs,
                )),
                Err(e) => err_json(e),
            }
        }
        "logic.diff_decision_table_behavior" => {
            match serde_json::from_str::<DiffDecisionTableReq>(payload) {
                Ok(req) => to_json(&diff_decision_table_behavior(
                    &req.before,
                    &req.after,
                    &req.options,
                )),
                Err(e) => err_json(e),
            }
        }
        "logic.diff_state_machine_behavior" => {
            match serde_json::from_str::<DiffStateMachineReq>(payload) {
                Ok(req) => to_json(&diff_state_machine_behavior(
                    &req.before,
                    &req.after,
                    &req.options,
                )),
                Err(e) => err_json(e),
            }
        }
        "logic.diff_permission_matrix_behavior" => {
            match serde_json::from_str::<DiffPermissionMatrixReq>(payload) {
                Ok(req) => to_json(&diff_permission_matrix_behavior(&req.before, &req.after)),
                Err(e) => err_json(e),
            }
        }
        "logic.diff_spec_behavior" => {
            match serde_json::from_str::<DiffSpecBehaviorReq>(payload) {
                Ok(req) => to_json(&diff_spec_behavior(&req.before, &req.after, &req.options)),
                Err(e) => err_json(e),
            }
        }
        "logic.extract_spec_test_oracle" => {
            match serde_json::from_str::<ExtractOracleReq>(payload) {
                Ok(req) => to_json(&extract_spec_test_oracle(&req.doc, &req.state_machine)),
                Err(e) => err_json(e),
            }
        }
        "logic.verify_cross_block" => {
            match serde_json::from_str::<VerifyAcceptanceReq>(payload) {
                Ok(req) => to_json(&jiku_engine::logic::cross_block::verify_cross_block(
                    &req.doc,
                    &req.related_docs,
                )),
                Err(e) => err_json(e),
            }
        }
        "logic.suggest_spec_repairs" => {
            match serde_json::from_str::<VerifyAcceptanceReq>(payload) {
                Ok(req) => to_json(&jiku_engine::logic::repair::suggest_spec_repairs(
                    &req.doc,
                    &req.related_docs,
                )),
                Err(e) => err_json(e),
            }
        }
        "logic.synthesize_diff_tests" => {
            #[derive(Deserialize)]
            struct SynthReq {
                before: InputSpecDocLite,
                after: InputSpecDocLite,
            }
            match serde_json::from_str::<SynthReq>(payload) {
                Ok(req) => to_json(&jiku_engine::logic::repair::synthesize_diff_tests(
                    &req.before,
                    &req.after,
                )),
                Err(e) => err_json(e),
            }
        }
        "logic.verify_spec_formal" => {
            #[derive(Deserialize)]
            struct VerifyFormalReq {
                doc: InputSpecDocLite,
                #[serde(rename = "relatedDocs", default)]
                related_docs: Vec<InputSpecDocLite>,
                #[serde(rename = "includeRepairs", default = "default_true")]
                include_repairs: bool,
            }
            fn default_true() -> bool {
                true
            }
            match serde_json::from_str::<VerifyFormalReq>(payload) {
                Ok(req) => to_json(&jiku_engine::logic::repair::build_formal_verification_summary(
                    &req.doc,
                    &req.related_docs,
                    req.include_repairs,
                )),
                Err(e) => err_json(e),
            }
        }
        "schema.validate" => match serde_json::from_str::<ValidateJsonSchemaReq>(payload) {
            Ok(req) => {
                let locale_en = req
                    .locale
                    .as_deref()
                    .map(|l| !jiku_engine::Locale::parse(l).is_ja())
                    .unwrap_or(false);
                to_json(&validate_json_schema_example_with_locale(
                    &req.schema,
                    &req.value,
                    &req.root_path,
                    locale_en,
                ))
            }
            Err(e) => err_json(e),
        },
        _ => return None,
    };
    Some(out)
}
