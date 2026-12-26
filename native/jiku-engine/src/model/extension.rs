//! Layer 2 extension rules (lowering section 4.3). Keep the core formatter schema-free.
use super::{EngineDiagnostic, ExtensionBlock, TbdItem, collect_object_props};
use jiku_core::{BlockNode, ObjectValue, PropertyEntry, PropertyStatement, Statement, Value};
use serde_json::{Value as Json, json};
use std::collections::HashMap;

pub(super) fn empty_properties(v: &Json) -> bool {
    v.is_null() || v.as_object().is_some_and(|m| m.is_empty())
}

// Expand literals before JSON lowering and canonical output. Local references
// depend on the page identity, never on the renderer or the target's existence.
fn normalize_value(v: &mut Value, key: Option<&str>, page: Option<&str>) {
    let text = match v {
        Value::Symbol { value, .. } => value.clone(),
        Value::Predicate { .. } | Value::Range { .. } => jiku_core::format_jiku_value(v, 0, true),
        Value::String {
            value, raw, lang, ..
        } => {
            *raw = value.contains('\n');
            *lang = None;
            return;
        }
        Value::Ref { value, .. } => super::resolve_literal(value, key == Some("asset"), page),
        Value::List { items, .. } | Value::Tuple { items, .. } => {
            for item in items.iter_mut() {
                normalize_value(item, key, page);
            }
            if let Value::Tuple { items, span } = v {
                *v = Value::List {
                    items: std::mem::take(items),
                    span: *span,
                };
            }
            return;
        }
        Value::Object(obj) => {
            for e in &mut obj.entries {
                normalize_value(&mut e.value, e.key.last().map(String::as_str), page);
            }
            return;
        }
        _ => return,
    };
    *v = Value::String {
        value: text,
        raw: false,
        lang: None,
        span: v.span(),
    };
}

fn normalize_properties(
    attrs: &mut Option<ObjectValue>,
    statements: &mut Vec<Statement>,
    page: Option<&str>,
    errors: &mut Vec<EngineDiagnostic>,
) {
    if let Some(obj) = attrs.take() {
        statements.splice(
            0..0,
            obj.entries.into_iter().map(|e| {
                Statement::Property(PropertyStatement {
                    key: e.key,
                    value: e.value,
                    span: e.span,
                    comments: None,
                })
            }),
        );
    }
    for stmt in statements {
        if let Statement::Property(prop) = stmt {
            normalize_value(&mut prop.value, prop.key.last().map(String::as_str), page);
        } else {
            errors.push(EngineDiagnostic::error(
                "JIKU_UNEXPECTED_STATEMENT",
                "Extension blocks and their sections only accept properties.",
                None,
                stmt.span(),
            ));
        }
    }
}

pub(crate) fn normalize(
    block: &mut BlockNode,
    page: Option<&str>,
    errors: &mut Vec<EngineDiagnostic>,
) {
    normalize_properties(&mut block.attrs, &mut block.statements, page, errors);
    for section in &mut block.sections {
        if section.kind.is_none() {
            errors.push(EngineDiagnostic::error(
                "JIKU_UNEXPECTED_SECTION",
                "An extension section needs a kind.",
                None,
                section.span,
            ));
        }
        normalize_properties(&mut section.attrs, &mut section.statements, page, errors);
    }
}

// Canonical extension output groups dotted properties into objects. Work
// from the validated AST so we retain insertion order, including numeric keys.
fn group_entries(entries: &mut Vec<PropertyEntry>) {
    let mut positions = HashMap::<String, usize>::new();
    for mut entry in std::mem::take(entries) {
        if entry.key.len() < 2 {
            if let Some(key) = entry.key.first() {
                positions.insert(key.clone(), entries.len());
            }
            entries.push(entry);
            continue;
        }
        let parent = entry.key.remove(0);
        let index = *positions.entry(parent.clone()).or_insert_with(|| {
            entries.push(PropertyEntry {
                key: vec![parent],
                value: Value::Object(ObjectValue {
                    entries: vec![],
                    span: None,
                }),
                span: None,
            });
            entries.len() - 1
        });
        // A scalar prefix here was already rejected by apply_property_entry.
        if let Value::Object(object) = &mut entries[index].value {
            object.entries.push(entry);
        }
    }
    for entry in entries {
        group_value(&mut entry.value);
    }
}

fn group_value(value: &mut Value) {
    match value {
        Value::Object(obj) => group_entries(&mut obj.entries),
        Value::List { items, .. } => items.iter_mut().for_each(group_value),
        _ => {}
    }
}

pub(crate) fn canonical_properties(stmts: &mut Vec<Statement>) {
    let mut entries = std::mem::take(stmts)
        .into_iter()
        .filter_map(|s| match s {
            Statement::Property(p) => Some(PropertyEntry {
                key: p.key,
                value: p.value,
                span: p.span,
            }),
            _ => None, // Non-properties are rejected by normalize.
        })
        .collect();
    group_entries(&mut entries);
    stmts.extend(entries.into_iter().map(|e| {
        Statement::Property(PropertyStatement {
            key: e.key,
            value: e.value,
            span: e.span,
            comments: None,
        })
    }));
}

pub(super) fn lower(
    mut block: BlockNode,
    page: &str,
    allow_tbd: bool,
    diagnostics: &mut Vec<EngineDiagnostic>,
    tbds: &mut Vec<TbdItem>,
) -> ExtensionBlock {
    normalize(&mut block, Some(page), diagnostics);
    let base = format!("blocks.{}", block.id);
    let props = collect_object_props(
        None,
        &block.statements,
        &format!("{base}.properties"),
        allow_tbd,
        diagnostics,
        tbds,
    );
    let mut sections = Vec::new();
    for (index, section) in block.sections.into_iter().enumerate() {
        let mut item = json!({ "kind": section.kind });
        for (key, value) in [
            ("id", section.id),
            ("key", section.key),
            ("title", section.title),
        ] {
            if let Some(text) = value {
                item[key] = Json::String(text);
            }
        }
        let properties = collect_object_props(
            None,
            &section.statements,
            &format!("{base}.sections.{index}.properties"),
            allow_tbd,
            diagnostics,
            tbds,
        );
        if !properties.is_empty() {
            item["properties"] = Json::Object(properties);
        }
        sections.push(item);
    }
    // Store each parent once even when an object has many members.
    let mut property_order = Vec::new();
    for stmt in &block.statements {
        if let Statement::Property(p) = stmt {
            let Some(key) = p.key.first() else { continue };
            let children = match (p.key.get(1), &p.value) {
                (Some(child), _) => vec![child.clone()],
                (_, Value::Object(obj)) => obj
                    .entries
                    .iter()
                    .filter_map(|entry| entry.key.first().cloned())
                    .collect(),
                _ => Vec::new(),
            };
            property_order.push((key.clone(), children));
        }
    }
    ExtensionBlock {
        property_order,
        block_type: block.block_type,
        id: block.id,
        title: block.title,
        properties: Json::Object(props),
        sections,
    }
}
