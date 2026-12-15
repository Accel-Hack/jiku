//! Interval & numeric predicate engine + deterministic decision-table verification.

use crate::model::{ConditionCell, DecisionTableBlock};
use serde::{Deserialize, Serialize};

pub const MAX_DECISION_GAP_COMBINATIONS: usize = 64;

#[derive(Debug, Clone, PartialEq)]
pub enum Predicate {
    Wildcard,
    Exact(String),
    Number(f64),
    NotEqual(f64),
    Interval {
        min: f64,
        min_inclusive: bool,
        max: f64,
        max_inclusive: bool,
    },
    List(Vec<Predicate>),
}

fn parse_number(s: &str) -> Option<f64> {
    let t = s.trim();
    if t.is_empty() {
        return None;
    }
    t.parse::<f64>().ok().filter(|n| n.is_finite())
}

pub fn parse_single_predicate(raw: &str) -> Predicate {
    let s = raw.trim();
    if s == "*" {
        return Predicate::Wildcard;
    }
    if let Some(rest) = s.strip_prefix("<=") {
        if let Some(n) = parse_number(rest) {
            return Predicate::Interval {
                min: f64::NEG_INFINITY,
                min_inclusive: false,
                max: n,
                max_inclusive: true,
            };
        }
    } else if let Some(rest) = s.strip_prefix(">=") {
        if let Some(n) = parse_number(rest) {
            return Predicate::Interval {
                min: n,
                min_inclusive: true,
                max: f64::INFINITY,
                max_inclusive: false,
            };
        }
    } else if let Some(rest) = s.strip_prefix("!=") {
        if let Some(n) = parse_number(rest) {
            return Predicate::NotEqual(n);
        }
    } else if let Some(rest) = s.strip_prefix('<') {
        if let Some(n) = parse_number(rest) {
            return Predicate::Interval {
                min: f64::NEG_INFINITY,
                min_inclusive: false,
                max: n,
                max_inclusive: false,
            };
        }
    } else if let Some(rest) = s.strip_prefix('>') {
        if let Some(n) = parse_number(rest) {
            return Predicate::Interval {
                min: n,
                min_inclusive: false,
                max: f64::INFINITY,
                max_inclusive: false,
            };
        }
    }

    if let Some((a, b)) = s.split_once("..<") {
        if let (Some(lo), Some(hi)) = (parse_number(a), parse_number(b)) {
            return Predicate::Interval {
                min: lo,
                min_inclusive: true,
                max: hi,
                max_inclusive: false,
            };
        }
    } else if let Some((a, b)) = s.split_once("..") {
        if let (Some(lo), Some(hi)) = (parse_number(a), parse_number(b)) {
            return Predicate::Interval {
                min: lo,
                min_inclusive: true,
                max: hi,
                max_inclusive: true,
            };
        }
    }

    if let Some(n) = parse_number(s) {
        return Predicate::Number(n);
    }

    Predicate::Exact(s.to_string())
}

pub fn parse_cell_predicate(cell: &ConditionCell) -> Predicate {
    match cell {
        ConditionCell::Single(s) => parse_single_predicate(s),
        ConditionCell::Multi(items) => {
            Predicate::List(items.iter().map(|s| parse_single_predicate(s)).collect())
        }
    }
}

fn interval_contains(
    min: f64,
    min_inc: bool,
    max: f64,
    max_inc: bool,
    x: f64,
) -> bool {
    let low_ok = if min_inc { x >= min } else { x > min };
    let high_ok = if max_inc { x <= max } else { x < max };
    low_ok && high_ok
}

fn intervals_overlap(
    a_min: f64,
    a_min_inc: bool,
    a_max: f64,
    a_max_inc: bool,
    b_min: f64,
    b_min_inc: bool,
    b_max: f64,
    b_max_inc: bool,
) -> bool {
    let (lo, lo_inc) = if a_min > b_min {
        (a_min, a_min_inc)
    } else if b_min > a_min {
        (b_min, b_min_inc)
    } else {
        (a_min, a_min_inc && b_min_inc)
    };
    let (hi, hi_inc) = if a_max < b_max {
        (a_max, a_max_inc)
    } else if b_max < a_max {
        (b_max, b_max_inc)
    } else {
        (a_max, a_max_inc && b_max_inc)
    };
    if lo < hi {
        true
    } else if lo == hi {
        lo_inc && hi_inc
    } else {
        false
    }
}

