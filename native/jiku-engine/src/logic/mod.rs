//! Full Layer 3 declarative verification, behavioral diff, acceptance cross-execution,
//! and test-oracle extraction engine — single source of truth shared by Rust native CLI
//! and WASM/TypeScript bindings.

pub mod acceptance_oracle;
pub mod bdd;
pub mod contracts;
pub mod cross_block;
pub mod decision;
pub mod repair;
pub mod state_machine;
pub mod symbolic_decision;
pub mod symbolic_state;

use serde::de::{MapAccess, Visitor};
use serde::ser::SerializeMap;
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use serde_json::Value as JsonValue;
use std::fmt;
use std::marker::PhantomData;

/// Deterministic insertion-ordered string-keyed map with zero external crate dependencies.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OrderedMap<V>(pub Vec<(String, V)>);

impl<V> Default for OrderedMap<V> {
    fn default() -> Self {
        Self(Vec::new())
    }
}

impl<V> OrderedMap<V> {
    pub fn new() -> Self {
        Self(Vec::new())
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    pub fn len(&self) -> usize {
        self.0.len()
    }

    pub fn get(&self, key: &str) -> Option<&V> {
        self.0.iter().find(|(k, _)| k == key).map(|(_, v)| v)
    }

    pub fn contains_key(&self, key: &str) -> bool {
        self.0.iter().any(|(k, _)| k == key)
    }

    pub fn insert(&mut self, key: String, value: V) {
        if let Some((_, existing)) = self.0.iter_mut().find(|(k, _)| k == &key) {
            *existing = value;
        } else {
            self.0.push((key, value));
        }
    }

    pub fn iter(&self) -> std::slice::Iter<'_, (String, V)> {
        self.0.iter()
    }
}

impl<V: Serialize> Serialize for OrderedMap<V> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut map = serializer.serialize_map(Some(self.0.len()))?;
        for (k, v) in &self.0 {
            map.serialize_entry(k, v)?;
        }
        map.end()
    }
}

impl<'de, V: Deserialize<'de>> Deserialize<'de> for OrderedMap<V> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct OrderedMapVisitor<V>(PhantomData<V>);

        impl<'de, V: Deserialize<'de>> Visitor<'de> for OrderedMapVisitor<V> {
            type Value = OrderedMap<V>;

            fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
                formatter.write_str("a JSON object")
            }

            fn visit_map<A: MapAccess<'de>>(self, mut access: A) -> Result<Self::Value, A::Error> {
                let mut out = OrderedMap::new();
                while let Some((k, v)) = access.next_entry::<String, V>()? {
                    out.insert(k, v);
                }
                Ok(out)
            }
        }

        deserializer.deserialize_map(OrderedMapVisitor(PhantomData))
    }
}

