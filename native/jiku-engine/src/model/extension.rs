//! Layer 2 extension rules (lowering section 4.3). Keep the core formatter schema-free.
use super::{EngineDiagnostic, ExtensionBlock, TbdItem, collect_object_props};
use jiku_core::{BlockNode, ObjectValue, PropertyStatement, Statement, Value};
use serde_json::{Value as Json, json};

// Expand literals before JSON lowering and canonical output. Local references
// depend on the page identity, never on the renderer or the target's existence.
fn normalize_value(v: &mut Value, key: Option<&str>, page: Option<&str>) {
    let text = match v {
        Value::Symbol { value, .. } => value.clone(),
        Value::Ref { value, .. } => {
            if value.starts_with('#') {
                let Some(page) = page else { return };
                format!("spec://{page}{value}")
            } else if let Some(asset) = value.strip_prefix("asset:") {
                if key == Some("asset") {
                    asset.to_string()
                } else {
                    value.clone()
                }
            } else if let Some(path) = value.strip_prefix("code:") {
                format!("code://{path}")
            } else if value.starts_with("spec://")
                || value.to_ascii_lowercase().starts_with("http://")
                || value.to_ascii_lowercase().starts_with("https://")
            {
                value.clone()
            } else {
                format!("spec://{value}")
            }
        }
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
    ExtensionBlock {
        block_type: block.block_type,
        id: block.id,
        title: block.title,
        properties: Json::Object(props),
        sections,
    }
}
