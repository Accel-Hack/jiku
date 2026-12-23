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

fn json_value_type_name(v: &Value) -> &'static str {
    match v {
        Value::Null => "null",
        Value::Bool(_) => "boolean",
        Value::Number(n) => {
            if n.is_i64() || n.is_u64() {
                "integer"
            } else if n.as_f64().is_some_and(|f| f.fract() == 0.0 && f.is_finite()) {
                "integer"
            } else {
                "number"
            }
        }
        Value::String(_) => "string",
        Value::Array(_) => "array",
        Value::Object(_) => "object",
    }
}

fn expand_type_token(tok: &str, out: &mut BTreeSet<&'static str>) -> bool {
    match tok {
        "null" => {
            out.insert("null");
            true
        }
        "boolean" => {
            out.insert("boolean");
            true
        }
        "integer" => {
            out.insert("integer");
            true
        }
        "number" => {
            out.insert("integer");
            out.insert("number");
            true
        }
        "string" => {
            out.insert("string");
            true
        }
        "array" => {
            out.insert("array");
            true
        }
        "object" => {
            out.insert("object");
            true
        }
        _ => false,
    }
}

fn extract_type_set(schema: &Value) -> Option<BTreeSet<&'static str>> {
    if let Some(t) = schema.get("type") {
        let mut set = BTreeSet::new();
        if let Some(s) = t.as_str() {
            return expand_type_token(s, &mut set).then_some(set);
        }
        if let Some(arr) = t.as_array() {
            for item in arr {
                let s = item.as_str()?;
                if !expand_type_token(s, &mut set) {
                    return None;
                }
            }
            return Some(set);
        }
        return None;
    }
    if let Some(vals) = extract_finite_values(schema) {
        let mut set = BTreeSet::new();
        for v in &vals {
            set.insert(json_value_type_name(v));
        }
        return Some(set);
    }
    None
}

fn extract_finite_values(schema: &Value) -> Option<Vec<Value>> {
    let has_const = schema.get("const").is_some();
    let has_enum = schema.get("enum").and_then(Value::as_array).is_some();
    match (has_const, has_enum) {
        (true, false) => Some(vec![schema["const"].clone()]),
        (false, true) => Some(list(&schema["enum"]).to_vec()),
        (true, true) => {
            let c = &schema["const"];
            let e = list(&schema["enum"]);
            if e.contains(c) {
                Some(vec![c.clone()])
            } else {
                Some(Vec::new())
            }
        }
        (false, false) => None,
    }
}

fn strip_key(schema: &Value, remove: &str) -> Value {
    let Some(obj) = schema.as_object() else {
        return schema.clone();
    };
    let mut map = obj.clone();
    map.remove(remove);
    Value::Object(map)
}

