//! Deterministic, zero-dependency JSON Schema subset validator matching
//! `src/specs/json-schema-check.ts` for payload examples and extension schemas.

use serde_json::Value as JsonValue;

const MAX_SCHEMA_DEPTH: usize = 32;

fn matches_json_schema_type(value: &JsonValue, expected: &str) -> bool {
    match expected {
        "null" => value.is_null(),
        "boolean" => value.is_boolean(),
        "string" => value.is_string(),
        "number" => value.as_f64().is_some_and(f64::is_finite),
        "integer" => value
            .as_f64()
            .is_some_and(|n| n.is_finite() && n.fract() == 0.0),
        "array" => value.is_array(),
        "object" => value.is_object(),
        _ => true,
    }
}

fn json_deep_equal(a: &JsonValue, b: &JsonValue) -> bool {
    match (a, b) {
        (JsonValue::Number(na), JsonValue::Number(nb)) => {
            match (na.as_f64(), nb.as_f64()) {
                (Some(fa), Some(fb)) => fa == fb,
                _ => na == nb,
            }
        }
        (JsonValue::Array(aa), JsonValue::Array(bb)) => {
            aa.len() == bb.len() && aa.iter().zip(bb.iter()).all(|(x, y)| json_deep_equal(x, y))
        }
        (JsonValue::Object(oa), JsonValue::Object(ob)) => {
            oa.len() == ob.len()
                && oa
                    .iter()
                    .all(|(k, v)| ob.get(k).is_some_and(|bv| json_deep_equal(v, bv)))
        }
        _ => a == b,
    }
}

fn fmt_num(n: f64) -> String {
    if n == 0.0 {
        "0".to_owned()
    } else if n.fract() == 0.0 && n.abs() < 1e15 {
        format!("{}", n as i64)
    } else {
        n.to_string()
    }
}