pub fn predicate_matches_input(pred: &Predicate, raw_input: &str) -> bool {
    let input = raw_input.trim();
    match pred {
        Predicate::Wildcard => true,
        Predicate::Exact(s) => s == input,
        Predicate::Number(n) => parse_number(input).is_some_and(|x| x == *n),
        Predicate::NotEqual(n) => parse_number(input).is_some_and(|x| x != *n),
        Predicate::Interval {
            min,
            min_inclusive,
            max,
            max_inclusive,
        } => {
            if let Some(x) = parse_number(input) {
                interval_contains(*min, *min_inclusive, *max, *max_inclusive, x)
            } else {
                // Allow exact string match when domain uses predicate label like ">= $50"
                false
            }
        }
        Predicate::List(items) => items.iter().any(|p| predicate_matches_input(p, input)),
    }
}

pub fn predicates_overlap(a: &Predicate, b: &Predicate) -> bool {
    match (a, b) {
        (Predicate::Wildcard, _) | (_, Predicate::Wildcard) => true,
        (Predicate::List(items), other) => items.iter().any(|x| predicates_overlap(x, other)),
        (other, Predicate::List(items)) => items.iter().any(|x| predicates_overlap(other, x)),
        (Predicate::Exact(x), Predicate::Exact(y)) => x == y,
        (Predicate::Number(x), Predicate::Number(y)) => x == y,
        (Predicate::NotEqual(_), Predicate::NotEqual(_)) => true,
        (Predicate::NotEqual(x), Predicate::Number(y))
        | (Predicate::Number(y), Predicate::NotEqual(x)) => x != y,
        (
            Predicate::Number(x),
            Predicate::Interval {
                min,
                min_inclusive,
                max,
                max_inclusive,
            },
        )
        | (
            Predicate::Interval {
                min,
                min_inclusive,
                max,
                max_inclusive,
            },
            Predicate::Number(x),
        ) => interval_contains(*min, *min_inclusive, *max, *max_inclusive, *x),
        (
            Predicate::NotEqual(x),
            Predicate::Interval {
                min,
                min_inclusive,
                max,
                max_inclusive,
            },
        )
        | (
            Predicate::Interval {
                min,
                min_inclusive,
                max,
                max_inclusive,
            },
            Predicate::NotEqual(x),
        ) => !(*min == *max && *min == *x && *min_inclusive && *max_inclusive),
        (
            Predicate::Interval {
                min: a_min,
                min_inclusive: a_min_inc,
                max: a_max,
                max_inclusive: a_max_inc,
            },
            Predicate::Interval {
                min: b_min,
                min_inclusive: b_min_inc,
                max: b_max,
                max_inclusive: b_max_inc,
            },
        ) => intervals_overlap(
            *a_min,
            *a_min_inc,
            *a_max,
            *a_max_inc,
            *b_min,
            *b_min_inc,
            *b_max,
            *b_max_inc,
        ),
        _ => false,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DecisionConflict {
    pub row_a: usize, // 1-based
    pub row_b: usize, // 1-based
    pub policy: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DecisionGapResult {
    pub truncated: bool,
    pub uncovered: Vec<Vec<String>>,
}

pub fn detect_decision_table_conflicts(table: &DecisionTableBlock) -> Vec<DecisionConflict> {
    if table.hit_policy != "unique" && table.hit_policy != "any" {
        return Vec::new();
    }
    let parsed: Vec<Vec<Predicate>> = table
        .rules
        .iter()
        .map(|r| r.values.iter().map(parse_cell_predicate).collect())
        .collect();
    let mut conflicts = Vec::new();
    for i in 0..parsed.len() {
        for j in (i + 1)..parsed.len() {
            if parsed[i].len() != parsed[j].len() {
                continue;
            }
            let overlaps = parsed[i]
                .iter()
                .zip(parsed[j].iter())
                .all(|(a, b)| predicates_overlap(a, b));
            if !overlaps {
                continue;
            }
            if table.hit_policy == "any" && table.rules[i].outcomes == table.rules[j].outcomes {
                continue;
            }
            conflicts.push(DecisionConflict {
                row_a: i + 1,
                row_b: j + 1,
                policy: table.hit_policy.clone(),
            });
        }
    }
    conflicts
}

pub fn evaluate_decision_table(
    table: &DecisionTableBlock,
    inputs: &[String],
) -> Result<Option<Vec<String>>, String> {
    let mut matched_indices = Vec::new();
    for (idx, rule) in table.rules.iter().enumerate() {
        if rule.values.len() != inputs.len() {
            continue;
        }
        let ok = rule.values.iter().zip(inputs.iter()).all(|(cell, inp)| {
            // Exact text match on raw cell or predicate match on parsed predicate
            match cell {
                ConditionCell::Single(s) if s.trim() == inp.trim() => true,
                ConditionCell::Multi(list) if list.iter().any(|s| s.trim() == inp.trim()) => true,
                _ => predicate_matches_input(&parse_cell_predicate(cell), inp),
            }
        });
        if ok {
            matched_indices.push(idx);
        }
    }

    if matched_indices.is_empty() {
        return Ok(None);
    }

    match table.hit_policy.as_str() {
        "unique" => {
            if matched_indices.len() > 1 {
                return Err(format!(
                    "unique policy conflict: matched rows {:?}",
                    matched_indices.iter().map(|i| i + 1).collect::<Vec<_>>()
                ));
            }
            Ok(Some(table.rules[matched_indices[0]].outcomes.clone()))
        }
        "any" => {
            let first = &table.rules[matched_indices[0]].outcomes;
            if matched_indices
                .iter()
                .any(|&i| &table.rules[i].outcomes != first)
            {
                return Err("any policy conflict: differing outcomes".to_string());
            }
            Ok(Some(first.clone()))
        }
        "collect" => {
            let mut all = Vec::new();
            for i in matched_indices {
                all.extend(table.rules[i].outcomes.clone());
            }
            Ok(Some(all))
        }
        _ => Ok(Some(table.rules[matched_indices[0]].outcomes.clone())),
    }
}

pub fn detect_decision_table_gaps(table: &DecisionTableBlock) -> DecisionGapResult {
    if table.conditions.is_empty() {
        return DecisionGapResult {
            truncated: false,
            uncovered: Vec::new(),
        };
    }
    let mut domains = Vec::with_capacity(table.conditions.len());
    let mut total = 1usize;
    for col in &table.conditions {
        let Some(vals) = table.condition_domains.get(col) else {
            return DecisionGapResult {
                truncated: false,
                uncovered: Vec::new(),
            };
        };
        if vals.is_empty() {
            return DecisionGapResult {
                truncated: false,
                uncovered: Vec::new(),
            };
        }
        total = total.saturating_mul(vals.len());
        if total > MAX_DECISION_GAP_COMBINATIONS {
            return DecisionGapResult {
                truncated: true,
                uncovered: Vec::new(),
            };
        }
        domains.push(vals);
    }

    let mut combos: Vec<Vec<String>> = vec![Vec::new()];
    for dom in domains {
        let mut next = Vec::with_capacity(combos.len() * dom.len());
        for prefix in &combos {
            for val in dom {
                let mut row = prefix.clone();
                row.push(val.clone());
                next.push(row);
            }
        }
        combos = next;
    }

    let mut uncovered = Vec::new();
    for combo in combos {
        let covered = table.rules.iter().any(|rule| {
            rule.values.len() == combo.len()
                && rule.values.iter().zip(combo.iter()).all(|(cell, val)| {
                    match cell {
                        ConditionCell::Single(s) if s.trim() == val.trim() => true,
                        ConditionCell::Multi(l) if l.iter().any(|s| s.trim() == val.trim()) => true,
                        _ => {
                            let val_pred = parse_single_predicate(val);
                            let cell_pred = parse_cell_predicate(cell);
                            predicate_matches_input(&cell_pred, val)
                                || predicates_overlap(&cell_pred, &val_pred)
                        }
                    }
                })
        });
        if !covered {
            uncovered.push(combo);
        }
    }

    DecisionGapResult {
        truncated: false,
        uncovered,
    }
}
