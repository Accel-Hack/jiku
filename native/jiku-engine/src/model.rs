//! Layer 2/3 data model and AST lowering for the 6 standard Jiku v2 blocks + `x-` extensions.

pub(crate) mod extension;

use jiku_core::ast::{
    BlockNode, DiagnosticSeverity, DocumentAst, EdgeEndpoint, EdgeOperator, EdgeStatement,
    ObjectValue, PipeRowStatement, PropertyEntry, Span, Statement, Value,
};
use serde::{Deserialize, Serialize};
use serde_json::{Map as JsonMap, Value as JsonValue};
use std::collections::{BTreeMap, HashSet};

pub const STANDARD_BLOCK_TYPES: &[&str] = &[
    "state_transitions",
    "decision_table",
    "permission_matrix",
    "acceptance_criteria",
    "api_operation",
    "data_model",
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SpanJson {
    pub start: PositionJson,
    pub end: PositionJson,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PositionJson {
    pub line: usize,
    pub col: usize,
    pub offset: usize,
}

impl From<Span> for SpanJson {
    fn from(s: Span) -> Self {
        Self {
            start: PositionJson {
                line: s.start.line,
                col: s.start.col,
                offset: s.start.offset,
            },
            end: PositionJson {
                line: s.end.line,
                col: s.end.col,
                offset: s.end.offset,
            },
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct EngineDiagnostic {
    pub code: String,
    pub severity: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub span: Option<SpanJson>,
}

impl EngineDiagnostic {
    pub fn error(code: &str, message: impl Into<String>, path: Option<String>, span: Option<Span>) -> Self {
        Self {
            code: code.to_string(),
            severity: "error".to_string(),
            message: message.into(),
            path,
            span: span.map(SpanJson::from),
        }
    }

    pub fn warning(code: &str, message: impl Into<String>, path: Option<String>, span: Option<Span>) -> Self {
        Self {
            code: code.to_string(),
            severity: "warning".to_string(),
            message: message.into(),
            path,
            span: span.map(SpanJson::from),
        }
    }

    pub fn from_core(d: &jiku_core::Diagnostic) -> Self {
        Self {
            code: d.code.clone(),
            severity: match d.severity {
                DiagnosticSeverity::Error => "error",
                DiagnosticSeverity::Warning => "warning",
                DiagnosticSeverity::Info => "info",
            }
            .to_string(),
            message: d.message.clone(),
            path: d.path.clone(),
            span: d.span.map(SpanJson::from),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct TbdItem {
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub span: Option<SpanJson>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SpecDocument {
    pub spec_key: String,
    pub title: String,
    pub version: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lang: Option<String>,
    pub blocks: Vec<SpecBlock>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "type")]
pub enum SpecBlock {
    #[serde(rename = "state_transitions")]
    StateTransitions(StateTransitionsBlock),
    #[serde(rename = "decision_table")]
    DecisionTable(DecisionTableBlock),
    #[serde(rename = "permission_matrix")]
    PermissionMatrix(PermissionMatrixBlock),
    #[serde(rename = "acceptance_criteria")]
    AcceptanceCriteria(AcceptanceCriteriaBlock),
    #[serde(rename = "api_operation")]
    ApiOperation(ApiOperationBlock),
    #[serde(rename = "data_model")]
    DataModel(DataModelBlock),
    #[serde(rename = "extension")]
    Extension(ExtensionBlock),
}

impl SpecBlock {
    pub fn id(&self) -> &str {
        match self {
            SpecBlock::StateTransitions(b) => &b.id,
            SpecBlock::DecisionTable(b) => &b.id,
            SpecBlock::PermissionMatrix(b) => &b.id,
            SpecBlock::AcceptanceCriteria(b) => &b.id,
            SpecBlock::ApiOperation(b) => &b.id,
            SpecBlock::DataModel(b) => &b.id,
            SpecBlock::Extension(b) => &b.id,
        }
    }

    pub fn title(&self) -> &str {
        match self {
            SpecBlock::StateTransitions(b) => &b.title,
            SpecBlock::DecisionTable(b) => &b.title,
            SpecBlock::PermissionMatrix(b) => &b.title,
            SpecBlock::AcceptanceCriteria(b) => &b.title,
            SpecBlock::ApiOperation(b) => &b.title,
            SpecBlock::DataModel(b) => &b.title,
            SpecBlock::Extension(b) => &b.title,
        }
    }

    pub fn block_type(&self) -> &str {
        match self {
            SpecBlock::StateTransitions(_) => "state_transitions",
            SpecBlock::DecisionTable(_) => "decision_table",
            SpecBlock::PermissionMatrix(_) => "permission_matrix",
            SpecBlock::AcceptanceCriteria(_) => "acceptance_criteria",
            SpecBlock::ApiOperation(_) => "api_operation",
            SpecBlock::DataModel(_) => "data_model",
            SpecBlock::Extension(b) => &b.block_type,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct StateFlag {
    pub id: String,
    pub title: String,
    pub default: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
pub struct TransitionRequires {
    #[serde(default)]
    pub axes: BTreeMap<String, Vec<String>>,
    #[serde(default)]
    pub flags: BTreeMap<String, bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct StateTransition {
    pub from: String,
    pub to: String,
    pub event: String,
    #[serde(default)]
    pub guard: Option<String>,
    #[serde(default)]
    pub requires: Option<TransitionRequires>,
    #[serde(default)]
    pub set_flags: BTreeMap<String, bool>,
    #[serde(default)]
    pub sync: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub decision_ref: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub decision_outcome: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub allowed_roles: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub r#ref: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct CreationTransition {
    pub to: String,
    pub event: String,
    #[serde(default)]
    pub guard: Option<String>,
    #[serde(default)]
    pub requires: Option<TransitionRequires>,
    #[serde(default)]
    pub set_flags: BTreeMap<String, bool>,
    #[serde(default)]
    pub sync: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub decision_ref: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub decision_outcome: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub allowed_roles: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub r#ref: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct StateAxis {
    pub id: String,
    pub title: String,
    pub initial: Option<String>,
    #[serde(default)]
    pub terminal: Vec<String>,
    #[serde(default)]
    pub states: Vec<String>,
    #[serde(default)]
    pub creation_transitions: Vec<CreationTransition>,
    #[serde(default)]
    pub transitions: Vec<StateTransition>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
pub struct StateCondition {
    #[serde(default)]
    pub states: Vec<String>,
    #[serde(default)]
    pub axes: BTreeMap<String, Vec<String>>,
    #[serde(default)]
    pub flags: BTreeMap<String, bool>,
}

impl StateCondition {
    pub fn is_empty(&self) -> bool {
        self.states.is_empty() && self.axes.is_empty() && self.flags.is_empty()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct StateInvariant {
    pub id: String,
    pub description: String,
    #[serde(default)]
    pub forbid_states: Vec<String>,
    #[serde(default)]
    pub forbid_axes: BTreeMap<String, Vec<String>>,
    #[serde(default)]
    pub forbid_flags: BTreeMap<String, bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub precedence: Option<(StateCondition, StateCondition)>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub eventually: Option<(StateCondition, StateCondition)>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub irreversible: Option<(StateCondition, Option<StateCondition>)>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct StateTransitionsBlock {
    pub id: String,
    pub title: String,
    pub mode: String, // "single" | "multi"
    pub initial: Option<String>,
    #[serde(default)]
    pub terminal: Vec<String>,
    #[serde(default)]
    pub states: Vec<String>,
    #[serde(default)]
    pub creation_transitions: Vec<CreationTransition>,
    #[serde(default)]
    pub transitions: Vec<StateTransition>,
    #[serde(default)]
    pub axes: Vec<StateAxis>,
    #[serde(default)]
    pub flags: Vec<StateFlag>,
    #[serde(default)]
    pub invariants: Vec<StateInvariant>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(untagged)]
pub enum ConditionCell {
    Single(String),
    Multi(Vec<String>),
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DecisionRule {
    pub values: Vec<ConditionCell>,
    pub outcomes: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DecisionTableBlock {
    pub id: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub hit_policy: String,
    pub conditions: Vec<String>,
    #[serde(default)]
    pub outcome_columns: Vec<String>,
    #[serde(default)]
    pub condition_domains: BTreeMap<String, Vec<String>>,
    pub rules: Vec<DecisionRule>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PermissionRole {
    pub id: String,
    pub title: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PermissionAction {
    pub action: String,
    pub resource: Option<String>,
    pub permissions: BTreeMap<String, String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub condition: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub r#ref: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PermissionMatrixBlock {
    pub id: String,
    pub title: String,
    pub roles: Vec<PermissionRole>,
    pub actions: Vec<PermissionAction>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct AcceptanceCase {
    pub id: String,
    pub inputs: BTreeMap<String, JsonValue>,
    pub expected: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub requirement_ref: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct AcceptanceScenario {
    pub title: String,
    pub given: String,
    pub when: String,
    pub then: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ref_target: Option<String>,
    #[serde(default)]
    pub cases: Vec<AcceptanceCase>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct AcceptanceCriteriaBlock {
    pub id: String,
    pub title: String,
    pub scenarios: Vec<AcceptanceScenario>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MediaPayload {
    pub schema: Option<JsonValue>,
    pub example: Option<JsonValue>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ApiOperationBlock {
    pub id: String,
    pub title: String,
    pub method: String,
    pub path: String,
    #[serde(default)]
    pub request_body: BTreeMap<String, MediaPayload>,
    #[serde(default)]
    pub body_required: bool,
    #[serde(default)]
    pub parameters: Vec<JsonValue>,
    #[serde(default)]
    pub responses: BTreeMap<String, BTreeMap<String, MediaPayload>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DataModelGroup {
    pub id: String,
    pub title: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DataModelColumnDef {
    pub name: String,
    pub col_type: String,
    pub nullable: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(rename = "enum", default, skip_serializing_if = "Vec::is_empty")]
    pub enum_values: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub r#ref: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DataModelIndex {
    pub name: String,
    pub columns: Vec<String>,
    pub unique: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DataModelFk {
    pub columns: Vec<String>,
    pub ref_table: String,
    pub ref_columns: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DataModelTable {
    pub name: String,
    pub group: Option<String>,
    pub primary_key: Vec<String>,
    pub columns: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub column_defs: Vec<DataModelColumnDef>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub indexes: Vec<DataModelIndex>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub foreign_keys: Vec<DataModelFk>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DataModelBlock {
    pub id: String,
    pub title: String,
    pub mode: String, // "physical" | "logical"
    #[serde(default)]
    pub groups: Vec<DataModelGroup>,
    #[serde(default)]
    pub tables: Vec<DataModelTable>,
    #[serde(default)]
    pub entities: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ExtensionBlock {
    pub block_type: String,
    pub id: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "extension::empty_properties")]
    pub properties: JsonValue,
    // Source positions for order-sensitive views. Not part of the document JSON.
    #[serde(default, skip_serializing)]
    pub(crate) property_order: Vec<(String, Vec<String>)>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub sections: Vec<JsonValue>,
}

pub struct LoweringOutput {
    pub document: Option<SpecDocument>,
    pub diagnostics: Vec<EngineDiagnostic>,
    pub tbd_items: Vec<TbdItem>,
    pub all_strings: Vec<(String, String, String, String)>, // (block_id, block_type, path, text)
}

fn is_valid_extension_type(t: &str) -> bool {
    let Some(rest) = t.strip_prefix("x-") else {
        return false;
    };
    if rest.is_empty() {
        return false;
    }
    rest.split('.').all(|seg| {
        let mut chars = seg.chars();
        match chars.next() {
            Some(c) if c.is_ascii_lowercase() => {
                chars.all(|ch| ch.is_ascii_lowercase() || ch.is_ascii_digit() || ch == '-')
            }
            _ => false,
        }
    })
}

fn value_to_string_repr(val: &Value) -> Option<String> {
    match val {
        Value::String { value, .. } => Some(value.clone()),
        Value::Symbol { value, .. } => Some(value.clone()),
        Value::Number { value, .. } => {
            if value.fract() == 0.0 && value.is_finite() {
                Some(format!("{}", *value as i64))
            } else {
                Some(value.to_string())
            }
        }
        Value::Boolean { value, .. } => Some(value.to_string()),
        Value::Null { .. } => Some("null".to_string()),
        Value::Ref { value, .. } => Some(value.clone()),
        Value::Predicate { op, value, .. } => {
            let rhs = value_to_string_repr(value)?;
            Some(format!("{} {}", op.as_str(), rhs))
        }
        Value::Range { min, max, exclusive, .. } => {
            let fmt_num = |n: f64| {
                if n.fract() == 0.0 && n.is_finite() {
                    format!("{}", n as i64)
                } else {
                    n.to_string()
                }
            };
            let op = if *exclusive { "..<" } else { ".." };
            Some(format!("{}{}{}", fmt_num(*min), op, fmt_num(*max)))
        }
        _ => None,
    }
}

fn value_to_json(
    val: &Value,
    path: &str,
    allow_tbd: bool,
    depth: usize,
    diags: &mut Vec<EngineDiagnostic>,
    tbds: &mut Vec<TbdItem>,
) -> Option<JsonValue> {
    if depth > 64 {
        diags.push(EngineDiagnostic::error(
            "JIKU_MAX_DEPTH",
            "Value nesting exceeds the maximum depth of 64.",
            Some(path.to_string()),
            val.span(),
        ));
        return Some(JsonValue::Null);
    }
    match val {
        Value::String { value, .. } => Some(JsonValue::String(value.clone())),
        Value::Symbol { value, .. } => Some(JsonValue::String(value.clone())),
        Value::Ref { value, .. } => Some(JsonValue::String(resolve_ref_uri(value))),
        Value::Number { value, .. } => {
            if value.fract() == 0.0 && value.is_finite() && *value >= i64::MIN as f64 && *value <= i64::MAX as f64 {
                Some(JsonValue::Number(serde_json::Number::from(*value as i64)))
            } else {
                serde_json::Number::from_f64(*value).map(JsonValue::Number)
            }
        }
        Value::Boolean { value, .. } => Some(JsonValue::Bool(*value)),
        Value::Null { .. } => Some(JsonValue::Null),
        Value::Predicate { .. } | Value::Range { .. } => {
            value_to_string_repr(val).map(JsonValue::String)
        }
        Value::Tbd { note, span } => {
            tbds.push(TbdItem {
                path: path.to_string(),
                note: note.clone(),
                span: span.map(SpanJson::from),
            });
            if !allow_tbd {
                diags.push(EngineDiagnostic::error(
                    "JIKU_UNRESOLVED_TBD",
                    format!("Unresolved TBD (?) at {path}"),
                    Some(path.to_string()),
                    *span,
                ));
            }
            None
        }
        Value::List { items, .. } | Value::Tuple { items, .. } => {
            let mut out = Vec::with_capacity(items.len());
            for (idx, item) in items.iter().enumerate() {
                let item_path = format!("{path}[{idx}]");
                if let Some(v) = value_to_json(item, &item_path, allow_tbd, depth + 1, diags, tbds) {
                    out.push(v);
                }
            }
            Some(JsonValue::Array(out))
        }
        Value::Object(obj) => {
            let mut map = JsonMap::new();
            for entry in &obj.entries {
                apply_property_entry(&mut map, entry, path, allow_tbd, depth + 1, diags, tbds);
            }
            Some(JsonValue::Object(map))
        }
    }
}

/// Layer 2 literal resolution (references `2) for the native and WASM hosts.
pub fn resolve_literal(raw: &str, as_asset: bool, page: Option<&str>) -> String {
    if raw.starts_with('#') {
        format!("spec://{}{raw}", page.unwrap_or_default())
    } else if let Some(asset) = raw.strip_prefix("asset:") {
        if as_asset { asset } else { raw }.to_owned()
    } else if let Some(path) = raw.strip_prefix("code:") {
        format!("code://{path}")
    } else if raw.starts_with("spec://")
        || raw.get(..7).is_some_and(|s| s.eq_ignore_ascii_case("http://"))
        || raw.get(..8).is_some_and(|s| s.eq_ignore_ascii_case("https://"))
    {
        raw.to_owned()
    } else {
        format!("spec://{raw}")
    }
}

fn resolve_ref_uri(raw: &str) -> String {
    let trimmed = raw.strip_prefix('&').unwrap_or(raw);
    if trimmed.contains("://") {
        trimmed.to_string()
    } else if let Some(rest) = trimmed.strip_prefix("code:") {
        format!("code://{rest}")
    } else if let Some(rest) = trimmed.strip_prefix("ref:") {
        format!("ref://{rest}")
    } else {
        format!("spec://{trimmed}")
    }
}

fn apply_property_entry(
    target: &mut JsonMap<String, JsonValue>,
    entry: &PropertyEntry,
    base_path: &str,
    allow_tbd: bool,
    depth: usize,
    diags: &mut Vec<EngineDiagnostic>,
    tbds: &mut Vec<TbdItem>,
) {
    if entry.key.is_empty() {
        return;
    }
    if depth + entry.key.len() > 65 {
        diags.push(EngineDiagnostic::error("JIKU_MAX_DEPTH", "Property path exceeds 64 levels.", Some(base_path.into()), entry.span));
        return;
    }
    let full_path = if base_path.is_empty() {
        entry.key.join(".")
    } else {
        format!("{base_path}.{}", entry.key.join("."))
    };
    let Some(val) = value_to_json(&entry.value, &full_path, allow_tbd, depth, diags, tbds) else {
        return;
    };
    let mut cur = target;
    for seg in &entry.key[..entry.key.len() - 1] {
        let entry_slot = cur
            .entry(seg.clone())
            .or_insert_with(|| JsonValue::Object(JsonMap::new()));
        if !entry_slot.is_object() {
            diags.push(EngineDiagnostic::error(
                "JIKU_PATH_CONFLICT",
                format!("Path conflict at {full_path}"),
                Some(full_path),
                entry.span,
            ));
            return;
        }
        cur = entry_slot.as_object_mut().expect("checked object");
    }
    let leaf = entry.key.last().expect("non-empty key");
    if cur.contains_key(leaf) {
        diags.push(EngineDiagnostic::error(
            "JIKU_DUPLICATE_KEY",
            format!("Duplicate key at {full_path}"),
            Some(full_path),
            entry.span,
        ));
        return;
    }
    cur.insert(leaf.clone(), val);
}

fn collect_object_props(
    attrs: Option<&ObjectValue>,
    stmts: &[Statement],
    base_path: &str,
    allow_tbd: bool,
    diags: &mut Vec<EngineDiagnostic>,
    tbds: &mut Vec<TbdItem>,
) -> JsonMap<String, JsonValue> {
    let mut map = JsonMap::new();
    if let Some(a) = attrs {
        for entry in &a.entries {
            apply_property_entry(&mut map, entry, base_path, allow_tbd, 0, diags, tbds);
        }
    }
    for stmt in stmts {
        if let Statement::Property(p) = stmt {
            let entry = PropertyEntry {
                key: p.key.clone(),
                value: p.value.clone(),
                span: p.span,
            };
            apply_property_entry(&mut map, &entry, base_path, allow_tbd, 0, diags, tbds);
        }
    }
    map
}

fn collect_strings_from_json(
    block_id: &str,
    block_type: &str,
    path: &str,
    val: &JsonValue,
    out: &mut Vec<(String, String, String, String)>,
) {
    match val {
        JsonValue::String(s) => out.push((
            block_id.to_string(),
            block_type.to_string(),
            path.to_string(),
            s.clone(),
        )),
        JsonValue::Array(arr) => {
            for (i, v) in arr.iter().enumerate() {
                collect_strings_from_json(block_id, block_type, &format!("{path}[{i}]"), v, out);
            }
        }
        JsonValue::Object(obj) => {
            for (k, v) in obj {
                let next = if path.is_empty() {
                    k.clone()
                } else {
                    format!("{path}.{k}")
                };
                collect_strings_from_json(block_id, block_type, &next, v, out);
            }
        }
        _ => {}
    }
}

fn json_str_list(v: Option<&JsonValue>) -> Vec<String> {
    match v {
        Some(JsonValue::Array(arr)) => arr
            .iter()
            .filter_map(|x| x.as_str().map(str::to_string))
            .collect(),
        _ => Vec::new(),
    }
}

fn parse_requires(map: &JsonMap<String, JsonValue>) -> Option<TransitionRequires> {
    let req = map.get("requires")?.as_object()?;
    let mut out = TransitionRequires::default();
    if let Some(axes) = req.get("axes").and_then(JsonValue::as_object) {
        for (axis, states) in axes {
            out.axes.insert(axis.clone(), json_str_list(Some(states)));
        }
    }
    if let Some(flags) = req.get("flags").and_then(JsonValue::as_object) {
        for (flag, val) in flags {
            if let Some(b) = val.as_bool() {
                out.flags.insert(flag.clone(), b);
            }
        }
    }
    if out.axes.is_empty() && out.flags.is_empty() {
        None
    } else {
        Some(out)
    }
}

fn parse_set_flags(map: &JsonMap<String, JsonValue>) -> BTreeMap<String, bool> {
    let mut out = BTreeMap::new();
    if let Some(sf) = map.get("set_flags").and_then(JsonValue::as_object) {
        for (k, v) in sf {
            if let Some(b) = v.as_bool() {
                out.insert(k.clone(), b);
            }
        }
    }
    out
}

fn lower_edge_to_state(
    edge: &EdgeStatement,
    base_path: &str,
    allow_tbd: bool,
    diags: &mut Vec<EngineDiagnostic>,
    tbds: &mut Vec<TbdItem>,
    creations: &mut Vec<CreationTransition>,
    transitions: &mut Vec<StateTransition>,
) {
    if edge.op != EdgeOperator::Directed {
        diags.push(EngineDiagnostic::error(
            "JIKU_UNEXPECTED_STATEMENT",
            "state_transitions requires directed '->' edges.",
            Some(base_path.to_string()),
            edge.span,
        ));
        return;
    }
    let Some(event) = edge.label.clone().filter(|s| !s.trim().is_empty()) else {
        diags.push(EngineDiagnostic::error(
            "JIKU_STATE_EDGE_EVENT",
            "state_transitions edge requires a non-empty event label.",
            Some(base_path.to_string()),
            edge.span,
        ));
        return;
    };
    let to = match &edge.to {
        EdgeEndpoint::Node(n) => n.clone(),
        _ => {
            diags.push(EngineDiagnostic::error(
                "JIKU_STATE_EDGE_TO",
                "state_transitions edge target must be a state name.",
                Some(base_path.to_string()),
                edge.span,
            ));
            return;
        }
    };
    let attrs = collect_object_props(edge.attrs.as_ref(), &[], base_path, allow_tbd, diags, tbds);
    let guard = attrs.get("guard").and_then(JsonValue::as_str).map(str::to_string);
    let requires = parse_requires(&attrs);
    let set_flags = parse_set_flags(&attrs);
    let sync = attrs.get("sync").and_then(JsonValue::as_str).map(str::to_string);
    let decision_ref = attrs.get("decision_ref").and_then(JsonValue::as_str).map(str::to_string);
    let decision_outcome = attrs
        .get("decision_outcome")
        .and_then(JsonValue::as_str)
        .map(str::to_string);
    let allowed_roles = json_str_list(attrs.get("allowed_roles"));
    let r#ref = attrs.get("ref").and_then(JsonValue::as_str).map(str::to_string);

    match &edge.from {
        EdgeEndpoint::Wildcard => {
            creations.push(CreationTransition {
                to,
                event,
                guard,
                requires,
                set_flags,
                sync,
                decision_ref,
                decision_outcome,
                allowed_roles,
                r#ref,
            });
        }
        EdgeEndpoint::Node(from) => {
            transitions.push(StateTransition {
                from: from.clone(),
                to,
                event,
                guard,
                requires,
                set_flags,
                sync,
                decision_ref,
                decision_outcome,
                allowed_roles,
                r#ref,
            });
        }
        _ => {
            diags.push(EngineDiagnostic::error(
                "JIKU_STATE_EDGE_FROM",
                "state_transitions edge source must be a state name or '*'.",
                Some(base_path.to_string()),
                edge.span,
            ));
        }
    }
}

fn lower_state_transitions(
    block: &BlockNode,
    allow_tbd: bool,
    diags: &mut Vec<EngineDiagnostic>,
    tbds: &mut Vec<TbdItem>,
    strings: &mut Vec<(String, String, String, String)>,
) -> StateTransitionsBlock {
    let base = format!("blocks.{}", block.id);
    let props = collect_object_props(block.attrs.as_ref(), &block.statements, &base, allow_tbd, diags, tbds);
    collect_strings_from_json(&block.id, "state_transitions", "", &JsonValue::Object(props.clone()), strings);

    let has_axis_section = block.sections.iter().any(|s| s.kind.as_deref() == Some("axis"));
    let explicit_mode = props.get("mode").and_then(JsonValue::as_str);
    let mode = match explicit_mode {
        Some("single") => "single".to_string(),
        Some("multi") => "multi".to_string(),
        Some(other) => {
            diags.push(EngineDiagnostic::error(
                "JIKU_SCHEMA_INVALID",
                format!("Invalid state_transitions mode '{other}'; expected 'single' or 'multi'."),
                Some(format!("{base}.mode")),
                block.span,
            ));
            if has_axis_section { "multi".to_string() } else { "single".to_string() }
        }
        None => {
            if has_axis_section { "multi".to_string() } else { "single".to_string() }
        }
    };

    let mut initial = props.get("initial").and_then(JsonValue::as_str).map(str::to_string);
    let mut terminal = json_str_list(props.get("terminal"));
    let mut states = Vec::new();
    let mut creation_transitions = Vec::new();
    let mut transitions = Vec::new();
    let mut axes: Vec<StateAxis> = Vec::new();
    let mut flags: Vec<StateFlag> = Vec::new();
    let mut invariants: Vec<StateInvariant> = Vec::new();

    for stmt in &block.statements {
        if let Statement::Edge(e) = stmt {
            if mode == "multi" {
                diags.push(EngineDiagnostic::error(
                    "JIKU_MODE_MISMATCH",
                    "Block-level edges are only allowed in single mode.",
                    Some(base.clone()),
                    e.span,
                ));
            } else {
                lower_edge_to_state(e, &base, allow_tbd, diags, tbds, &mut creation_transitions, &mut transitions);
            }
        }
    }

    for sec in &block.sections {
        let kind = sec.kind.as_deref().unwrap_or("");
        let sec_path = format!("{base}.{kind}");
        let sec_props = collect_object_props(sec.attrs.as_ref(), &sec.statements, &sec_path, allow_tbd, diags, tbds);
        collect_strings_from_json(&block.id, "state_transitions", kind, &JsonValue::Object(sec_props.clone()), strings);

        match kind {
            "flag" => {
                let id = sec.id.clone().or_else(|| sec.key.clone()).unwrap_or_default();
                let title = sec.title.clone().unwrap_or_else(|| id.clone());
                let default = sec_props.get("default").and_then(JsonValue::as_bool);
                flags.push(StateFlag { id, title, default });
            }
            "axis" => {
                if mode == "single" {
                    diags.push(EngineDiagnostic::error(
                        "JIKU_MODE_MISMATCH",
                        "[axis] section is only allowed in multi mode.",
                        Some(sec_path.clone()),
                        sec.span,
                    ));
                }
                let id = sec.id.clone().or_else(|| sec.key.clone()).unwrap_or_default();
                let title = sec.title.clone().unwrap_or_else(|| id.clone());
                let axis_initial = sec_props.get("initial").and_then(JsonValue::as_str).map(str::to_string);
                let axis_terminal = json_str_list(sec_props.get("terminal"));
                let mut axis_creations = Vec::new();
                let mut axis_transitions = Vec::new();
                for stmt in &sec.statements {
                    if let Statement::Edge(e) = stmt {
                        lower_edge_to_state(e, &sec_path, allow_tbd, diags, tbds, &mut axis_creations, &mut axis_transitions);
                    }
                }
                axes.push(StateAxis {
                    id,
                    title,
                    initial: axis_initial,
                    terminal: axis_terminal,
                    states: Vec::new(),
                    creation_transitions: axis_creations,
                    transitions: axis_transitions,
                });
            }
            "state" => {
                let name = sec.id.clone().or_else(|| sec.key.clone()).unwrap_or_default();
                if mode == "multi" {
                    if let Some(last_axis) = axes.last_mut() {
                        last_axis.states.push(name);
                    } else {
                        diags.push(EngineDiagnostic::error(
                            "JIKU_ORPHAN_STATE",
                            "[state] declared before any [axis] in multi mode.",
                            Some(sec_path),
                            sec.span,
                        ));
                    }
                } else {
                    states.push(name);
                }
            }
            "transitions" => {
                if mode == "multi" {
                    diags.push(EngineDiagnostic::error(
                        "JIKU_MODE_MISMATCH",
                        "[transitions] is only allowed in single mode.",
                        Some(sec_path),
                        sec.span,
                    ));
                } else {
                    for stmt in &sec.statements {
                        if let Statement::Edge(e) = stmt {
                            lower_edge_to_state(e, &sec_path, allow_tbd, diags, tbds, &mut creation_transitions, &mut transitions);
                        }
                    }
                }
            }
            "invariant" => {
                fn parse_state_condition(val: Option<&JsonValue>) -> StateCondition {
                    let mut cond = StateCondition::default();
                    let Some(obj) = val.and_then(JsonValue::as_object) else {
                        return cond;
                    };
                    cond.states = json_str_list(obj.get("states"));
                    if let Some(ax_map) = obj.get("axes").and_then(JsonValue::as_object) {
                        for (ax, st) in ax_map {
                            cond.axes.insert(ax.clone(), json_str_list(Some(st)));
                        }
                    }
                    if let Some(fl_map) = obj.get("flags").and_then(JsonValue::as_object) {
                        for (fl, b) in fl_map {
                            if let Some(bv) = b.as_bool() {
                                cond.flags.insert(fl.clone(), bv);
                            }
                        }
                    }
                    cond
                }
                let id = sec.id.clone().or_else(|| sec.key.clone()).unwrap_or_default();
                let description = sec.title.clone().unwrap_or_else(|| id.clone());
                let forbid_cond = parse_state_condition(sec_props.get("forbid"));
                let precedence = sec_props.get("precedence").and_then(JsonValue::as_object).map(|p| {
                    (
                        parse_state_condition(p.get("target")),
                        parse_state_condition(p.get("requires")),
                    )
                });
                let eventually = sec_props.get("eventually").and_then(JsonValue::as_object).map(|e| {
                    (
                        parse_state_condition(e.get("from")),
                        parse_state_condition(e.get("target")),
                    )
                });
                let irreversible = sec_props.get("irreversible").and_then(JsonValue::as_object).map(|ir| {
                    let when = parse_state_condition(ir.get("when"));
                    let fa = parse_state_condition(ir.get("forbid_after"));
                    (when, if fa.is_empty() { None } else { Some(fa) })
                });
                invariants.push(StateInvariant {
                    id,
                    description,
                    forbid_states: forbid_cond.states,
                    forbid_axes: forbid_cond.axes,
                    forbid_flags: forbid_cond.flags,
                    precedence,
                    eventually,
                    irreversible,
                });
            }
            _ => {
                diags.push(EngineDiagnostic::error(
                    "JIKU_UNKNOWN_SECTION",
                    format!("Unknown section '[{kind}]' in state_transitions."),
                    Some(sec_path),
                    sec.span,
                ));
            }
        }
    }

    if mode == "multi" {
        initial = None;
        terminal.clear();
    }

    StateTransitionsBlock {
        id: block.id.clone(),
        title: block.title.clone(),
        mode,
        initial,
        terminal,
        states,
        creation_transitions,
        transitions,
        axes,
        flags,
        invariants,
    }
}

// Visit headers and rule cells alike, including TBDs inside compound cells.
// A missing element must never silently shift a column to its left.
fn decision_cell(
    cell: &Value,
    path: &str,
    allow_tbd: bool,
    diags: &mut Vec<EngineDiagnostic>,
    tbds: &mut Vec<TbdItem>,
) -> Option<String> {
    if let Some(text) = value_to_string_repr(cell) {
        return Some(text);
    }
    let before = diags.len();
    value_to_json(cell, path, allow_tbd, 0, diags, tbds);
    if before == diags.len() {
        diags.push(EngineDiagnostic::error(
            "JIKU_SCHEMA_INVALID", "Expected a single decision table value.",
            Some(path.into()), cell.span(),
        ));
    }
    None
}

fn lower_decision_table(
    block: &BlockNode,
    allow_tbd: bool,
    diags: &mut Vec<EngineDiagnostic>,
    tbds: &mut Vec<TbdItem>,
    strings: &mut Vec<(String, String, String, String)>,
) -> DecisionTableBlock {
    let base = format!("blocks.{}", block.id);
    let props = collect_object_props(block.attrs.as_ref(), &block.statements, &base, allow_tbd, diags, tbds);
    collect_strings_from_json(&block.id, "decision_table", "", &JsonValue::Object(props.clone()), strings);

    for forbidden in ["conditions", "outcome_columns", "rules"] {
        if props.contains_key(forbidden) {
            diags.push(EngineDiagnostic::error(
                "JIKU_DECISION_PROPERTY",
                format!("decision_table '{forbidden}' must be written as a pipe table, not a property."),
                Some(format!("{base}.{forbidden}")),
                block.span,
            ));
        }
    }
    for sec in &block.sections {
        diags.push(EngineDiagnostic::error(
            "JIKU_UNEXPECTED_SECTION",
            "decision_table does not accept child sections.",
            Some(base.clone()),
            sec.span,
        ));
    }

    let description = props.get("description").and_then(JsonValue::as_str).map(str::to_string);
    let hit_policy = props
        .get("hit_policy")
        .and_then(JsonValue::as_str)
        .unwrap_or("first")
        .to_string();

    let mut condition_domains = BTreeMap::new();
    if let Some(cd) = props.get("condition_domains").and_then(JsonValue::as_object) {
        for (col, vals) in cd {
            condition_domains.insert(col.clone(), json_str_list(Some(vals)));
        }
    }

    let mut sep_idx: Option<usize> = None;
    let mut rows: Vec<(usize, &PipeRowStatement)> = Vec::new();
    for (idx, stmt) in block.statements.iter().enumerate() {
        match stmt {
            Statement::PipeSep(sep) => {
                if sep_idx.is_some() {
                    diags.push(EngineDiagnostic::error(
                        "JIKU_DECISION_DUPLICATE_SEP",
                        "Duplicate pipe separator row in decision_table.",
                        Some(base.clone()),
                        sep.span,
                    ));
                } else {
                    sep_idx = Some(idx);
                }
            }
            Statement::PipeRow(row) => {
                rows.push((idx, row));
            }
            Statement::Property(_) => {}
            Statement::Edge(e) => {
                diags.push(EngineDiagnostic::error(
                    "JIKU_UNEXPECTED_STATEMENT",
                    "decision_table does not accept edge statements.",
                    Some(base.clone()),
                    e.span,
                ));
            }
        }
    }

    let mut conditions = Vec::new();
    let mut outcome_columns = Vec::new();
    let mut rules = Vec::new();

    if let Some(s_idx) = sep_idx {
        let header_rows: Vec<&PipeRowStatement> = rows
            .iter()
            .filter(|(i, _)| *i < s_idx)
            .map(|(_, r)| *r)
            .collect();
        let data_rows: Vec<&PipeRowStatement> = rows
            .iter()
            .filter(|(i, _)| *i > s_idx)
            .map(|(_, r)| *r)
            .collect();

        if header_rows.is_empty() {
            diags.push(EngineDiagnostic::error(
                "JIKU_DECISION_MISSING_HEADER",
                "decision_table pipe table requires a header row before the separator.",
                Some(base.clone()),
                block.span,
            ));
        } else {
            if header_rows.len() > 1 {
                diags.push(EngineDiagnostic::error(
                    "JIKU_DECISION_HEADER_ROWS",
                    "decision_table pipe table allows only one header row.",
                    Some(base.clone()),
                    header_rows[1].span,
                ));
            }
            let hdr = header_rows[0];
            if hdr.attrs.is_some() {
                diags.push(EngineDiagnostic::error(
                    "JIKU_DECISION_HEADER_ATTRS",
                    "decision_table header row cannot have trailing attributes.",
                    Some(base.clone()),
                    hdr.span,
                ));
            }
            if let Statement::PipeSep(sep) = &block.statements[s_idx] {
                let n = hdr.outcomes.as_ref().map_or(0, Vec::len);
                let right = sep.right_count.unwrap_or(0);
                if sep.left_count != hdr.cells.len() || (n == 0 && right > 1) || (n > 0 && n != right) {
                    diags.push(EngineDiagnostic::error(
                        "JIKU_DECISION_SEP_MISMATCH", "Separator and header column counts differ.",
                        Some(base.clone()), sep.span,
                    ));
                }
            }
            let mut headings = |cells: &[Value], key: &str| {
                cells.iter().enumerate().filter_map(|(i, cell)| {
                    let path = format!("{base}.{key}[{i}]");
                    let text = decision_cell(cell, &path, allow_tbd, diags, tbds)?;
                    strings.push((block.id.clone(), "decision_table".into(), path, text.clone()));
                    Some(text)
                }).collect::<Vec<_>>()
            };
            conditions = headings(&hdr.cells, "conditions");
            if let Some(outs) = &hdr.outcomes {
                outcome_columns = headings(outs, "outcome_columns");
            } else {
                diags.push(EngineDiagnostic::error(
                    "JIKU_DECISION_PIPE_ARROW",
                    "decision_table header row requires '=>' separating conditions and outcomes.",
                    Some(base.clone()),
                    hdr.span,
                ));
            }
        }

        if data_rows.is_empty() {
            diags.push(EngineDiagnostic::error(
                "JIKU_SCHEMA_INVALID", "A decision table needs at least one rule.",
                Some(format!("{base}.rules")), block.span,
            ));
        }
        for (r_idx, row) in data_rows.iter().enumerate() {
            let Some(outs) = &row.outcomes else {
                diags.push(EngineDiagnostic::error(
                    "JIKU_DECISION_PIPE_ARROW",
                    "decision_table rule row requires '=>'.",
                    Some(format!("{base}.rules[{r_idx}]")),
                    row.span,
                ));
                continue;
            };
            if let Some((_, header)) = rows.first() {
                let expected = header.outcomes.as_ref().map_or(1, |cells| cells.len().max(1));
                for (field, actual, count) in [
                    ("values", row.cells.len(), header.cells.len()),
                    ("outcomes", outs.len(), expected),
                ] {
                    if actual != count {
                        diags.push(EngineDiagnostic::error(
                            "JIKU_SCHEMA_INVALID", format!("Expected {count} {field}, found {actual}."),
                            Some(format!("{base}.rules[{r_idx}].{field}")), row.span,
                        ));
                    }
                }
            }
            let mut values = Vec::with_capacity(row.cells.len());
            for (c_idx, cell) in row.cells.iter().enumerate() {
                let cell_path = format!("{base}.rules[{r_idx}].values[{c_idx}]");
                match cell {
                    Value::List { items, .. } => {
                        let mut list = Vec::new();
                        for (index, it) in items.iter().enumerate() {
                            let path = format!("{cell_path}[{index}]");
                            if let Some(s) = decision_cell(it, &path, allow_tbd, diags, tbds) {
                                strings.push((block.id.clone(), "decision_table".into(), path, s.clone()));
                                list.push(s);
                            }
                        }
                        values.push(ConditionCell::Multi(list));
                    }
                    other => {
                        if let Some(s) = decision_cell(other, &cell_path, allow_tbd, diags, tbds) {
                            strings.push((block.id.clone(), "decision_table".into(), cell_path, s.clone()));
                            values.push(ConditionCell::Single(s));
                        }
                    }
                }
            }
            let mut outcomes = Vec::with_capacity(outs.len());
            for (o_idx, cell) in outs.iter().enumerate() {
                let path = format!("{base}.rules[{r_idx}].outcomes[{o_idx}]");
                if let Some(s) = decision_cell(cell, &path, allow_tbd, diags, tbds) {
                    strings.push((block.id.clone(), "decision_table".into(), path, s.clone()));
                    outcomes.push(s);
                }
            }
            let row_attrs = collect_object_props(row.attrs.as_ref(), &[], &format!("{base}.rules[{r_idx}]"), allow_tbd, diags, tbds);
            let reason = row_attrs.get("reason").and_then(JsonValue::as_str).map(str::to_string);
            rules.push(DecisionRule { values, outcomes, reason });
        }
    } else if !rows.is_empty() {
        diags.push(EngineDiagnostic::error(
            "JIKU_DECISION_MISSING_SEP",
            "decision_table pipe table requires a separator row '| --- => --- |'.",
            Some(base),
            block.span,
        ));
    }

    DecisionTableBlock {
        id: block.id.clone(),
        title: block.title.clone(),
        description,
        hit_policy,
        conditions,
        outcome_columns,
        condition_domains,
        rules,
    }
}

fn lower_permission_matrix(
    block: &BlockNode,
    allow_tbd: bool,
    diags: &mut Vec<EngineDiagnostic>,
    tbds: &mut Vec<TbdItem>,
    strings: &mut Vec<(String, String, String, String)>,
) -> PermissionMatrixBlock {
    let base = format!("blocks.{}", block.id);
    let mut roles = Vec::new();
    let mut actions = Vec::new();

    for sec in &block.sections {
        let kind = sec.kind.as_deref().unwrap_or("");
        let sec_path = format!("{base}.{kind}");
        let props = collect_object_props(sec.attrs.as_ref(), &sec.statements, &sec_path, allow_tbd, diags, tbds);
        collect_strings_from_json(&block.id, "permission_matrix", kind, &JsonValue::Object(props.clone()), strings);

        match kind {
            "role" => {
                let id = sec.id.clone().or_else(|| sec.key.clone()).unwrap_or_default();
                let title = sec.title.clone().unwrap_or_else(|| id.clone());
                roles.push(PermissionRole { id, title });
            }
            "action" => {
                let action = sec.title.clone().or_else(|| sec.key.clone()).unwrap_or_default();
                let condition = props.get("condition").and_then(JsonValue::as_str).map(str::to_string);
                let mut permissions = BTreeMap::new();
                if let Some(pm) = props.get("permissions").and_then(JsonValue::as_object) {
                    for (role_id, lvl) in pm {
                        if let Some(s) = lvl.as_str() {
                            permissions.insert(role_id.clone(), s.to_string());
                        }
                    }
                }
                let resource = props.get("resource").and_then(JsonValue::as_str).map(str::to_owned);
                let r#ref = props.get("ref").and_then(JsonValue::as_str).map(str::to_owned);
                actions.push(PermissionAction { action, permissions, condition, resource, r#ref });
            }
            _ => {
                diags.push(EngineDiagnostic::error(
                    "JIKU_UNKNOWN_SECTION",
                    format!("Unknown section '[{kind}]' in permission_matrix."),
                    Some(sec_path),
                    sec.span,
                ));
            }
        }
    }

    PermissionMatrixBlock {
        id: block.id.clone(),
        title: block.title.clone(),
        roles,
        actions,
    }
}

fn lower_acceptance_criteria(
    block: &BlockNode,
    allow_tbd: bool,
    diags: &mut Vec<EngineDiagnostic>,
    tbds: &mut Vec<TbdItem>,
    strings: &mut Vec<(String, String, String, String)>,
) -> AcceptanceCriteriaBlock {
    let base = format!("blocks.{}", block.id);
    let mut scenarios: Vec<AcceptanceScenario> = Vec::new();

    for sec in &block.sections {
        let kind = sec.kind.as_deref().unwrap_or("");
        let sec_path = format!("{base}.{kind}");
        let props = collect_object_props(sec.attrs.as_ref(), &sec.statements, &sec_path, allow_tbd, diags, tbds);
        collect_strings_from_json(&block.id, "acceptance_criteria", kind, &JsonValue::Object(props.clone()), strings);

        match kind {
            "scenario" => {
                let title = sec.title.clone().unwrap_or_default();
                let given = props.get("given").and_then(JsonValue::as_str).unwrap_or("").to_string();
                let when = props.get("when").and_then(JsonValue::as_str).unwrap_or("").to_string();
                let then = props.get("then").and_then(JsonValue::as_str).unwrap_or("").to_string();
                let ref_target = props.get("ref").and_then(JsonValue::as_str).map(str::to_string);
                scenarios.push(AcceptanceScenario {
                    title,
                    given,
                    when,
                    then,
                    ref_target,
                    cases: Vec::new(),
                });
            }
            "case" => {
                let id = sec.id.clone().or_else(|| sec.key.clone()).unwrap_or_default();
                let expected = props
                    .get("expected")
                    .map(|v| v.as_str().map(str::to_string).unwrap_or_else(|| v.to_string()))
                    .unwrap_or_default();
                let requirement_ref = props
                    .get("requirement_ref")
                    .and_then(JsonValue::as_str)
                    .map(str::to_string);
                let mut inputs = BTreeMap::new();
                if let Some(inp) = props.get("input").and_then(JsonValue::as_object) {
                    for (k, v) in inp {
                        inputs.insert(k.clone(), v.clone());
                    }
                }
                if let Some(arr) = props.get("inputs").and_then(JsonValue::as_array) {
                    for item in arr {
                        if let (Some(n), Some(v)) = (item.get("name").and_then(JsonValue::as_str), item.get("value")) {
                            inputs.insert(n.to_string(), v.clone());
                        }
                    }
                }
                if let Some(last) = scenarios.last_mut() {
                    last.cases.push(AcceptanceCase {
                        id,
                        inputs,
                        expected,
                        requirement_ref,
                    });
                } else {
                    diags.push(EngineDiagnostic::error(
                        "JIKU_ORPHAN_CASE",
                        "[case] declared before any [scenario].",
                        Some(sec_path),
                        sec.span,
                    ));
                }
            }
            _ => {
                diags.push(EngineDiagnostic::error(
                    "JIKU_UNKNOWN_SECTION",
                    format!("Unknown section '[{kind}]' in acceptance_criteria."),
                    Some(sec_path),
                    sec.span,
                ));
            }
        }
    }

    AcceptanceCriteriaBlock {
        id: block.id.clone(),
        title: block.title.clone(),
        scenarios,
    }
}

fn extract_content_media(props: &JsonMap<String, JsonValue>) -> BTreeMap<String, MediaPayload> {
    let mut out = BTreeMap::new();
    if let Some(content) = props.get("content").and_then(JsonValue::as_object) {
        for (media, body) in content {
            if let Some(obj) = body.as_object() {
                out.insert(
                    media.clone(),
                    MediaPayload {
                        schema: obj.get("schema").cloned(),
                        example: obj.get("example").cloned(),
                    },
                );
            }
        }
    }
    out
}

fn lower_api_operation(
    block: &BlockNode,
    allow_tbd: bool,
    diags: &mut Vec<EngineDiagnostic>,
    tbds: &mut Vec<TbdItem>,
    strings: &mut Vec<(String, String, String, String)>,
) -> ApiOperationBlock {
    let base = format!("blocks.{}", block.id);
    let props = collect_object_props(block.attrs.as_ref(), &block.statements, &base, allow_tbd, diags, tbds);
    collect_strings_from_json(&block.id, "api_operation", "", &JsonValue::Object(props.clone()), strings);

    let method = props.get("method").and_then(JsonValue::as_str).unwrap_or("").to_string();
    let path = props.get("path").and_then(JsonValue::as_str).unwrap_or("").to_string();
    let mut body_required = false;
    let mut parameters = Vec::new();
    let mut request_body = BTreeMap::new();
    let mut responses = BTreeMap::new();
    let mut has_response = false;

    for sec in &block.sections {
        let kind = sec.kind.as_deref().unwrap_or("");
        let sec_path = format!("{base}.{kind}");
        let sprops = collect_object_props(sec.attrs.as_ref(), &sec.statements, &sec_path, allow_tbd, diags, tbds);
        collect_strings_from_json(&block.id, "api_operation", kind, &JsonValue::Object(sprops.clone()), strings);

        match kind {
            "param" => {
                let mut param = JsonValue::Object(sprops);
                param["name"] = JsonValue::String(sec.key.clone().or_else(||sec.id.clone()).unwrap_or_default());
                parameters.push(param);
            }
            "request_body" => {
                body_required = sprops.get("required").and_then(JsonValue::as_bool).unwrap_or(false);
                request_body = extract_content_media(&sprops);
            }
            "response" => {
                let Some(status) = sec.key.clone().or_else(|| sec.id.clone()) else {
                    diags.push(EngineDiagnostic::error(
                        "JIKU_RESPONSE_STATUS",
                        "[response] requires a status code key.",
                        Some(sec_path),
                        sec.span,
                    ));
                    continue;
                };
                has_response = true;
                responses.insert(status, extract_content_media(&sprops));
            }
            "header" => {
                if !has_response {
                    diags.push(EngineDiagnostic::error(
                        "JIKU_ORPHAN_HEADER",
                        "[header] declared before any [response].",
                        Some(sec_path),
                        sec.span,
                    ));
                }
            }
            _ => {
                diags.push(EngineDiagnostic::error(
                    "JIKU_UNKNOWN_SECTION",
                    format!("Unknown section '[{kind}]' in api_operation."),
                    Some(sec_path),
                    sec.span,
                ));
            }
        }
    }

    ApiOperationBlock {
        id: block.id.clone(),
        title: block.title.clone(),
        method,
        path,
        request_body,
        body_required,
        parameters,
        responses,
    }
}

fn lower_data_model(
    block: &BlockNode,
    allow_tbd: bool,
    diags: &mut Vec<EngineDiagnostic>,
    tbds: &mut Vec<TbdItem>,
    strings: &mut Vec<(String, String, String, String)>,
) -> DataModelBlock {
    let base = format!("blocks.{}", block.id);
    let props = collect_object_props(block.attrs.as_ref(), &block.statements, &base, allow_tbd, diags, tbds);
    collect_strings_from_json(&block.id, "data_model", "", &JsonValue::Object(props.clone()), strings);

    let has_entities = block.sections.iter().any(|s| s.kind.as_deref() == Some("entity"));
    let has_tables = block.sections.iter().any(|s| matches!(s.kind.as_deref(), Some("table") | Some("group")));
    let mode = props
        .get("mode")
        .and_then(JsonValue::as_str)
        .map(str::to_string)
        .unwrap_or_else(|| {
            if has_entities && !has_tables {
                "logical".to_string()
            } else {
                "physical".to_string()
            }
        });

    let mut groups = Vec::new();
    let mut tables = Vec::new();
    let mut entities = Vec::new();
    let mut active_table = false;

    for sec in &block.sections {
        let kind = sec.kind.as_deref().unwrap_or("");
        let sec_path = format!("{base}.{kind}");
        let sprops = collect_object_props(sec.attrs.as_ref(), &sec.statements, &sec_path, allow_tbd, diags, tbds);
        collect_strings_from_json(&block.id, "data_model", kind, &JsonValue::Object(sprops.clone()), strings);

        match kind {
            "group" => {
                active_table = false;
                if mode != "physical" {
                    diags.push(EngineDiagnostic::error("JIKU_MODE_MISMATCH", "[group] requires physical mode.", Some(sec_path), sec.span));
                }
                let id = sec.id.clone().or_else(|| sec.key.clone()).unwrap_or_default();
                let title = sec.title.clone().unwrap_or_else(|| id.clone());
                groups.push(DataModelGroup { id, title });
            }
            "table" => {
                active_table = true;
                if mode != "physical" {
                    diags.push(EngineDiagnostic::error("JIKU_MODE_MISMATCH", "[table] requires physical mode.", Some(sec_path.clone()), sec.span));
                }
                if sprops.contains_key("columns") {
                    diags.push(EngineDiagnostic::error("JIKU_DATA_MODEL_COLUMNS_PROPERTY", "Table columns must be written as a pipe table.", Some(sec_path.clone()), sec.span));
                }
                let name = sec.id.clone().or_else(|| sec.key.clone()).unwrap_or_default();
                let group = sprops.get("group").and_then(JsonValue::as_str).map(str::to_string);
                let primary_key = json_str_list(sprops.get("primary_key"));
                let mut columns = Vec::new();
                let mut column_defs = Vec::new();
                let mut header_cols: Vec<String> = Vec::new();
                let mut saw_sep = false;
                for stmt in &sec.statements {
                    match stmt {
                        Statement::PipeRow(row) if !saw_sep && header_cols.is_empty() => {
                            header_cols = row
                                .cells
                                .iter()
                                .filter_map(value_to_string_repr)
                                .map(|s| s.trim().to_ascii_lowercase())
                                .collect();
                        }
                        Statement::PipeSep(_) => saw_sep = true,
                        Statement::PipeRow(row) if saw_sep => {
                            let vals: Vec<String> = row
                                .cells
                                .iter()
                                .map(|c| value_to_string_repr(c).unwrap_or_default())
                                .collect();
                            let idx_of = |key: &str, fallback: usize| -> Option<usize> {
                                header_cols
                                    .iter()
                                    .position(|h| h == key)
                                    .or(if header_cols.is_empty() { Some(fallback) } else { None })
                            };
                            let col_name = idx_of("name", 0)
                                .and_then(|i| vals.get(i))
                                .cloned()
                                .or_else(|| vals.first().cloned())
                                .unwrap_or_default();
                            if col_name.is_empty() {
                                continue;
                            }
                            columns.push(col_name.clone());
                            let col_type = idx_of("type", 1)
                                .and_then(|i| vals.get(i))
                                .filter(|s| !s.is_empty())
                                .cloned()
                                .unwrap_or_else(|| "text".to_string());
                            let nullable = idx_of("nullable", 2)
                                .and_then(|i| vals.get(i))
                                .map(|s| s.eq_ignore_ascii_case("true"))
                                .unwrap_or(true);
                            let row_attrs = collect_object_props(
                                row.attrs.as_ref(),
                                &[],
                                &sec_path,
                                allow_tbd,
                                diags,
                                tbds,
                            );
                            let default = idx_of("default", 99)
                                .and_then(|i| vals.get(i))
                                .filter(|s| !s.is_empty() && s.as_str() != "null")
                                .cloned()
                                .or_else(|| {
                                    row_attrs
                                        .get("default")
                                        .and_then(JsonValue::as_str)
                                        .map(str::to_string)
                                });
                            let description = idx_of("description", 3)
                                .and_then(|i| vals.get(i))
                                .filter(|s| !s.is_empty() && s.as_str() != "null")
                                .cloned();
                            let enum_values = json_str_list(row_attrs.get("enum"));
                            let r#ref = row_attrs
                                .get("ref")
                                .and_then(JsonValue::as_str)
                                .map(str::to_string);
                            column_defs.push(DataModelColumnDef {
                                name: col_name,
                                col_type,
                                nullable,
                                default,
                                description,
                                enum_values,
                                r#ref,
                            });
                        }
                        _ => {}
                    }
                }
                tables.push(DataModelTable {
                    name,
                    group,
                    primary_key,
                    columns,
                    column_defs,
                    indexes: Vec::new(),
                    foreign_keys: Vec::new(),
                });
            }
            "index" => {
                if !active_table {
                    diags.push(EngineDiagnostic::error("JIKU_ORPHAN_INDEX", "[index] requires a preceding [table].", Some(sec_path), sec.span));
                } else if let Some(tbl) = tables.last_mut() {
                    let idx_name = sec
                        .id
                        .clone()
                        .or_else(|| sec.key.clone())
                        .or_else(|| sprops.get("name").and_then(JsonValue::as_str).map(str::to_string))
                        .unwrap_or_else(|| format!("idx_{}_{}", tbl.name, tbl.indexes.len() + 1));
                    let idx_cols = json_str_list(sprops.get("columns"));
                    let unique = sprops.get("unique").and_then(JsonValue::as_bool).unwrap_or(false);
                    if !idx_cols.is_empty() {
                        tbl.indexes.push(DataModelIndex {
                            name: idx_name,
                            columns: idx_cols,
                            unique,
                        });
                    }
                }
            }
            "fk" => {
                if !active_table {
                    diags.push(EngineDiagnostic::error("JIKU_ORPHAN_FK", "[fk] requires a preceding [table].", Some(sec_path), sec.span));
                } else if let Some(tbl) = tables.last_mut() {
                    let fk_cols = json_str_list(sprops.get("columns"));
                    let ref_table = sprops
                        .get("references")
                        .and_then(JsonValue::as_object)
                        .and_then(|o| o.get("table"))
                        .and_then(JsonValue::as_str)
                        .or_else(|| sprops.get("ref_table").and_then(JsonValue::as_str))
                        .unwrap_or("")
                        .to_string();
                    let ref_cols = sprops
                        .get("references")
                        .and_then(JsonValue::as_object)
                        .map(|o| json_str_list(o.get("columns")))
                        .unwrap_or_else(|| json_str_list(sprops.get("ref_columns")));
                    if !fk_cols.is_empty() && !ref_table.is_empty() {
                        tbl.foreign_keys.push(DataModelFk {
                            columns: fk_cols,
                            ref_table,
                            ref_columns: ref_cols,
                        });
                    }
                }
            }
            "entity" => {
                active_table = false;
                if mode != "logical" {
                    diags.push(EngineDiagnostic::error("JIKU_MODE_MISMATCH", "[entity] requires logical mode.", Some(sec_path), sec.span));
                }
                entities.push(sec.id.clone().or_else(|| sec.key.clone()).unwrap_or_default());
            }
            "relations" => {
                active_table = false;
                if mode != "logical" {
                    diags.push(EngineDiagnostic::error("JIKU_MODE_MISMATCH", "[relations] requires logical mode.", Some(sec_path), sec.span));
                }
            }
            _ => {
                diags.push(EngineDiagnostic::error("JIKU_UNKNOWN_SECTION", format!("Unknown section '[{kind}]' in data_model."), Some(sec_path), sec.span));
            }
        }
    }

    DataModelBlock {
        id: block.id.clone(),
        title: block.title.clone(),
        mode,
        groups,
        tables,
        entities,
    }
}

pub fn lower_ast(ast: &DocumentAst, allow_tbd: bool) -> LoweringOutput {
    let mut diagnostics = Vec::new();
    let mut tbd_items = Vec::new();
    let mut all_strings = Vec::new();

    let Some(header) = &ast.header else {
        diagnostics.push(EngineDiagnostic::error(
            "JIKU_MISSING_HEADER",
            "Missing [spec KEY] \"Title\" document header.",
            None,
            ast.span,
        ));
        return LoweringOutput {
            document: None,
            diagnostics,
            tbd_items,
            all_strings,
        };
    };

    let page_props = collect_object_props(
        header.attrs.as_ref(),
        &ast.properties
            .iter()
            .cloned()
            .map(Statement::Property)
            .collect::<Vec<_>>(),
        "",
        allow_tbd,
        &mut diagnostics,
        &mut tbd_items,
    );

    if page_props.contains_key("blocks") {
        diagnostics.push(EngineDiagnostic::error(
            "JIKU_DUPLICATE_KEY",
            "Top-level 'blocks' property is reserved for block declarations.",
            Some("blocks".to_string()),
            header.span,
        ));
    }

    let version = match page_props.get("version") {
        None => 1,
        Some(v) if v.as_i64() == Some(1) => 1,
        Some(_) => {
            diagnostics.push(EngineDiagnostic::error(
                "JIKU_SCHEMA_INVALID",
                "Document version must be 1.",
                Some("version".to_string()),
                header.span,
            ));
            1
        }
    };

    let description = page_props.get("description").and_then(JsonValue::as_str).map(str::to_string);
    let lang = page_props.get("lang").and_then(JsonValue::as_str).map(str::to_string);

    let mut seen_ids = HashSet::new();
    let mut blocks = Vec::new();

    for blk in &ast.blocks {
        if !seen_ids.insert(blk.id.clone()) {
            diagnostics.push(EngineDiagnostic::error(
                "JIKU_SCHEMA_INVALID",
                format!("Duplicate block id '#{}'.", blk.id),
                Some(format!("blocks.{}", blk.id)),
                blk.span,
            ));
        }
        all_strings.push((blk.id.clone(), blk.block_type.clone(), "title".to_string(), blk.title.clone()));

        match blk.block_type.as_str() {
            "state_transitions" => blocks.push(SpecBlock::StateTransitions(lower_state_transitions(
                blk,
                allow_tbd,
                &mut diagnostics,
                &mut tbd_items,
                &mut all_strings,
            ))),
            "decision_table" => blocks.push(SpecBlock::DecisionTable(lower_decision_table(
                blk,
                allow_tbd,
                &mut diagnostics,
                &mut tbd_items,
                &mut all_strings,
            ))),
            "permission_matrix" => blocks.push(SpecBlock::PermissionMatrix(lower_permission_matrix(
                blk,
                allow_tbd,
                &mut diagnostics,
                &mut tbd_items,
                &mut all_strings,
            ))),
            "acceptance_criteria" => blocks.push(SpecBlock::AcceptanceCriteria(lower_acceptance_criteria(
                blk,
                allow_tbd,
                &mut diagnostics,
                &mut tbd_items,
                &mut all_strings,
            ))),
            "api_operation" => blocks.push(SpecBlock::ApiOperation(lower_api_operation(
                blk,
                allow_tbd,
                &mut diagnostics,
                &mut tbd_items,
                &mut all_strings,
            ))),
            "data_model" => blocks.push(SpecBlock::DataModel(lower_data_model(
                blk,
                allow_tbd,
                &mut diagnostics,
                &mut tbd_items,
                &mut all_strings,
            ))),
            other if other.starts_with("x-") => {
                if !is_valid_extension_type(other) {
                    diagnostics.push(EngineDiagnostic::error(
                        "JIKU_SCHEMA_INVALID",
                        format!("Invalid extension block type '{other}'."),
                        Some(format!("blocks.{}", blk.id)),
                        blk.span,
                    ));
                } else {
                    diagnostics.push(EngineDiagnostic::warning(
                        "JIKU_EXTENSION_BLOCK",
                        format!("Extension block '{other}' (#{}) is preserved without schema validation.", blk.id),
                        Some(format!("blocks.{}", blk.id)),
                        blk.span,
                    ));
                    let ext = extension::lower(
                        blk.clone(), &header.spec_key, allow_tbd, &mut diagnostics, &mut tbd_items,
                    );
                    // Text hygiene applies to all strings (lowering `6) without
                    // interpreting any extension-specific semantics or references.
                    collect_strings_from_json(&blk.id, other, "properties", &ext.properties, &mut all_strings);
                    for (i, section) in ext.sections.iter().enumerate() {
                        collect_strings_from_json(&blk.id, other, &format!("sections[{i}]"), section, &mut all_strings);
                    }
                    blocks.push(SpecBlock::Extension(ext));
                }
            }
            other => {
                diagnostics.push(EngineDiagnostic::error(
                    "JIKU_SCHEMA_INVALID",
                    format!("Unknown block type '{other}'. Supported standard blocks: {}.", STANDARD_BLOCK_TYPES.join(", ")),
                    Some(format!("blocks.{}", blk.id)),
                    blk.span,
                ));
            }
        }
    }

    if blocks.is_empty() {
        diagnostics.push(EngineDiagnostic::error(
            "JIKU_SCHEMA_INVALID",
            "Document must declare at least one block.",
            Some("blocks".to_string()),
            header.span,
        ));
    }

    let has_errors = diagnostics.iter().any(|d| d.severity == "error");
    let document = if has_errors {
        None
    } else {
        Some(SpecDocument {
            spec_key: header.spec_key.clone(),
            title: header.title.clone(),
            version,
            description,
            lang,
            blocks,
        })
    };

    LoweringOutput {
        document,
        diagnostics,
        tbd_items,
        all_strings,
    }
}