fn merge_all_of_branches(base: &Value, branches: &[Value]) -> Option<Value> {
    let mut acc = base.as_object()?.clone();
    for br in branches {
        if br.as_bool() == Some(true) {
            continue;
        }
        if br.as_bool() == Some(false) {
            return Some(Value::Bool(false));
        }
        let obj = br.as_object()?;
        for (k, v) in obj {
            match k.as_str() {
                "title" | "description" | "examples" | "example" | "default" => {}
                "required" => {
                    let mut req: Vec<Value> = acc
                        .get("required")
                        .and_then(Value::as_array)
                        .cloned()
                        .unwrap_or_default();
                    for item in list(v) {
                        if !req.contains(item) {
                            req.push(item.clone());
                        }
                    }
                    acc.insert("required".to_owned(), Value::Array(req));
                }
                "properties" => {
                    let mut props = acc
                        .get("properties")
                        .and_then(Value::as_object)
                        .cloned()
                        .unwrap_or_default();
                    for (pk, pv) in v.as_object()? {
                        if let Some(prev) = props.get(pk) {
                            let merged = merge_all_of_branches(prev, std::slice::from_ref(pv))?;
                            props.insert(pk.clone(), merged);
                        } else {
                            props.insert(pk.clone(), pv.clone());
                        }
                    }
                    acc.insert("properties".to_owned(), Value::Object(props));
                }
                "type" => {
                    if let Some(prev) = acc.get("type") {
                        let sa = extract_type_set(&serde_json::json!({ "type": prev }))?;
                        let sb = extract_type_set(&serde_json::json!({ "type": v }))?;
                        let inter: Vec<Value> = sa
                            .intersection(&sb)
                            .map(|s| Value::String((*s).to_owned()))
                            .collect();
                        if inter.is_empty() {
                            return Some(Value::Bool(false));
                        }
                        if inter.len() == 1 {
                            acc.insert("type".to_owned(), inter[0].clone());
                        } else {
                            acc.insert("type".to_owned(), Value::Array(inter));
                        }
                    } else {
                        acc.insert("type".to_owned(), v.clone());
                    }
                }
                "minimum" | "exclusiveMinimum" | "minLength" | "minItems" | "minProperties" => {
                    let bv = v.as_f64()?;
                    let tightened = acc
                        .get(k)
                        .and_then(Value::as_f64)
                        .map_or(bv, |av| av.max(bv));
                    acc.insert(k.clone(), serde_json::json!(tightened));
                }
                "maximum" | "exclusiveMaximum" | "maxLength" | "maxItems" | "maxProperties" => {
                    let bv = v.as_f64()?;
                    let tightened = acc
                        .get(k)
                        .and_then(Value::as_f64)
                        .map_or(bv, |av| av.min(bv));
                    acc.insert(k.clone(), serde_json::json!(tightened));
                }
                "uniqueItems" => {
                    let prev = acc.get(k).and_then(Value::as_bool).unwrap_or(false);
                    let next = v.as_bool()?;
                    acc.insert(k.clone(), Value::Bool(prev || next));
                }
                "additionalProperties" => {
                    if let Some(prev) = acc.get(k) {
                        if prev.as_bool() == Some(false) || v.as_bool() == Some(false) {
                            acc.insert(k.clone(), Value::Bool(false));
                        } else if prev.as_bool() == Some(true) {
                            acc.insert(k.clone(), v.clone());
                        } else if v.as_bool() == Some(true) {
                            // keep prev
                        } else {
                            let merged = merge_all_of_branches(prev, std::slice::from_ref(v))?;
                            acc.insert(k.clone(), merged);
                        }
                    } else {
                        acc.insert(k.clone(), v.clone());
                    }
                }
                "enum" | "const" => {
                    let prev_vals = extract_finite_values(&Value::Object(acc.clone()));
                    let next_vals = extract_finite_values(br)?;
                    let inter = match prev_vals {
                        Some(pv) => pv.into_iter().filter(|x| next_vals.contains(x)).collect(),
                        None => next_vals,
                    };
                    acc.remove("const");
                    if inter.is_empty() {
                        return Some(Value::Bool(false));
                    }
                    acc.insert("enum".to_owned(), Value::Array(inter));
                }
                "allOf" => {
                    let sub = v.as_array()?;
                    let merged = merge_all_of_branches(&Value::Object(acc), sub)?;
                    if merged.as_bool() == Some(false) {
                        return Some(Value::Bool(false));
                    }
                    acc = merged.as_object()?.clone();
                }
                _ => return None,
            }
        }
    }
    Some(Value::Object(acc))
}

fn branches_pairwise_disjoint(branches: &[Value]) -> bool {
    for i in 0..branches.len() {
        for j in (i + 1)..branches.len() {
            let a = &branches[i];
            let b = &branches[j];
            let type_disjoint = match (extract_type_set(a), extract_type_set(b)) {
                (Some(ta), Some(tb)) => ta.is_disjoint(&tb),
                _ => false,
            };
            let val_disjoint = match (extract_finite_values(a), extract_finite_values(b)) {
                (Some(va), Some(vb)) => !va.iter().any(|x| vb.contains(x)),
                _ => false,
            };
            if !type_disjoint && !val_disjoint {
                return false;
            }
        }
    }
    true
}

fn schema_has_only_checkable_keywords(schema: &Value) -> bool {
    let Some(obj) = schema.as_object() else {
        return schema.is_boolean() || schema.is_null();
    };
    obj.iter().all(|(k, v)| match k.as_str() {
        "type" | "const" | "enum" | "required" | "minimum" | "maximum" | "exclusiveMinimum"
        | "exclusiveMaximum" | "minLength" | "maxLength" | "minItems" | "maxItems"
        | "minProperties" | "maxProperties" | "uniqueItems" | "title" | "description"
        | "examples" | "example" | "default" => true,
        "properties" => v
            .as_object()
            .is_some_and(|m| m.values().all(schema_has_only_checkable_keywords)),
        "items" | "additionalProperties" => schema_has_only_checkable_keywords(v),
        "allOf" | "anyOf" | "oneOf" => v
            .as_array()
            .is_some_and(|arr| arr.iter().all(schema_has_only_checkable_keywords)),
        _ => false,
    })
}

