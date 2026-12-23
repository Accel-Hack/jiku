//! Additional checks on an approved contract, shared by native and WASM reviews.
use super::{InputStateTransitionsBlock, state_machine::diff_state_machine_behavior};
use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeSet;

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
pub struct Change {
    pub impact: &'static str,
    pub reason: &'static str,
    pub example: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trace: Option<Value>,
}
type Changes = Vec<Change>;

fn change(impact: &'static str, reason: &'static str, example: String) -> Change {
    Change {
        impact,
        reason,
        example,
        trace: None,
    }
}
fn keys(value: &Value) -> impl Iterator<Item = &String> {
    value.as_object().into_iter().flat_map(|o| o.keys())
}
fn list(value: &Value) -> &[Value] {
    value.as_array().map(Vec::as_slice).unwrap_or_default()
}

pub fn compare(old: &Value, new: &Value) -> Changes {
    let mut changes = Vec::new();
    if old["type"] == "permission_matrix" || new["type"] == "permission_matrix" {
        permissions(old, new, &mut changes);
        return changes;
    }
    match old["type"].as_str() {
        Some("state_transitions") => protect(old, new, &mut changes),
        Some("api_operation") => {
            media(
                &old["request_body"]["content"],
                &new["request_body"]["content"],
                "request",
                false,
                &mut changes,
            );
            for status in keys(&old["responses"]) {
                if let Some(response) = new["responses"].get(status) {
                    media(
                        &old["responses"][status]["content"],
                        &response["content"],
                        &format!("response {status}"),
                        true,
                        &mut changes,
                    );
                }
            }
        }
        _ => {}
    }
    changes
}

// Missing blocks have no trusted identity. Report both sides independently.
fn permissions(old: &Value, new: &Value, changes: &mut Changes) {
    if old.is_null() || new.is_null() {
        let (block, reason) = if old.is_null() {
            (new, "permission_grant_added")
        } else {
            (old, "permission_grant_removed")
        };
        for action in list(&block["actions"]) {
            let name = action["action"].as_str().unwrap_or_default();
            let resource = action["resource"].as_str().unwrap_or("—");
            for role in keys(&action["permissions"]) {
                let level = action["permissions"][role].as_str().unwrap_or_default();
                if matches!(level, "allow" | "conditional") {
                    changes.push(change(
                        "impact",
                        reason,
                        format!("{role} · {name} · {resource} · {level}"),
                    ));
                }
            }
        }
    }
    // A renamed action, resource or matrix no longer carries the approved
    // condition under its original key. Do not guess a replacement by title.
    for action in list(&old["actions"]) {
        let next = list(&new["actions"])
            .iter()
            .find(|n| n["action"] == action["action"] && n["resource"] == action["resource"])
            .unwrap_or(&Value::Null);
        if action["condition"] != next["condition"] {
            let name = action["action"].as_str().unwrap_or_default();
            let resource = action["resource"].as_str().unwrap_or("—");
            let before = action["condition"].as_str().unwrap_or("—");
            let after = next["condition"].as_str().unwrap_or("—");
            changes.push(change(
                "impact",
                "permission_condition_changed",
                format!("{name} · {resource} · {before} → {after}"),
            ));
        }
    }
}

fn invariant_body_same(a: &Value, b: &Value) -> bool {
    a["forbid"] == b["forbid"]
        && a["precedence"] == b["precedence"]
        && a["eventually"] == b["eventually"]
        && a["irreversible"] == b["irreversible"]
}

