//! Normalize native blocks to the same input model used by the WASM review.
use crate::logic::{InputSpecDocLite, acceptance_oracle::diff_spec_behavior, contracts};
use crate::{SpecBlock, ValidationResult};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Finding {
    pub impact: String,
    pub reason: String,
    pub block_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
    #[serde(default)]
    pub side: String,
    pub example: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trace: Option<Value>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Review {
    #[serde(default)]
    pub policy_version: u8,
    pub impact: String,
    pub complete: bool,
    pub unchecked: Vec<String>,
    pub approvals: Vec<String>,
    pub findings: Vec<Finding>,
}

fn normalize(block: &SpecBlock) -> Value {
    let mut v = json!(block);
    match block {
        SpecBlock::StateTransitions(s) => {
            fn states(axis: &mut Value) {
                if let Some(items) = axis["states"].as_array_mut() {
                    for item in items {
                        *item = json!({"name":item});
                    }
                }
            }
            states(&mut v);
            for axis in v["axes"].as_array_mut().unwrap() {
                states(axis);
            }
            fn cond_json(c: &crate::model::StateCondition) -> Value {
                let mut out = json!({});
                if !c.states.is_empty() {
                    out["states"] = json!(c.states);
                }
                if !c.flags.is_empty() {
                    out["flags"] = json!(c.flags);
                }
                if !c.axes.is_empty() {
                    out["axes"] = json!(c.axes);
                }
                out
            }
            v["invariants"] = Value::Array(
                s.invariants
                    .iter()
                    .map(|inv| {
                        let mut obj = json!({"id": inv.id});
                        let mut forbid = json!({});
                        if !inv.forbid_states.is_empty() {
                            forbid["states"] = json!(inv.forbid_states);
                        }
                        if !inv.forbid_flags.is_empty() {
                            forbid["flags"] = json!(inv.forbid_flags);
                        }
                        if !inv.forbid_axes.is_empty() {
                            forbid["axes"] = json!(inv.forbid_axes);
                        }
                        if forbid.as_object().is_some_and(|m| !m.is_empty()) {
                            obj["forbid"] = forbid;
                        }
                        if let Some((target, requires)) = &inv.precedence {
                            obj["precedence"] = json!({
                                "target": cond_json(target),
                                "requires": cond_json(requires),
                            });
                        }
                        if let Some((from, target)) = &inv.eventually {
                            obj["eventually"] = json!({
                                "from": cond_json(from),
                                "target": cond_json(target),
                            });
                        }
                        if let Some((when, forbid_after)) = &inv.irreversible {
                            let mut ir = json!({ "when": cond_json(when) });
                            if let Some(fa) = forbid_after {
                                ir["forbid_after"] = cond_json(fa);
                            }
                            obj["irreversible"] = ir;
                        }
                        obj
                    })
                    .collect(),
            );
        }
        SpecBlock::ApiOperation(op) => {
            v["request_body"] = json!({"content":op.request_body,"required":op.body_required});
            for (code, media) in &op.responses {
                v["responses"][code] = json!({"content":media});
            }
        }
        _ => {}
    }
    v
}

fn doc(v: &crate::SpecDocument) -> InputSpecDocLite {
    InputSpecDocLite {
        spec_key: String::new(),
        title: String::new(),
        blocks: v.blocks.iter().map(normalize).collect(),
    }
}

impl Review {
    pub fn empty() -> Self {
        Self {
            impact: "unchanged".into(),
            complete: true,
            policy_version: 1,
            unchecked: [
                "markdown_prose",
                "implementation",
                "full_schema_compatibility",
            ]
            .map(str::to_owned)
            .to_vec(),
            approvals: vec![],
            findings: vec![],
        }
    }
    fn add(&mut self, impact: &str, reason: &str, id: &str, example: String) {
        if impact == "incomplete" {
            self.complete = false;
            if !self.unchecked.iter().any(|r| r == reason) {
                self.unchecked.push(reason.into());
            }
        }
        if matches!(
            reason,
            "permission_escalated"
                | "permission_grant_added"
                | "permission_condition_changed"
                | "invariant_removed"
                | "invariant_changed"
        ) && !self.approvals.iter().any(|r| r == reason)
        {
            self.approvals.push(reason.into());
        }
        let rank = |s: &str| match s {
            "breaking" => 3,
            "incomplete" => 2,
            "impact" => 1,
            _ => 0,
        };
        if rank(impact) > rank(&self.impact) {
            self.impact = impact.into();
        }
        self.findings.push(Finding {
            impact: impact.into(),
            reason: reason.into(),
            block_id: id.into(),
            side: "after".into(),
            line: None,
            file: None,
            example,
            trace: None,
        });
    }
    pub(crate) fn check_inputs(&mut self, before: &ValidationResult, after: &ValidationResult) {
        for (side, v) in [("before", before), ("after", after)] {
            if !v.valid && v.document.is_some() {
                self.add("incomplete", "invalid_source", "", side.into());
            }
            if !v.tbd_items.is_empty() {
                self.add("incomplete", "unresolved_tbd", "", side.into());
            }
        }
    }
    pub(crate) fn compare(
        before: Option<&crate::SpecDocument>,
        after: Option<&crate::SpecDocument>,
        changed: bool,
    ) -> Self {
        let mut r = Self::empty();
        let (Some(before), Some(after)) = (before, after) else {
            for (side, v) in [("before", before), ("after", after)] {
                if v.is_none() {
                    r.add("incomplete", "invalid_source", "", side.into());
                }
            }
            return r;
        };
        let old = doc(before);
        let new = doc(after);
        let behavior = diff_spec_behavior(&old, &new, &Default::default());
        let same = |a: &Value, b: &Value| a["id"] == b["id"] && a["type"] == b["type"];
        for a in &old.blocks {
            let id = a["id"].as_str().unwrap_or_default();
            let Some(b) = new.blocks.iter().find(|b| same(a, b)) else {
                let start = r.findings.len();
                r.add("breaking", "block_removed", id, a["type"].to_string());
                if a["type"] == "state_transitions" || a["type"] == "permission_matrix" {
                    for c in contracts::compare(a, &Value::Null) {
                        r.add(c.impact, c.reason, id, c.example);
                    }
                }
                for f in &mut r.findings[start..] {
                    f.side = "before".into();
                }
                continue;
            };
            if a == b {
                continue;
            }
            for c in contracts::compare(a, b) {
                r.add(c.impact, c.reason, id, c.example);
                r.findings.last_mut().unwrap().trace = c.trace;
            }
            if a["type"] == "api_operation" {
                if a["method"] != b["method"] || a["path"] != b["path"] {
                    r.add(
                        "breaking",
                        "api_contract_removed",
                        id,
                        format!(
                            "{} {} → {} {}",
                            a["method"], a["path"], b["method"], b["path"]
                        ),
                    );
                }
                for code in a["responses"]
                    .as_object()
                    .into_iter()
                    .flat_map(|o| o.keys())
                {
                    if b["responses"].get(code).is_none() {
                        r.add(
                            "breaking",
                            "api_contract_removed",
                            id,
                            format!("Removed response {code}"),
                        );
                    }
                }
                if b["body_required"] == true && a["body_required"] != true {
                    r.add(
                        "breaking",
                        "api_contract_removed",
                        id,
                        "Required request body".into(),
                    );
                }
                for p in b["parameters"].as_array().into_iter().flatten() {
                    if p["required"] == true
                        && !a["parameters"].as_array().into_iter().flatten().any(|q| {
                            q["name"] == p["name"] && q["in"] == p["in"] && q["required"] == true
                        })
                    {
                        r.add(
                            "breaking",
                            "api_contract_removed",
                            id,
                            format!("Required {} parameter {}", p["in"], p["name"]),
                        );
                    }
                }
            }
        }
        for d in behavior.decision_tables {
            let id = &d.block_id;
            let inputs = |v: &[String]| {
                d.condition_labels
                    .iter()
                    .zip(v)
                    .map(|(k, v)| format!("{k}={v}"))
                    .collect::<Vec<_>>()
                    .join(", ")
            };
            if !d.comparable {
                r.add(
                    "incomplete",
                    d.reason.as_deref().unwrap_or("uncomparable"),
                    id,
                    d.condition_labels.join(", "),
                );
            }
            for c in d.newly_uncovered {
                r.add("breaking", "coverage_lost", id, inputs(&c.inputs));
            }
            for c in d.added_conflicts {
                r.add("breaking", "conflicting_rules", id, inputs(&c.witness));
            }
            for c in d.changed_outcomes {
                r.add(
                    "impact",
                    "outcome_changed",
                    id,
                    format!(
                        "{} · {} → {}",
                        inputs(&c.inputs),
                        c.before_outcomes.concat().join(", "),
                        c.after_outcomes.concat().join(", ")
                    ),
                );
            }
            for c in d.newly_covered {
                r.add("impact", "coverage_added", id, inputs(&c.inputs));
            }
        }
        for s in behavior.state_machines {
            let id = &s.block_id;
            if s.truncated {
                r.add("incomplete", "state_space_truncated", id, s.block_title);
            }
            for v in s.newly_violated_invariants {
                let steps = v
                    .trace
                    .iter()
                    .map(|t| t.event.as_str())
                    .collect::<Vec<_>>()
                    .join(" → ");
                r.add(
                    "breaking",
                    "invariant_violated",
                    id,
                    format!("{} · {steps}", v.invariant_id),
                );
                r.findings.last_mut().unwrap().trace = Some(json!(v.trace));
            }
            for state in s.newly_deadlocked {
                r.add("breaking", "deadlock", id, json!(state).to_string());
            }
            for t in s
                .removed_transitions
                .into_iter()
                .chain(s.newly_unreachable_transitions)
            {
                r.add("breaking", "transition_lost", id, t.key);
            }
        }
        for pm in behavior.permission_matrices {
            for c in pm.changes {
                let prev = c.before_level.as_deref().unwrap_or("—");
                let next = c.after_level.as_deref().unwrap_or("—");
                let (impact, reason) = match (prev, next) {
                    ("allow", _) => ("breaking", "permission_revoked"),
                    (_, "allow") | ("deny" | "—", "conditional") => {
                        ("impact", "permission_escalated")
                    }
                    _ => ("impact", "permission_changed"),
                };
                r.add(
                    impact,
                    reason,
                    &pm.block_id,
                    format!("{} · {} · {prev} → {next}", c.role_id, c.action),
                );
            }
        }
        for b in &new.blocks {
            let id = b["id"].as_str().unwrap_or_default();
            let prev = old.blocks.iter().find(|a| same(a, b));
            if prev.is_none() && b["type"] == "permission_matrix" {
                r.add("impact", "block_added", id, b["type"].to_string());
                for c in contracts::compare(&Value::Null, b) {
                    r.add(c.impact, c.reason, id, c.example);
                }
            }
            if prev != Some(b) && !r.findings.iter().any(|f| f.block_id == id) {
                r.add(
                    "impact",
                    if prev.is_none() {
                        "block_added"
                    } else {
                        "definition_changed"
                    },
                    id,
                    b["type"].to_string(),
                );
            }
        }
        if changed && r.findings.is_empty() {
            r.add("impact", "metadata_changed", "", String::new());
        }
        r
    }
}