fn value_admitted_by_schema(schema: &Value, value: &Value) -> bool {
    if let Some(b) = schema.as_bool() {
        return b;
    }
    let Some(obj) = schema.as_object() else {
        return true;
    };
    if let Some(allowed) = extract_type_set(schema) {
        if !allowed.contains(json_value_type_name(value)) {
            return false;
        }
    }
    if let Some(vals) = extract_finite_values(schema) {
        if !vals.contains(value) {
            return false;
        }
    }
    if let Some(all_of) = obj.get("allOf").and_then(Value::as_array) {
        if !all_of.iter().all(|s| value_admitted_by_schema(s, value)) {
            return false;
        }
    }
    if let Some(any_of) = obj.get("anyOf").and_then(Value::as_array) {
        if !any_of.iter().any(|s| value_admitted_by_schema(s, value)) {
            return false;
        }
    }
    if let Some(one_of) = obj.get("oneOf").and_then(Value::as_array) {
        if one_of
            .iter()
            .filter(|s| value_admitted_by_schema(s, value))
            .count()
            != 1
        {
            return false;
        }
    }
    if let Some(n) = value.as_f64() {
        if let Some(m) = obj.get("minimum").and_then(Value::as_f64) {
            if n < m {
                return false;
            }
        }
        if let Some(m) = obj.get("maximum").and_then(Value::as_f64) {
            if n > m {
                return false;
            }
        }
        if let Some(m) = obj.get("exclusiveMinimum").and_then(Value::as_f64) {
            if n <= m {
                return false;
            }
        }
        if let Some(m) = obj.get("exclusiveMaximum").and_then(Value::as_f64) {
            if n >= m {
                return false;
            }
        }
    }
    if let Some(s) = value.as_str() {
        let len = s.chars().count() as f64;
        if let Some(m) = obj.get("minLength").and_then(Value::as_f64) {
            if len < m {
                return false;
            }
        }
        if let Some(m) = obj.get("maxLength").and_then(Value::as_f64) {
            if len > m {
                return false;
            }
        }
    }
    if let Some(arr) = value.as_array() {
        let len = arr.len() as f64;
        if let Some(m) = obj.get("minItems").and_then(Value::as_f64) {
            if len < m {
                return false;
            }
        }
        if let Some(m) = obj.get("maxItems").and_then(Value::as_f64) {
            if len > m {
                return false;
            }
        }
        if obj.get("uniqueItems").and_then(Value::as_bool) == Some(true) {
            for i in 0..arr.len() {
                for j in (i + 1)..arr.len() {
                    if arr[i] == arr[j] {
                        return false;
                    }
                }
            }
        }
        if let Some(items_schema) = obj.get("items") {
            if !arr.iter().all(|x| value_admitted_by_schema(items_schema, x)) {
                return false;
            }
        }
    }
    if let Some(map) = value.as_object() {
        let len = map.len() as f64;
        if let Some(m) = obj.get("minProperties").and_then(Value::as_f64) {
            if len < m {
                return false;
            }
        }
        if let Some(m) = obj.get("maxProperties").and_then(Value::as_f64) {
            if len > m {
                return false;
            }
        }
        for req in list(obj.get("required").unwrap_or(&Value::Null)) {
            if let Some(rk) = req.as_str() {
                if !map.contains_key(rk) {
                    return false;
                }
            }
        }
        let props = obj.get("properties").and_then(Value::as_object);
        let addl = obj.get("additionalProperties");
        for (k, v) in map {
            if let Some(ps) = props.and_then(|p| p.get(k)) {
                if !value_admitted_by_schema(ps, v) {
                    return false;
                }
            } else if let Some(addl_s) = addl {
                if !value_admitted_by_schema(addl_s, v) {
                    return false;
                }
            }
        }
    }
    true
}

// Check that every value admitted by 'a' is also admitted by 'b' in the supported subset.
fn subset(a: &Value, b: &Value, path: &str, out: &mut Changes) {
    subset_rec(a, b, path, out, 0);
}