fn protect(old: &Value, new: &Value, changes: &mut Changes) {
    let mut edited = BTreeSet::new();
    for inv in list(&old["invariants"]) {
        let next = list(&new["invariants"])
            .iter()
            .find(|i| i["id"] == inv["id"]);
        if next.is_some_and(|i| invariant_body_same(i, inv)) {
            continue;
        }
        let id = inv["id"].as_str().unwrap_or_default();
        edited.insert(id);
        changes.push(change(
            "impact",
            if next.is_some() {
                "invariant_changed"
            } else {
                "invariant_removed"
            },
            id.into(),
        ));
    }
    if edited.is_empty() {
        return;
    }
    let (Ok(before), Ok(mut after)) = (
        serde_json::from_value::<InputStateTransitionsBlock>(old.clone()),
        serde_json::from_value::<InputStateTransitionsBlock>(new.clone()),
    ) else {
        changes.push(change(
            "incomplete",
            "baseline_unmapped",
            old["id"].to_string(),
        ));
        return;
    };
    // Re-run the old predicates on the new graph, including predicates whose ID was reused.
    let missing = before.mode != after.mode
        || before
            .axes
            .iter()
            .flatten()
            .any(|a| !after.axes.iter().flatten().any(|b| a.id == b.id))
        || before
            .flags
            .iter()
            .flatten()
            .any(|a| !after.flags.iter().flatten().any(|b| a.id == b.id));
    if missing {
        changes.push(change("incomplete", "baseline_unmapped", before.id));
        return;
    }
    after.invariants = before.invariants.clone();
    let diff = diff_state_machine_behavior(&before, &after, &Default::default());
    if diff.truncated {
        changes.push(change("incomplete", "baseline_truncated", before.id));
    }
    for v in diff.newly_violated_invariants {
        if edited.contains(v.invariant_id.as_str()) {
            let events = v
                .trace
                .iter()
                .map(|step| step.event.as_str())
                .collect::<Vec<_>>();
            let mut finding = change(
                "breaking",
                "baseline_invariant_violated",
                format!("{} · {}", v.invariant_id, events.join(" → ")),
            );
            finding.trace = Some(serde_json::json!(v.trace));
            changes.push(finding);
        }
    }
}

fn media(old: &Value, new: &Value, path: &str, response: bool, out: &mut Changes) {
    for key in keys(old).chain(keys(new)).collect::<BTreeSet<_>>() {
        let p = format!("{path} {key}");
        if new.get(key).is_none() {
            out.push(change(
                "breaking",
                "api_schema_incompatible",
                format!("{p} removed"),
            ));
        } else if old.get(key).is_some() {
            // Existing requests must fit the new input. New responses must fit the old output.
            let (a, b) = (&old[key]["schema"], &new[key]["schema"]);
            if response {
                subset(b, a, &p, out);
            } else {
                subset(a, b, &p, out);
            }
        }
    }
}

// Check that every value admitted by 'a' is also admitted by 'b' in the supported subset.
fn subset(a: &Value, b: &Value, path: &str, out: &mut Changes) {
    if a == b {
        return;
    }
    let loss = |what: String| {
        change(
            "breaking",
            "api_schema_incompatible",
            format!("{path} · {what}"),
        )
    };
    let unknown = |key: &str| {
        change(
            "incomplete",
            "schema_not_compared",
            format!("{path} · {key}"),
        )
    };
    if !(a.is_object() || a.is_null()) || !(b.is_object() || b.is_null()) {
        out.push(unknown("schema"));
        return;
    }
    for key in keys(a).chain(keys(b)).collect::<BTreeSet<_>>() {
        if a[key] == b[key] {
            continue;
        }
        match key.as_str() {
            "type" if a[key].is_array() || b[key].is_array() => out.push(unknown("type")),
            "type" if !b[key].is_null() && !(a[key] == "integer" && b[key] == "number") => {
                out.push(loss(format!("type {} ⊄ {}", a[key], b[key])))
            }
            "type" | "title" | "description" | "examples" | "example" | "default" => {}
            "required" => {
                for name in list(&b[key]) {
                    if !list(&a[key]).contains(name) {
                        out.push(loss(format!("required {name}")));
                    }
                }
            }
            "enum" => {
                if !b[key].is_null()
                    && (a[key].is_null()
                        || list(&a[key]).iter().any(|v| !list(&b[key]).contains(v)))
                {
                    out.push(loss(format!("enum {} ⊄ {}", a[key], b[key])));
                }
            }
            "minimum" | "maximum" | "exclusiveMinimum" | "exclusiveMaximum" | "minLength"
            | "maxLength" | "minItems" | "maxItems" => {
                if let Some(bound) = b[key].as_f64() {
                    let lower = key.to_lowercase().contains("min");
                    if a[key]
                        .as_f64()
                        .is_none_or(|v| if lower { v < bound } else { v > bound })
                    {
                        out.push(loss(format!("{key} {} ⊄ {}", a[key], b[key])));
                    }
                } else if !b[key].is_null() {
                    out.push(unknown(key));
                }
            }
            "properties" => {
                for field in keys(&b[key]) {
                    subset(
                        &a[key][field],
                        &b[key][field],
                        &format!("{path}.{field}"),
                        out,
                    );
                }
            }
            "items" => subset(&a[key], &b[key], &format!("{path}[]"), out),
            _ => out.push(unknown(key)),
        }
    }
}