// ---------- Shared Input DTOs matching SpecDocument / BlockOf JSON ----------

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct InputTransitionRequires {
    #[serde(default)]
    pub axes: Option<OrderedMap<Vec<String>>>,
    #[serde(default)]
    pub flags: Option<OrderedMap<bool>>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct InputStateItem {
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub attributes: Option<Vec<String>>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct InputCreationEdge {
    pub to: String,
    pub event: String,
    #[serde(default)]
    pub guard: Option<String>,
    #[serde(default)]
    pub requires: Option<InputTransitionRequires>,
    #[serde(default)]
    pub set_flags: Option<OrderedMap<bool>>,
    #[serde(default)]
    pub sync: Option<String>,
    #[serde(default)]
    pub decision_ref: Option<String>,
    #[serde(default)]
    pub decision_outcome: Option<String>,
    #[serde(default)]
    pub allowed_roles: Option<Vec<String>>,
    #[serde(default)]
    pub r#ref: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct InputTransitionEdge {
    pub from: String,
    pub to: String,
    pub event: String,
    #[serde(default)]
    pub guard: Option<String>,
    #[serde(default)]
    pub requires: Option<InputTransitionRequires>,
    #[serde(default)]
    pub set_flags: Option<OrderedMap<bool>>,
    #[serde(default)]
    pub sync: Option<String>,
    #[serde(default)]
    pub decision_ref: Option<String>,
    #[serde(default)]
    pub decision_outcome: Option<String>,
    #[serde(default)]
    pub allowed_roles: Option<Vec<String>>,
    #[serde(default)]
    pub r#ref: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct InputAxis {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub initial: Option<String>,
    #[serde(default)]
    pub terminal: Option<Vec<String>>,
    #[serde(default)]
    pub states: Option<Vec<InputStateItem>>,
    #[serde(default)]
    pub creation_transitions: Option<Vec<InputCreationEdge>>,
    #[serde(default)]
    pub transitions: Vec<InputTransitionEdge>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct InputFlag {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub default: Option<bool>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub set_when: Option<String>,
    #[serde(default)]
    pub clear_when: Option<String>,
    #[serde(default)]
    pub impact: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize, PartialEq, Eq)]
pub struct InputInvariantForbid {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub axes: Option<OrderedMap<Vec<String>>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub states: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub flags: Option<OrderedMap<bool>>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
pub struct InputInvariantPrecedence {
    pub target: InputInvariantForbid,
    pub requires: InputInvariantForbid,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
pub struct InputInvariantEventually {
    pub from: InputInvariantForbid,
    pub target: InputInvariantForbid,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
pub struct InputInvariantIrreversible {
    pub when: InputInvariantForbid,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub forbid_after: Option<InputInvariantForbid>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct InputDeclaredInvariant {
    pub id: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub forbid: Option<InputInvariantForbid>,
    #[serde(default)]
    pub precedence: Option<InputInvariantPrecedence>,
    #[serde(default)]
    pub eventually: Option<InputInvariantEventually>,
    #[serde(default)]
    pub irreversible: Option<InputInvariantIrreversible>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct InputStateTransitionsBlock {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default = "default_single_mode")]
    pub mode: String,
    #[serde(default)]
    pub initial: Option<String>,
    #[serde(default)]
    pub terminal: Option<Vec<String>>,
    #[serde(default)]
    pub states: Option<Vec<InputStateItem>>,
    #[serde(default)]
    pub creation_transitions: Option<Vec<InputCreationEdge>>,
    #[serde(default)]
    pub transitions: Option<Vec<InputTransitionEdge>>,
    #[serde(default)]
    pub axes: Option<Vec<InputAxis>>,
    #[serde(default)]
    pub flags: Option<Vec<InputFlag>>,
    #[serde(default)]
    pub invariants: Option<Vec<InputDeclaredInvariant>>,
}

fn default_single_mode() -> String {
    "single".to_owned()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(untagged)]
pub enum InputConditionCell {
    Single(String),
    Multi(Vec<String>),
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct InputDecisionRule {
    #[serde(default)]
    pub values: Vec<InputConditionCell>,
    #[serde(default)]
    pub outcomes: Vec<String>,
    #[serde(default)]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct InputDecisionTableBlock {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub hit_policy: Option<String>,
    #[serde(default)]
    pub conditions: Vec<String>,
    #[serde(default)]
    pub condition_domains: Option<OrderedMap<Vec<String>>>,
    #[serde(default)]
    pub outcome_columns: Option<Vec<String>>,
    #[serde(default)]
    pub rules: Vec<InputDecisionRule>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct InputPermissionRole {
    pub id: String,
    pub title: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct InputPermissionAction {
    pub action: String,
    #[serde(default)]
    pub resource: Option<String>,
    #[serde(default)]
    pub permissions: OrderedMap<String>,
    #[serde(default)]
    pub condition: Option<String>,
    #[serde(default)]
    pub r#ref: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct InputPermissionMatrixBlock {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub roles: Vec<InputPermissionRole>,
    #[serde(default)]
    pub actions: Vec<InputPermissionAction>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct InputDataModelColumn {
    pub name: String,
    #[serde(default)]
    pub r#type: Option<String>,
    #[serde(default)]
    pub nullable: bool,
    #[serde(rename = "enum", default)]
    pub enum_values: Option<Vec<String>>,
    #[serde(default)]
    pub r#ref: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct InputDataModelTable {
    pub name: String,
    #[serde(default)]
    pub columns: Vec<InputDataModelColumn>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct InputDataModelBlock {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub mode: String,
    #[serde(default)]
    pub tables: Option<Vec<InputDataModelTable>>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct InputAcceptanceInput {
    pub name: String,
    pub value: JsonValue,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct InputAcceptanceCase {
    pub id: String,
    #[serde(default)]
    pub inputs: Vec<InputAcceptanceInput>,
    #[serde(default)]
    pub expected: String,
    #[serde(default)]
    pub requirement_ref: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct InputAcceptanceScenario {
    pub title: String,
    #[serde(default)]
    pub r#ref: Option<String>,
    #[serde(default)]
    pub cases: Option<Vec<InputAcceptanceCase>>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct InputAcceptanceCriteriaBlock {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub scenarios: Vec<InputAcceptanceScenario>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct InputSpecDocLite {
    pub spec_key: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub blocks: Vec<JsonValue>,
}