fn validate_node(
    schema: &JsonValue,
    value: &JsonValue,
    path: &str,
    depth: usize,
    locale_en: bool,
    errors: &mut Vec<String>,
) {
    if depth > MAX_SCHEMA_DEPTH {
        return;
    }
    if let Some(b) = schema.as_bool() {
        if !b {
            errors.push(if locale_en {
                format!("{path}: schema is false and forbids any value.")
            } else {
                format!("{path}: スキーマが false のため値を許容しません。")
            });
        }
        return;
    }
    let Some(obj) = schema.as_object() else {
        return;
    };

    if obj.get("nullable").and_then(JsonValue::as_bool) == Some(true) && value.is_null() {
        return;
    }

    if let Some(ty_val) = obj.get("type") {
        let allowed: Vec<&str> = match ty_val {
            JsonValue::Array(arr) => arr.iter().filter_map(JsonValue::as_str).collect(),
            JsonValue::String(s) => vec![s.as_str()],
            _ => Vec::new(),
        };
        if !allowed.is_empty()
            && !allowed
                .iter()
                .any(|expected| matches_json_schema_type(value, expected))
        {
            errors.push(if locale_en {
                format!("{path}: type mismatch (expected: {}).", allowed.join(" | "))
            } else {
                format!("{path}: 型が不一致です（期待: {}）。", allowed.join(" | "))
            });
            return;
        }
    }

    if let Some(const_val) = obj.get("const") {
        if !json_deep_equal(value, const_val) {
            let expected = serde_json::to_string(const_val).unwrap_or_default();
            errors.push(if locale_en {
                format!("{path}: value does not match const {expected}.")
            } else {
                format!("{path}: 値が固定値 {expected} と一致しません。")
            });
        }
    }

    if let Some(enum_arr) = obj.get("enum").and_then(JsonValue::as_array) {
        if !enum_arr.iter().any(|cand| json_deep_equal(value, cand)) {
            let formatted: Vec<String> = enum_arr
                .iter()
                .map(|v| serde_json::to_string(v).unwrap_or_default())
                .collect();
            let joined = formatted.join(", ");
            errors.push(if locale_en {
                format!("{path}: value is not in allowed enum ({joined}).")
            } else {
                format!("{path}: 値が許可された列挙値（{joined}）に含まれていません。")
            });
        }
    }

    if let Some(s) = value.as_str() {
        let u16_len = s.encode_utf16().count() as f64;
        if let Some(min_len) = obj.get("minLength").and_then(JsonValue::as_f64) {
            if u16_len < min_len {
                let n = fmt_num(min_len);
                errors.push(if locale_en {
                    format!("{path}: string length is shorter than minLength {n}.")
                } else {
                    format!("{path}: 文字列長が最小値 {n} 未満です。")
                });
            }
        }
        if let Some(max_len) = obj.get("maxLength").and_then(JsonValue::as_f64) {
            if u16_len > max_len {
                let n = fmt_num(max_len);
                errors.push(if locale_en {
                    format!("{path}: string length exceeds maxLength {n}.")
                } else {
                    format!("{path}: 文字列長が最大値 {n} を超えています。")
                });
            }
        }
    }

    if let Some(n) = value.as_f64().filter(|x| x.is_finite()) {
        if let Some(min) = obj.get("minimum").and_then(JsonValue::as_f64) {
            if obj.get("exclusiveMinimum").and_then(JsonValue::as_bool) == Some(true) {
                if n <= min {
                    let m = fmt_num(min);
                    errors.push(if locale_en {
                        format!("{path}: value must be greater than {m}.")
                    } else {
                        format!("{path}: 値が {m} 以下です（超過必須）。")
                    });
                }
            } else if n < min {
                let m = fmt_num(min);
                errors.push(if locale_en {
                    format!("{path}: value is less than minimum {m}.")
                } else {
                    format!("{path}: 値が最小値 {m} 未満です。")
                });
            }
        }
        if let Some(ex_min) = obj.get("exclusiveMinimum").and_then(JsonValue::as_f64) {
            if n <= ex_min {
                let m = fmt_num(ex_min);
                errors.push(if locale_en {
                    format!("{path}: value must be greater than {m}.")
                } else {
                    format!("{path}: 値が {m} 以下です（超過必須）。")
                });
            }
        }
        if let Some(max) = obj.get("maximum").and_then(JsonValue::as_f64) {
            if obj.get("exclusiveMaximum").and_then(JsonValue::as_bool) == Some(true) {
                if n >= max {
                    let m = fmt_num(max);
                    errors.push(if locale_en {
                        format!("{path}: value must be less than {m}.")
                    } else {
                        format!("{path}: 値が {m} 以上です（未満必須）。")
                    });
                }
            } else if n > max {
                let m = fmt_num(max);
                errors.push(if locale_en {
                    format!("{path}: value exceeds maximum {m}.")
                } else {
                    format!("{path}: 値が最大値 {m} を超えています。")
                });
            }
        }
        if let Some(ex_max) = obj.get("exclusiveMaximum").and_then(JsonValue::as_f64) {
            if n >= ex_max {
                let m = fmt_num(ex_max);
                errors.push(if locale_en {
                    format!("{path}: value must be less than {m}.")
                } else {
                    format!("{path}: 値が {m} 以上です（未満必須）。")
                });
            }
        }
    }

    if let Some(arr) = value.as_array() {
        let len = arr.len() as f64;
        if let Some(min_items) = obj.get("minItems").and_then(JsonValue::as_f64) {
            if len < min_items {
                let m = fmt_num(min_items);
                errors.push(if locale_en {
                    format!("{path}: array has fewer than minItems {m}.")
                } else {
                    format!("{path}: 配列要素数が最小値 {m} 未満です。")
                });
            }
        }
        if let Some(max_items) = obj.get("maxItems").and_then(JsonValue::as_f64) {
            if len > max_items {
                let m = fmt_num(max_items);
                errors.push(if locale_en {
                    format!("{path}: array exceeds maxItems {m}.")
                } else {
                    format!("{path}: 配列要素数が最大値 {m} を超えています。")
                });
            }
        }
        if obj.get("uniqueItems").and_then(JsonValue::as_bool) == Some(true) {
            let mut duplicate = false;
            'outer: for i in 0..arr.len() {
                for j in (i + 1)..arr.len() {
                    if json_deep_equal(&arr[i], &arr[j]) {
                        duplicate = true;
                        break 'outer;
                    }
                }
            }
            if duplicate {
                errors.push(if locale_en {
                    format!("{path}: array contains duplicate items (uniqueItems).")
                } else {
                    format!("{path}: 配列要素に重複があります（uniqueItems）。")
                });
            }
        }
        if let Some(items_schema) = obj.get("items") {
            if !items_schema.is_array() {
                for (i, item) in arr.iter().enumerate() {
                    validate_node(
                        items_schema,
                        item,
                        &format!("{path}[{i}]"),
                        depth + 1,
                        locale_en,
                        errors,
                    );
                }
            }
        }
    }

    if let Some(val_obj) = value.as_object() {
        if let Some(req_arr) = obj.get("required").and_then(JsonValue::as_array) {
            for req in req_arr {
                if let Some(req_key) = req.as_str() {
                    if !val_obj.contains_key(req_key) {
                        errors.push(if locale_en {
                            format!("{path}.{req_key}: required property is missing.")
                        } else {
                            format!("{path}.{req_key}: 必須プロパティが欠落しています。")
                        });
                    }
                }
            }
        }
        let props = obj.get("properties").and_then(JsonValue::as_object);
        let additional = obj.get("additionalProperties");
        for (key, prop_val) in val_obj {
            if let Some(sub_schema) = props.and_then(|p| p.get(key)) {
                validate_node(
                    sub_schema,
                    prop_val,
                    &format!("{path}.{key}"),
                    depth + 1,
                    locale_en,
                    errors,
                );
            } else if additional.and_then(JsonValue::as_bool) == Some(false) {
                errors.push(if locale_en {
                    format!("{path}.{key}: additional property is not allowed.")
                } else {
                    format!("{path}.{key}: 未定義プロパティは許可されていません。")
                });
            } else if let Some(add_schema) = additional.filter(|v| v.is_object()) {
                validate_node(
                    add_schema,
                    prop_val,
                    &format!("{path}.{key}"),
                    depth + 1,
                    locale_en,
                    errors,
                );
            }
        }
    }

    if let Some(all_of) = obj.get("allOf").and_then(JsonValue::as_array) {
        for sub in all_of {
            validate_node(sub, value, path, depth + 1, locale_en, errors);
        }
    }
    if let Some(any_of) = obj.get("anyOf").and_then(JsonValue::as_array) {
        if !any_of.is_empty() {
            let matched = any_of.iter().any(|sub| {
                let mut sub_errors = Vec::new();
                validate_node(sub, value, path, depth + 1, locale_en, &mut sub_errors);
                sub_errors.is_empty()
            });
            if !matched {
                errors.push(if locale_en {
                    format!("{path}: value does not match any schema in anyOf.")
                } else {
                    format!("{path}: anyOf のどの候補スキーマにも一致しません。")
                });
            }
        }
    }
    if let Some(one_of) = obj.get("oneOf").and_then(JsonValue::as_array) {
        if !one_of.is_empty() {
            let mut matches = 0usize;
            for sub in one_of {
                let mut sub_errors = Vec::new();
                validate_node(sub, value, path, depth + 1, locale_en, &mut sub_errors);
                if sub_errors.is_empty() {
                    matches += 1;
                }
            }
            if matches != 1 {
                errors.push(if locale_en {
                    format!("{path}: value must match exactly one schema in oneOf (matched: {matches}).")
                } else {
                    format!(
                        "{path}: oneOf の候補スキーマに 1 件だけ一致する必要があります（一致: {matches} 件）。"
                    )
                });
            }
        }
    }
    if let Some(not_schema) = obj.get("not") {
        let mut sub_errors = Vec::new();
        validate_node(not_schema, value, path, depth + 1, locale_en, &mut sub_errors);
        if sub_errors.is_empty() {
            errors.push(if locale_en {
                format!("{path}: value must not match the 'not' schema.")
            } else {
                format!("{path}: not スキーマに一致してはなりません。")
            });
        }
    }
}

/// Validates a JSON example value against a JSON Schema subset and returns
/// deterministic validation error strings (empty when valid, default Japanese).
pub fn validate_json_schema_example(
    schema: &JsonValue,
    value: &JsonValue,
    root_path: &str,
) -> Vec<String> {
    validate_json_schema_example_with_locale(schema, value, root_path, false)
}

/// Validates a JSON example value against a JSON Schema subset in English (`locale_en = true`)
/// or Japanese (`locale_en = false`).
pub fn validate_json_schema_example_with_locale(
    schema: &JsonValue,
    value: &JsonValue,
    root_path: &str,
    locale_en: bool,
) -> Vec<String> {
    let mut errors = Vec::new();
    validate_node(schema, value, root_path, 0, locale_en, &mut errors);
    errors
}