fn subset_rec(a: &Value, b: &Value, path: &str, out: &mut Changes, depth: usize) {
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
    if depth > 12 {
        out.push(unknown("depth"));
        return;
    }
    // Boolean schema handling: `false` = empty set (bottom), `true` = unconstrained `{}` (top).
    if a.as_bool() == Some(false) || b.as_bool() == Some(true) {
        return;
    }
    if b.as_bool() == Some(false) {
        out.push(loss("schema ⊄ false".to_owned()));
        return;
    }
    let empty_obj = Value::Object(serde_json::Map::new());
    let a = if a.as_bool() == Some(true) {
        &empty_obj
    } else {
        a
    };
    if !(a.is_object() || a.is_null()) || !(b.is_object() || b.is_null()) {
        out.push(unknown("schema"));
        return;
    }

    // Combinators: allOf / anyOf / oneOf
    if let Some(b_all) = b.get("allOf").and_then(Value::as_array) {
        let b_rest = strip_key(b, "allOf");
        if !b_rest.as_object().is_none_or(|m| m.is_empty()) {
            subset_rec(a, &b_rest, path, out, depth + 1);
        }
        for branch in b_all {
            subset_rec(a, branch, path, out, depth + 1);
        }
        return;
    }
    if let Some(a_all) = a.get("allOf").and_then(Value::as_array) {
        let a_rest = strip_key(a, "allOf");
        if let Some(merged) = merge_all_of_branches(&a_rest, a_all) {
            subset_rec(&merged, b, path, out, depth + 1);
            return;
        }
        // Sound sufficient check: if any branch already implies `b`, `allOf` implies `b`.
        for branch in a_all {
            let mut probe = Vec::new();
            subset_rec(branch, b, path, &mut probe, depth + 1);
            if probe.is_empty() {
                return;
            }
        }
        out.push(unknown("allOf"));
        return;
    }
    if let Some(a_any) = a.get("anyOf").and_then(Value::as_array) {
        let a_rest = strip_key(a, "anyOf");
        for branch in a_any {
            if let Some(merged) = merge_all_of_branches(&a_rest, std::slice::from_ref(branch)) {
                subset_rec(&merged, b, path, out, depth + 1);
            } else {
                subset_rec(branch, b, path, out, depth + 1);
            }
        }
        return;
    }
    if let Some(a_one) = a.get("oneOf").and_then(Value::as_array) {
        let a_rest = strip_key(a, "oneOf");
        let mut sub_changes = Vec::new();
        for branch in a_one {
            if let Some(merged) = merge_all_of_branches(&a_rest, std::slice::from_ref(branch)) {
                subset_rec(&merged, b, path, &mut sub_changes, depth + 1);
            } else {
                subset_rec(branch, b, path, &mut sub_changes, depth + 1);
            }
        }
        if sub_changes.is_empty() {
            return;
        }
        if branches_pairwise_disjoint(a_one) {
            out.extend(sub_changes);
        } else {
            out.push(unknown("oneOf"));
        }
        return;
    }
    if (b.get("anyOf").is_some() || b.get("oneOf").is_some())
        && a.get("type")
            .and_then(Value::as_array)
            .is_some_and(|arr| arr.len() >= 2)
    {
        if let Some(types) = a.get("type").and_then(Value::as_array) {
            for t in types {
                let mut single = a.clone();
                if let Some(m) = single.as_object_mut() {
                    m.insert("type".to_owned(), t.clone());
                }
                subset_rec(&single, b, path, out, depth + 1);
            }
            return;
        }
    }
    if let Some(b_any) = b.get("anyOf").and_then(Value::as_array) {
        let b_rest = strip_key(b, "anyOf");
        if !b_rest.as_object().is_none_or(|m| m.is_empty()) {
            subset_rec(a, &b_rest, path, out, depth + 1);
        }
        if let Some(a_vals) = extract_finite_values(a) {
            if b_any.iter().all(schema_has_only_checkable_keywords) {
                for val in &a_vals {
                    if !b_any.iter().any(|br| value_admitted_by_schema(br, val)) {
                        out.push(loss(format!("value {val} ⊄ anyOf")));
                    }
                }
                return;
            }
        }
        let mut any_incomplete = false;
        for branch in b_any {
            let mut probe = Vec::new();
            subset_rec(a, branch, path, &mut probe, depth + 1);
            if probe.is_empty() {
                return;
            }
            if probe.iter().any(|c| c.impact == "incomplete") {
                any_incomplete = true;
            }
        }
        if any_incomplete {
            out.push(unknown("anyOf"));
        } else {
            out.push(loss("schema ⊄ anyOf".to_owned()));
        }
        return;
    }
    if let Some(b_one) = b.get("oneOf").and_then(Value::as_array) {
        let b_rest = strip_key(b, "oneOf");
        if !b_rest.as_object().is_none_or(|m| m.is_empty()) {
            subset_rec(a, &b_rest, path, out, depth + 1);
        }
        if let Some(a_vals) = extract_finite_values(a) {
            if b_one.iter().all(schema_has_only_checkable_keywords) {
                for val in &a_vals {
                    let hits = b_one
                        .iter()
                        .filter(|br| value_admitted_by_schema(br, val))
                        .count();
                    if hits != 1 {
                        out.push(loss(format!("value {val} matches {hits} oneOf branch(es)")));
                    }
                }
                return;
            }
        }
        if !branches_pairwise_disjoint(b_one) {
            out.push(unknown("oneOf"));
            return;
        }
        let mut any_incomplete = false;
        for branch in b_one {
            let mut probe = Vec::new();
            subset_rec(a, branch, path, &mut probe, depth + 1);
            if probe.is_empty() {
                return;
            }
            if probe.iter().any(|c| c.impact == "incomplete") {
                any_incomplete = true;
            }
        }
        if any_incomplete {
            out.push(unknown("oneOf"));
        } else {
            out.push(loss("schema ⊄ oneOf".to_owned()));
        }
        return;
    }

    // If `a` is a finite value set (`const` / `enum`) and `b` uses only checkable keywords,
    // exact semantic membership decides `a ⊆ b` cleanly (e.g. `const: 5 ⊆ { type: integer, minimum: 1 }`).
    if let Some(a_vals) = extract_finite_values(a) {
        if schema_has_only_checkable_keywords(b) {
            for val in &a_vals {
                if !value_admitted_by_schema(b, val) {
                    out.push(loss(format!("value {val} ⊄ schema")));
                }
            }
            return;
        }
    }

    for key in keys(a).chain(keys(b)).collect::<BTreeSet<_>>() {
        if a[key] == b[key] {
            continue;
        }
        match key.as_str() {
            "type" => {
                if !b[key].is_null() {
                    match (extract_type_set(a), extract_type_set(b)) {
                        (Some(ta), Some(tb)) if ta.is_subset(&tb) => {}
                        (Some(_), Some(_)) => {
                            out.push(loss(format!("type {} ⊄ {}", a[key], b[key])))
                        }
                        (None, Some(_)) => out.push(loss(format!("type {} ⊄ {}", a[key], b[key]))),
                        _ => out.push(unknown("type")),
                    }
                }
            }
            "title" | "description" | "examples" | "example" | "default" => {}
            "required" => {
                for name in list(&b[key]) {
                    if !list(&a[key]).contains(name) {
                        out.push(loss(format!("required {name}")));
                    }
                }
            }
            "enum" | "const" => {
                if let Some(b_vals) = extract_finite_values(b) {
                    match extract_finite_values(a) {
                        Some(a_vals) if a_vals.iter().all(|v| b_vals.contains(v)) => {}
                        _ => out.push(loss(format!("{key} {} ⊄ {}", a[key], b[key]))),
                    }
                }
            }
            "minimum" | "maximum" | "exclusiveMinimum" | "exclusiveMaximum" | "minLength"
            | "maxLength" | "minItems" | "maxItems" | "minProperties" | "maxProperties" => {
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
            "uniqueItems" => {
                if b[key].as_bool() == Some(true) && a[key].as_bool() != Some(true) {
                    out.push(loss("uniqueItems false ⊄ true".to_owned()));
                }
            }
            "additionalProperties" => {
                let b_addl = &b[key];
                let a_addl = &a[key];
                if b_addl.as_bool() == Some(false) {
                    if a_addl.as_bool() != Some(false) {
                        out.push(loss("additionalProperties ⊄ false".to_owned()));
                    }
                    let b_props = b.get("properties").and_then(Value::as_object);
                    for field in keys(&a["properties"]) {
                        if !b_props.is_some_and(|p| p.contains_key(field)) {
                            out.push(loss(format!("additional property '{field}' ⊄ false")));
                        }
                    }
                } else if b_addl.is_object() {
                    if a_addl.is_object() {
                        subset_rec(
                            a_addl,
                            b_addl,
                            &format!("{path}.*"),
                            out,
                            depth + 1,
                        );
                    } else if a_addl.as_bool() != Some(false) {
                        subset_rec(
                            &empty_obj,
                            b_addl,
                            &format!("{path}.*"),
                            out,
                            depth + 1,
                        );
                    }
                    let b_props = b.get("properties").and_then(Value::as_object);
                    for field in keys(&a["properties"]) {
                        if !b_props.is_some_and(|p| p.contains_key(field)) {
                            subset_rec(
                                &a["properties"][field],
                                b_addl,
                                &format!("{path}.{field}"),
                                out,
                                depth + 1,
                            );
                        }
                    }
                }
            }
            "properties" => {
                for field in keys(&b[key]) {
                    subset_rec(
                        &a[key][field],
                        &b[key][field],
                        &format!("{path}.{field}"),
                        out,
                        depth + 1,
                    );
                }
            }
            "items" => subset_rec(&a[key], &b[key], &format!("{path}[]"), out, depth + 1),
            _ => out.push(unknown(key)),
        }
    }
}
