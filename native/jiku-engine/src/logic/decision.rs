//! Full Layer 3 decision-table interval predicate algebra, evaluation, conflict
//! detection, gap analysis, and behavioral diff — matching `src/specs/logic.ts`.

use crate::logic::symbolic_decision::{
    DEFAULT_MAX_SYMBOLIC_NODES, SymbolicDecisionDiffRegion, SymbolicRegion, check_gaps_symbolic,
    check_decision_table_equivalence,
};
use crate::logic::{InputConditionCell, InputDecisionTableBlock};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

const DEFAULT_MAX_BEHAVIOR_DIFF_COMBINATIONS: usize = 256;

#[derive(Debug, Clone, Copy)]
pub(crate) struct NumericInterval {
    pub(crate) low: f64,
    pub(crate) low_closed: bool,
    pub(crate) high: f64,
    pub(crate) high_closed: bool,
}

fn is_interval_non_empty(iv: NumericInterval) -> bool {
    iv.low < iv.high || (iv.low == iv.high && iv.low_closed && iv.high_closed)
}

fn intersect_two_intervals(a: NumericInterval, b: NumericInterval) -> Option<NumericInterval> {
    let (low, low_closed) = if a.low > b.low {
        (a.low, a.low_closed)
    } else if b.low > a.low {
        (b.low, b.low_closed)
    } else {
        (a.low, a.low_closed && b.low_closed)
    };
    let (high, high_closed) = if a.high < b.high {
        (a.high, a.high_closed)
    } else if b.high < a.high {
        (b.high, b.high_closed)
    } else {
        (a.high, a.high_closed && b.high_closed)
    };
    let res = NumericInterval {
        low,
        low_closed,
        high,
        high_closed,
    };
    if is_interval_non_empty(res) {
        Some(res)
    } else {
        None
    }
}

pub(crate) fn interval_contains(iv: NumericInterval, x: f64) -> bool {
    let low_ok = if iv.low_closed {
        x >= iv.low
    } else {
        x > iv.low
    };
    let high_ok = if iv.high_closed {
        x <= iv.high
    } else {
        x < iv.high
    };
    low_ok && high_ok
}

pub(crate) fn pick_interval_witness(iv: NumericInterval) -> f64 {
    if iv.low.is_finite() && iv.high.is_finite() {
        if iv.low == iv.high {
            return iv.low;
        }
        if iv.low_closed {
            return iv.low;
        }
        if iv.high_closed {
            return iv.high;
        }
        let diff = iv.high - iv.low;
        if diff >= 2.0 && iv.low.fract() == 0.0 && iv.high.fract() == 0.0 {
            return ((iv.low + iv.high) / 2.0).floor();
        }
        return (iv.low + iv.high) / 2.0;
    }
    if iv.low.is_finite() {
        return if iv.low_closed { iv.low } else { iv.low + 1.0 };
    }
    if iv.high.is_finite() {
        return if iv.high_closed {
            iv.high
        } else {
            iv.high - 1.0
        };
    }
    0.0
}

pub(crate) fn format_js_number(n: f64) -> String {
    let n = if n == 0.0 { 0.0 } else { n };
    n.to_string()
}

fn is_plain_number(s: &str) -> bool {
    let bytes = s.as_bytes();
    if bytes.is_empty() {
        return false;
    }
    let mut i = 0usize;
    if bytes[i] == b'-' {
        i += 1;
        if i >= bytes.len() {
            return false;
        }
    }
    let int_start = i;
    while i < bytes.len() && bytes[i].is_ascii_digit() {
        i += 1;
    }
    if i == int_start {
        return false;
    }
    if i == bytes.len() {
        return true;
    }
    if bytes[i] == b'.' {
        i += 1;
        let frac_start = i;
        while i < bytes.len() && bytes[i].is_ascii_digit() {
            i += 1;
        }
        return i > frac_start && i == bytes.len();
    }
    false
}

fn parse_plain_number(s: &str) -> Option<f64> {
    if !is_plain_number(s) {
        return None;
    }
    s.parse::<f64>().ok().filter(|n| n.is_finite())
}

fn parse_numeric_predicate_intervals(atom: &str) -> Option<Vec<NumericInterval>> {
    let trimmed = atom.trim();

    if let Some(pos) = trimmed.find("..<") {
        let lo_str = &trimmed[..pos];
        let hi_str = &trimmed[pos + 3..];
        if let (Some(min), Some(max)) = (parse_plain_number(lo_str), parse_plain_number(hi_str)) {
            let iv = NumericInterval {
                low: min,
                low_closed: true,
                high: max,
                high_closed: false,
            };
            return Some(if is_interval_non_empty(iv) {
                vec![iv]
            } else {
                Vec::new()
            });
        }
    } else if let Some(pos) = trimmed.find("..") {
        let lo_str = &trimmed[..pos];
        let hi_str = &trimmed[pos + 2..];
        if let (Some(min), Some(max)) = (parse_plain_number(lo_str), parse_plain_number(hi_str)) {
            let iv = NumericInterval {
                low: min,
                low_closed: true,
                high: max,
                high_closed: true,
            };
            return Some(if is_interval_non_empty(iv) {
                vec![iv]
            } else {
                Vec::new()
            });
        }
    }

    let (op, rest) = if let Some(r) = trimmed.strip_prefix("<=") {
        ("<=", r)
    } else if let Some(r) = trimmed.strip_prefix(">=") {
        (">=", r)
    } else if let Some(r) = trimmed.strip_prefix("!=") {
        ("!=", r)
    } else if let Some(r) = trimmed.strip_prefix('<') {
        ("<", r)
    } else if let Some(r) = trimmed.strip_prefix('>') {
        (">", r)
    } else {
        return None;
    };

    let num_str = rest.trim_start();
    let val = parse_plain_number(num_str)?;
    match op {
        "<" => Some(vec![NumericInterval {
            low: f64::NEG_INFINITY,
            low_closed: false,
            high: val,
            high_closed: false,
        }]),
        "<=" => Some(vec![NumericInterval {
            low: f64::NEG_INFINITY,
            low_closed: false,
            high: val,
            high_closed: true,
        }]),
        ">" => Some(vec![NumericInterval {
            low: val,
            low_closed: false,
            high: f64::INFINITY,
            high_closed: false,
        }]),
        ">=" => Some(vec![NumericInterval {
            low: val,
            low_closed: true,
            high: f64::INFINITY,
            high_closed: false,
        }]),
        "!=" => Some(vec![
            NumericInterval {
                low: f64::NEG_INFINITY,
                low_closed: false,
                high: val,
                high_closed: false,
            },
            NumericInterval {
                low: val,
                low_closed: false,
                high: f64::INFINITY,
                high_closed: false,
            },
        ]),
        _ => None,
    }
}

pub(crate) fn parse_numeric_atom_intervals(atom: &str) -> Option<Vec<NumericInterval>> {
    if let Some(pred) = parse_numeric_predicate_intervals(atom) {
        return Some(pred);
    }
    let trimmed = atom.trim();
    if let Some(num) = parse_plain_number(trimmed) {
        return Some(vec![NumericInterval {
            low: num,
            low_closed: true,
            high: num,
            high_closed: true,
        }]);
    }
    None
}

pub(crate) fn parse_string_neq_atom(atom: &str) -> Option<String> {
    let trimmed = atom.trim();
    if let Some(rest) = trimmed.strip_prefix("!=") {
        let rest_trimmed = rest.trim_start();
        if parse_plain_number(rest_trimmed).is_some() {
            return None;
        }
        if rest_trimmed.starts_with('"') && rest_trimmed.ends_with('"') && rest_trimmed.len() >= 2 {
            return serde_json::from_str::<String>(rest_trimmed).ok();
        }
        let mut chars = rest_trimmed.chars();
        let first = chars.next()?;
        if (first.is_ascii_alphabetic() || first == '_')
            && chars.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '.' || c == '-')
        {
            return Some(rest_trimmed.to_owned());
        }
    }
    None
}

fn atom_is_predicate_or_range(atom: &str) -> bool {
    parse_numeric_predicate_intervals(atom).is_some() || parse_string_neq_atom(atom).is_some()
}

fn cell_has_predicate_or_range(atoms: &[String]) -> bool {
    atoms.iter().any(|a| atom_is_predicate_or_range(a))
}

pub fn is_decision_wildcard(cell: &InputConditionCell) -> bool {
    matches!(cell, InputConditionCell::Single(s) if s.trim() == "*")
}

enum NormalizedCell {
    Wildcard,
    Atoms(Vec<String>),
}

fn normalize_decision_cell(cell: Option<&InputConditionCell>) -> NormalizedCell {
    let Some(c) = cell else {
        return NormalizedCell::Atoms(Vec::new());
    };
    match c {
        InputConditionCell::Multi(items) => NormalizedCell::Atoms(
            items
                .iter()
                .map(|v| v.trim().to_owned())
                .filter(|v| !v.is_empty())
                .collect(),
        ),
        InputConditionCell::Single(s) => {
            let trimmed = s.trim();
            if trimmed == "*" {
                NormalizedCell::Wildcard
            } else if trimmed.is_empty() {
                NormalizedCell::Atoms(Vec::new())
            } else {
                NormalizedCell::Atoms(vec![trimmed.to_owned()])
            }
        }
    }
}

pub fn matches_decision_condition_cell(
    cell: Option<&InputConditionCell>,
    selected_value: &str,
) -> bool {
    let selected = selected_value.trim();
    if selected.is_empty() {
        return true;
    }
    let atoms = match normalize_decision_cell(cell) {
        NormalizedCell::Wildcard => return true,
        NormalizedCell::Atoms(a) => a,
    };
    let numeric_input = parse_plain_number(selected);
    for atom in &atoms {
        if atom == "*" {
            return true;
        }
        if let Some(intervals) = parse_numeric_predicate_intervals(atom) {
            if let Some(num) = numeric_input
                && intervals.iter().any(|iv| interval_contains(*iv, num))
            {
                return true;
            }
            if atom == selected {
                return true;
            }
            continue;
        }
        if let Some(neq_target) = parse_string_neq_atom(atom) {
            if selected != neq_target {
                return true;
            }
            continue;
        }
        if atom == selected {
            return true;
        }
        if let (Some(num_in), Some(num_atom)) = (numeric_input, parse_plain_number(atom))
            && num_in == num_atom
        {
            return true;
        }
    }
    false
}

pub(crate) fn collect_column_atoms(
    block: &InputDecisionTableBlock,
    col_idx: usize,
) -> (Vec<String>, Vec<String>) {
    let label = block
        .conditions
        .get(col_idx)
        .map(String::as_str)
        .unwrap_or("");
    let domain_atoms: Vec<String> = block
        .condition_domains
        .as_ref()
        .and_then(|d| d.get(label))
        .map(|vals| vals.iter().map(|v| v.trim().to_owned()).collect())
        .unwrap_or_default();
    let mut atoms = domain_atoms.clone();
    for rule in &block.rules {
        let Some(cell) = rule.values.get(col_idx) else {
            continue;
        };
        match cell {
            InputConditionCell::Multi(items) => {
                for item in items {
                    atoms.push(item.trim().to_owned());
                }
            }
            InputConditionCell::Single(s) => {
                let t = s.trim();
                if t != "*" {
                    atoms.push(t.to_owned());
                }
            }
        }
    }
    (atoms, domain_atoms)
}

pub(crate) fn is_numeric_atoms_set(atoms: &[String]) -> bool {
    let mut has_any = false;
    let mut has_pred_or_range = false;
    for atom in atoms {
        if atom.is_empty() || atom == "*" {
            continue;
        }
        has_any = true;
        if parse_numeric_predicate_intervals(atom).is_some() {
            has_pred_or_range = true;
            continue;
        }
        if !is_plain_number(atom) {
            return false;
        }
    }
    has_any && has_pred_or_range
}

fn build_elementary_numeric_witnesses(atoms: &[String], domain_atoms: &[String]) -> Vec<String> {
    let mut boundaries: Vec<f64> = Vec::new();
    let mut add_bounds = |list: &[String]| {
        for atom in list {
            if let Some(ivs) = parse_numeric_atom_intervals(atom) {
                for iv in ivs {
                    if iv.low.is_finite() {
                        boundaries.push(iv.low);
                    }
                    if iv.high.is_finite() {
                        boundaries.push(iv.high);
                    }
                }
            }
        }
    };
    add_bounds(atoms);
    add_bounds(domain_atoms);

    boundaries.sort_by(|a, b| a.total_cmp(b));
    boundaries.dedup();
    if boundaries.is_empty() {
        return Vec::new();
    }

    let mut domain_intervals = Vec::new();
    for atom in domain_atoms {
        if let Some(ivs) = parse_numeric_atom_intervals(atom) {
            domain_intervals.extend(ivs);
        }
    }
    let has_domain = !domain_intervals.is_empty();
    let in_domain =
        |x: f64| !has_domain || domain_intervals.iter().any(|iv| interval_contains(*iv, x));

    let mut elementary = Vec::new();
    elementary.push(NumericInterval {
        low: f64::NEG_INFINITY,
        low_closed: false,
        high: boundaries[0],
        high_closed: false,
    });
    for i in 0..boundaries.len() {
        let b = boundaries[i];
        elementary.push(NumericInterval {
            low: b,
            low_closed: true,
            high: b,
            high_closed: true,
        });
        if i + 1 < boundaries.len() {
            elementary.push(NumericInterval {
                low: b,
                low_closed: false,
                high: boundaries[i + 1],
                high_closed: false,
            });
        }
    }
    elementary.push(NumericInterval {
        low: *boundaries.last().unwrap(),
        low_closed: false,
        high: f64::INFINITY,
        high_closed: false,
    });

    let mut seen: HashSet<String> = HashSet::new();
    let mut witnesses = Vec::new();
    for iv in elementary {
        let w = pick_interval_witness(iv);
        if !in_domain(w) {
            continue;
        }
        let s = format_js_number(w);
        if seen.insert(s.clone()) {
            witnesses.push(s);
        }
    }
    witnesses
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DecisionConditionChoice {
    pub index: usize,
    pub label: String,
    pub choices: Vec<String>,
}

pub fn collect_condition_choices(block: &InputDecisionTableBlock) -> Vec<DecisionConditionChoice> {
    block
        .conditions
        .iter()
        .enumerate()
        .map(|(index, label)| {
            let (atoms, domain_atoms) = collect_column_atoms(block, index);
            if is_numeric_atoms_set(&atoms) {
                return DecisionConditionChoice {
                    index,
                    label: label.clone(),
                    choices: build_elementary_numeric_witnesses(&atoms, &domain_atoms),
                };
            }
            let mut seen: HashSet<String> = HashSet::new();
            let mut choices: Vec<String> = Vec::new();
            let mut saw_negated = false;
            let mut add = |raw: &str| {
                let trimmed = raw.trim();
                if trimmed.is_empty() || trimmed == "*" {
                    return;
                }
                if let Some(neq_target) = parse_string_neq_atom(trimmed) {
                    saw_negated = true;
                    if seen.insert(neq_target.clone()) {
                        choices.push(neq_target);
                    }
                    return;
                }
                if seen.insert(trimmed.to_owned()) {
                    choices.push(trimmed.to_owned());
                }
            };
            let declared = block.condition_domains.as_ref().and_then(|d| d.get(label));
            if let Some(vals) = declared {
                for v in vals {
                    add(v);
                }
            }
            for rule in &block.rules {
                let Some(cell) = rule.values.get(index) else {
                    continue;
                };
                match cell {
                    InputConditionCell::Multi(items) => {
                        for item in items {
                            add(item);
                        }
                    }
                    InputConditionCell::Single(s) => add(s),
                }
            }
            if saw_negated && declared.is_none() && choices.len() == 1 {
                choices.push("__other__".to_owned());
            }
            DecisionConditionChoice {
                index,
                label: label.clone(),
                choices,
            }
        })
        .collect()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DecisionTableEvaluation {
    #[serde(rename = "matchedIndices")]
    pub matched_indices: Vec<usize>,
    #[serde(rename = "activeIndices")]
    pub active_indices: Vec<usize>,
    pub outcomes: Vec<Vec<String>>,
    pub reasons: Vec<String>,
    pub warnings: Vec<String>,
    pub uncovered: bool,
    #[serde(rename = "hitPolicy")]
    pub hit_policy: String,
}

fn rule_matches_selection(
    rule_values: &[InputConditionCell],
    selected_values: &[Option<String>],
) -> bool {
    for (i, cell) in rule_values.iter().enumerate() {
        let selected = selected_values
            .get(i)
            .and_then(|o| o.as_deref())
            .map(str::trim)
            .unwrap_or("");
        if selected.is_empty() {
            continue;
        }
        let normalized = match normalize_decision_cell(Some(cell)) {
            NormalizedCell::Wildcard => continue,
            NormalizedCell::Atoms(a) => a,
        };
        if cell_has_predicate_or_range(&normalized) {
            if !matches_decision_condition_cell(Some(cell), selected) {
                return false;
            }
            continue;
        }
        if !normalized.iter().any(|v| v == selected) {
            return false;
        }
    }
    true
}

pub fn evaluate_decision_table_full(
    block: &InputDecisionTableBlock,
    selected_values: &[Option<String>],
) -> DecisionTableEvaluation {
    let hit_policy = block.hit_policy.as_deref().unwrap_or("first").to_owned();
    let mut matched_indices = Vec::new();
    for (index, rule) in block.rules.iter().enumerate() {
        if rule_matches_selection(&rule.values, selected_values) {
            matched_indices.push(index);
        }
    }

    if matched_indices.is_empty() {
        return DecisionTableEvaluation {
            matched_indices: Vec::new(),
            active_indices: Vec::new(),
            outcomes: Vec::new(),
            reasons: Vec::new(),
            warnings: vec![
                "一致するルールがありません（条件の網羅漏れ、または想定外の組合せです）。"
                    .to_owned(),
            ],
            uncovered: true,
            hit_policy,
        };
    }

    let mut active_indices = matched_indices.clone();
    let mut warnings = Vec::new();
    let fmt_nums = |indices: &[usize]| -> String {
        indices
            .iter()
            .map(|i| format!("#{}", i + 1))
            .collect::<Vec<_>>()
            .join("・")
    };

    if hit_policy == "first" && matched_indices.len() > 1 {
        active_indices = vec![matched_indices[0]];
        warnings.push(format!(
            "複数ルール（{}）が一致したため、先頭のルール #{} を採用しています。",
            fmt_nums(&matched_indices),
            matched_indices[0] + 1
        ));
    } else if hit_policy == "unique" && matched_indices.len() > 1 {
        warnings.push(format!(
            "重複ルールを検出（unique 違反）: ルール {} が同時に一致しています。",
            fmt_nums(&matched_indices)
        ));
    } else if hit_policy == "any" && matched_indices.len() > 1 {
        let mut distinct: HashSet<String> = HashSet::new();
        for &idx in &matched_indices {
            distinct.insert(serde_json::to_string(&block.rules[idx].outcomes).unwrap_or_default());
        }
        if distinct.len() > 1 {
            warnings.push(format!(
                "競合ルールを検出（any 違反）: 一致したルール {} の結果が一致しません。",
                fmt_nums(&matched_indices)
            ));
        }
    }

    let outcomes = active_indices
        .iter()
        .map(|&idx| block.rules[idx].outcomes.clone())
        .collect();
    let reasons = active_indices
        .iter()
        .filter_map(|&idx| block.rules[idx].reason.as_ref().filter(|r| !r.is_empty()).cloned())
        .collect();

    DecisionTableEvaluation {
        matched_indices,
        active_indices,
        outcomes,
        reasons,
        warnings,
        uncovered: false,
        hit_policy,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DecisionTableGapSummary {
    pub checked: bool,
    #[serde(rename = "totalCombinations")]
    pub total_combinations: u64,
    #[serde(rename = "uncoveredCount")]
    pub uncovered_count: u64,
    #[serde(rename = "sampleUncovered")]
    pub sample_uncovered: Vec<Vec<String>>,
    #[serde(rename = "uncoveredRegions", skip_serializing_if = "Option::is_none")]
    pub uncovered_regions: Option<Vec<SymbolicRegion>>,
}

pub fn detect_decision_table_gaps_full(block: &InputDecisionTableBlock) -> DecisionTableGapSummary {
    let sym = check_gaps_symbolic(block, DEFAULT_MAX_SYMBOLIC_NODES);
    let sample_uncovered: Vec<Vec<String>> = sym
        .uncovered_regions
        .iter()
        .take(3)
        .map(|r| r.witness.clone())
        .collect();
    let uncovered_regions = if sym.uncovered_regions.is_empty() {
        None
    } else {
        Some(sym.uncovered_regions)
    };
    DecisionTableGapSummary {
        checked: sym.checked,
        total_combinations: sym.total_combinations,
        uncovered_count: sym.uncovered_count,
        sample_uncovered,
        uncovered_regions,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DecisionTableConflict {
    #[serde(rename = "rowA")]
    pub row_a: usize,
    #[serde(rename = "rowB")]
    pub row_b: usize,
    #[serde(rename = "targetId")]
    pub target_id: String,
    pub policy: String,
    pub witness: Vec<String>,
    #[serde(rename = "outcomesA")]
    pub outcomes_a: Vec<String>,
    #[serde(rename = "outcomesB")]
    pub outcomes_b: Vec<String>,
}

fn intersect_predicate_cells(
    a: &[String],
    b: &[String],
    column_choices: Option<&[String]>,
) -> Option<String> {
    let mut a_intervals = Vec::new();
    let mut b_intervals = Vec::new();
    let mut a_all_num = true;
    let mut b_all_num = true;
    for atom in a {
        match parse_numeric_atom_intervals(atom) {
            Some(ivs) => a_intervals.extend(ivs),
            None => {
                a_all_num = false;
                break;
            }
        }
    }
    for atom in b {
        match parse_numeric_atom_intervals(atom) {
            Some(ivs) => b_intervals.extend(ivs),
            None => {
                b_all_num = false;
                break;
            }
        }
    }
    if a_all_num && b_all_num && !a_intervals.is_empty() && !b_intervals.is_empty() {
        for iv_a in &a_intervals {
            for iv_b in &b_intervals {
                if let Some(overlap) = intersect_two_intervals(*iv_a, *iv_b) {
                    return Some(format_js_number(pick_interval_witness(overlap)));
                }
            }
        }
        return None;
    }

    let mut seen: HashSet<String> = HashSet::new();
    let mut candidates: Vec<String> = Vec::new();
    if let Some(choices) = column_choices {
        for c in choices {
            if seen.insert(c.clone()) {
                candidates.push(c.clone());
            }
        }
    }
    for atom in a.iter().chain(b.iter()) {
        if parse_string_neq_atom(atom).is_none() && atom != "*" && seen.insert(atom.clone()) {
            candidates.push(atom.clone());
        }
    }
    let a_cell = InputConditionCell::Multi(a.to_vec());
    let b_cell = InputConditionCell::Multi(b.to_vec());
    for cand in &candidates {
        if matches_decision_condition_cell(Some(&a_cell), cand)
            && matches_decision_condition_cell(Some(&b_cell), cand)
        {
            return Some(cand.clone());
        }
    }
    if a.iter().any(|atom| parse_string_neq_atom(atom).is_some())
        && b.iter().any(|atom| parse_string_neq_atom(atom).is_some())
        && column_choices.is_none_or(|c| c.is_empty())
    {
        return Some("__other__".to_owned());
    }
    None
}

fn intersect_rule_rows(
    values_a: &[InputConditionCell],
    values_b: &[InputConditionCell],
    column_choices: &[Vec<String>],
) -> Option<Vec<String>> {
    if values_a.len() != values_b.len() {
        return None;
    }
    let mut witness = Vec::with_capacity(values_a.len());
    for i in 0..values_a.len() {
        let a = normalize_decision_cell(Some(&values_a[i]));
        let b = normalize_decision_cell(Some(&values_b[i]));
        match (a, b) {
            (NormalizedCell::Wildcard, NormalizedCell::Wildcard) => witness.push("*".to_owned()),
            (NormalizedCell::Wildcard, NormalizedCell::Atoms(bv)) => {
                witness.push(bv.first().cloned().unwrap_or_default());
            }
            (NormalizedCell::Atoms(av), NormalizedCell::Wildcard) => {
                witness.push(av.first().cloned().unwrap_or_default());
            }
            (NormalizedCell::Atoms(av), NormalizedCell::Atoms(bv)) => {
                if cell_has_predicate_or_range(&av) || cell_has_predicate_or_range(&bv) {
                    let common =
                        intersect_predicate_cells(&av, &bv, column_choices.get(i).map(Vec::as_slice))?;
                    witness.push(common);
                } else {
                    let common = av.iter().find(|val| bv.iter().any(|x| x == *val))?;
                    witness.push(common.clone());
                }
            }
        }
    }
    Some(witness)
}

pub fn detect_decision_table_conflicts_full(
    block: &InputDecisionTableBlock,
) -> Vec<DecisionTableConflict> {
    let policy = block.hit_policy.as_deref().unwrap_or("first");
    if policy != "unique" && policy != "any" {
        return Vec::new();
    }
    let choices_by_col: Vec<Vec<String>> = collect_condition_choices(block)
        .into_iter()
        .map(|c| c.choices)
        .collect();
    let mut conflicts = Vec::new();
    for i in 0..block.rules.len() {
        let rule_a = &block.rules[i];
        for j in (i + 1)..block.rules.len() {
            let rule_b = &block.rules[j];
            let Some(witness) =
                intersect_rule_rows(&rule_a.values, &rule_b.values, &choices_by_col)
            else {
                continue;
            };
            if policy == "any" && rule_a.outcomes == rule_b.outcomes {
                continue;
            }
            conflicts.push(DecisionTableConflict {
                row_a: i,
                row_b: j,
                target_id: format!("{}-{}", i + 1, j + 1),
                policy: policy.to_owned(),
                witness,
                outcomes_a: rule_a.outcomes.clone(),
                outcomes_b: rule_b.outcomes.clone(),
            });
        }
    }
    conflicts
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct DecisionTableBehaviorDiffOptions {
    #[serde(rename = "maxCombinations", default)]
    pub max_combinations: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChangedOutcomeEntry {
    pub inputs: Vec<String>,
    #[serde(rename = "beforeOutcomes")]
    pub before_outcomes: Vec<Vec<String>>,
    #[serde(rename = "afterOutcomes")]
    pub after_outcomes: Vec<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NewlyCoveredEntry {
    pub inputs: Vec<String>,
    #[serde(rename = "afterOutcomes")]
    pub after_outcomes: Vec<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NewlyUncoveredEntry {
    pub inputs: Vec<String>,
    #[serde(rename = "beforeOutcomes")]
    pub before_outcomes: Vec<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DecisionTableBehaviorDiff {
    #[serde(rename = "blockId")]
    pub block_id: String,
    #[serde(rename = "blockTitle")]
    pub block_title: String,
    #[serde(rename = "conditionLabels")]
    pub condition_labels: Vec<String>,
    #[serde(rename = "outcomeLabels")]
    pub outcome_labels: Vec<String>,
    pub comparable: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub equivalent: Option<bool>,
    #[serde(rename = "totalCombinations")]
    pub total_combinations: u64,
    #[serde(rename = "changedOutcomes")]
    pub changed_outcomes: Vec<ChangedOutcomeEntry>,
    #[serde(rename = "newlyCovered")]
    pub newly_covered: Vec<NewlyCoveredEntry>,
    #[serde(rename = "newlyUncovered")]
    pub newly_uncovered: Vec<NewlyUncoveredEntry>,
    #[serde(rename = "changedRegions", skip_serializing_if = "Option::is_none")]
    pub changed_regions: Option<Vec<SymbolicDecisionDiffRegion>>,
    #[serde(rename = "addedConflicts")]
    pub added_conflicts: Vec<DecisionTableConflict>,
    #[serde(rename = "removedConflicts")]
    pub removed_conflicts: Vec<DecisionTableConflict>,
}

fn conflict_sig(c: &DecisionTableConflict) -> String {
    format!(
        "{}:{}:{}:{}",
        c.policy,
        serde_json::to_string(&c.witness).unwrap_or_default(),
        serde_json::to_string(&c.outcomes_a).unwrap_or_default(),
        serde_json::to_string(&c.outcomes_b).unwrap_or_default(),
    )
}

pub fn diff_decision_table_behavior(
    before: &InputDecisionTableBlock,
    after: &InputDecisionTableBlock,
    options: &DecisionTableBehaviorDiffOptions,
) -> DecisionTableBehaviorDiff {
    let condition_labels = after.conditions.clone();
    let outcome_labels = after
        .outcome_columns
        .clone()
        .unwrap_or_else(|| vec!["結果".to_owned()]);
    let before_conflicts = detect_decision_table_conflicts_full(before);
    let after_conflicts = detect_decision_table_conflicts_full(after);
    let before_sigs: HashSet<String> = before_conflicts.iter().map(conflict_sig).collect();
    let after_sigs: HashSet<String> = after_conflicts.iter().map(conflict_sig).collect();
    let added_conflicts: Vec<DecisionTableConflict> = after_conflicts
        .iter()
        .filter(|c| !before_sigs.contains(&conflict_sig(c)))
        .cloned()
        .collect();
    let removed_conflicts: Vec<DecisionTableConflict> = before_conflicts
        .iter()
        .filter(|c| !after_sigs.contains(&conflict_sig(c)))
        .cloned()
        .collect();

    if before.conditions != after.conditions {
        let reason = if before.conditions.len() != after.conditions.len() {
            "condition_count_changed"
        } else {
            "condition_columns_changed"
        };
        return DecisionTableBehaviorDiff {
            block_id: after.id.clone(),
            block_title: after.title.clone(),
            condition_labels,
            outcome_labels,
            comparable: false,
            reason: Some(reason.to_owned()),
            equivalent: None,
            total_combinations: 0,
            changed_outcomes: Vec::new(),
            newly_covered: Vec::new(),
            newly_uncovered: Vec::new(),
            changed_regions: None,
            added_conflicts,
            removed_conflicts,
        };
    }

    let before_choices = collect_condition_choices(before);
    let after_choices = collect_condition_choices(after);
    let union_choices: Vec<Vec<String>> = before_choices
        .iter()
        .enumerate()
        .map(|(idx, col)| {
            let (b_atoms, b_domains) = collect_column_atoms(before, idx);
            let (a_atoms, a_domains) = collect_column_atoms(after, idx);
            let mut combined = b_atoms;
            combined.extend(a_atoms);
            if is_numeric_atoms_set(&combined) {
                let combined_domains = if !b_domains.is_empty() && !a_domains.is_empty() {
                    let mut d = b_domains;
                    d.extend(a_domains);
                    d
                } else {
                    Vec::new()
                };
                return build_elementary_numeric_witnesses(&combined, &combined_domains);
            }
            let mut seen: HashSet<String> = HashSet::new();
            let mut merged = Vec::new();
            let after_col = after_choices
                .get(idx)
                .map(|c| c.choices.as_slice())
                .unwrap_or(&[]);
            for val in col.choices.iter().chain(after_col.iter()) {
                if seen.insert(val.clone()) {
                    merged.push(val.clone());
                }
            }
            merged
        })
        .collect();

    if union_choices.iter().any(|c| c.is_empty()) {
        return DecisionTableBehaviorDiff {
            block_id: after.id.clone(),
            block_title: after.title.clone(),
            condition_labels,
            outcome_labels,
            comparable: false,
            reason: Some("no_concrete_choices".to_owned()),
            equivalent: None,
            total_combinations: 0,
            changed_outcomes: Vec::new(),
            newly_covered: Vec::new(),
            newly_uncovered: Vec::new(),
            changed_regions: None,
            added_conflicts,
            removed_conflicts,
        };
    }

    let explicit_limit = options
        .max_combinations
        .map(|n| (n.floor() as isize).max(1) as u64);
    let limit = explicit_limit.unwrap_or(DEFAULT_MAX_BEHAVIOR_DIFF_COMBINATIONS as u64);
    let mut total = 1u64;
    for choices in &union_choices {
        total = total.saturating_mul(choices.len() as u64);
    }

    if total > limit {
        // Explicit caller cap is always honored strictly for backward compatibility.
        if explicit_limit.is_some() {
            return DecisionTableBehaviorDiff {
                block_id: after.id.clone(),
                block_title: after.title.clone(),
                condition_labels,
                outcome_labels,
                comparable: false,
                reason: Some("combination_limit_exceeded".to_owned()),
                equivalent: None,
                total_combinations: total,
                changed_outcomes: Vec::new(),
                newly_covered: Vec::new(),
                newly_uncovered: Vec::new(),
                changed_regions: None,
                added_conflicts,
                removed_conflicts,
            };
        }
        // Without an explicit cap, fall back to exact symbolic region partitioning.
        let sym = check_decision_table_equivalence(before, after, &Default::default());
        if !sym.comparable {
            return DecisionTableBehaviorDiff {
                block_id: after.id.clone(),
                block_title: after.title.clone(),
                condition_labels,
                outcome_labels,
                comparable: false,
                reason: Some("combination_limit_exceeded".to_owned()),
                equivalent: None,
                total_combinations: total,
                changed_outcomes: Vec::new(),
                newly_covered: Vec::new(),
                newly_uncovered: Vec::new(),
                changed_regions: None,
                added_conflicts,
                removed_conflicts,
            };
        }
        let mut changed_outcomes = Vec::new();
        let mut newly_covered = Vec::new();
        let mut newly_uncovered = Vec::new();
        for reg in &sym.changed_regions {
            match reg.kind.as_str() {
                "newly_covered" => newly_covered.push(NewlyCoveredEntry {
                    inputs: reg.witness.clone(),
                    after_outcomes: reg.after_outcomes.clone(),
                }),
                "newly_uncovered" => newly_uncovered.push(NewlyUncoveredEntry {
                    inputs: reg.witness.clone(),
                    before_outcomes: reg.before_outcomes.clone(),
                }),
                _ => changed_outcomes.push(ChangedOutcomeEntry {
                    inputs: reg.witness.clone(),
                    before_outcomes: reg.before_outcomes.clone(),
                    after_outcomes: reg.after_outcomes.clone(),
                }),
            }
        }
        let regions_opt = if sym.changed_regions.is_empty() {
            None
        } else {
            Some(sym.changed_regions)
        };
        return DecisionTableBehaviorDiff {
            block_id: after.id.clone(),
            block_title: after.title.clone(),
            condition_labels,
            outcome_labels,
            comparable: true,
            reason: None,
            equivalent: Some(sym.equivalent),
            total_combinations: total,
            changed_outcomes,
            newly_covered,
            newly_uncovered,
            changed_regions: regions_opt,
            added_conflicts,
            removed_conflicts,
        };
    }

    let mut changed_outcomes = Vec::new();
    let mut newly_covered = Vec::new();
    let mut newly_uncovered = Vec::new();
    let mut current: Vec<Option<String>> = vec![None; union_choices.len()];

    fn walk(
        depth: usize,
        union_choices: &[Vec<String>],
        before: &InputDecisionTableBlock,
        after: &InputDecisionTableBlock,
        current: &mut [Option<String>],
        changed_outcomes: &mut Vec<ChangedOutcomeEntry>,
        newly_covered: &mut Vec<NewlyCoveredEntry>,
        newly_uncovered: &mut Vec<NewlyUncoveredEntry>,
    ) {
        if depth == union_choices.len() {
            let prev = evaluate_decision_table_full(before, current);
            let next = evaluate_decision_table_full(after, current);
            let inputs: Vec<String> = current
                .iter()
                .map(|c| c.clone().unwrap_or_default())
                .collect();
            if prev.uncovered && !next.uncovered {
                newly_covered.push(NewlyCoveredEntry {
                    inputs,
                    after_outcomes: next.outcomes,
                });
            } else if !prev.uncovered && next.uncovered {
                newly_uncovered.push(NewlyUncoveredEntry {
                    inputs,
                    before_outcomes: prev.outcomes,
                });
            } else if !prev.uncovered && !next.uncovered && prev.outcomes != next.outcomes {
                changed_outcomes.push(ChangedOutcomeEntry {
                    inputs,
                    before_outcomes: prev.outcomes,
                    after_outcomes: next.outcomes,
                });
            }
            return;
        }
        for choice in &union_choices[depth] {
            current[depth] = Some(choice.clone());
            walk(
                depth + 1,
                union_choices,
                before,
                after,
                current,
                changed_outcomes,
                newly_covered,
                newly_uncovered,
            );
        }
    }

    walk(
        0,
        &union_choices,
        before,
        after,
        &mut current,
        &mut changed_outcomes,
        &mut newly_covered,
        &mut newly_uncovered,
    );

    let sym = check_decision_table_equivalence(before, after, &Default::default());
    let equivalent = Some(
        changed_outcomes.is_empty() && newly_covered.is_empty() && newly_uncovered.is_empty(),
    );
    let changed_regions = if sym.comparable && !sym.changed_regions.is_empty() {
        Some(sym.changed_regions)
    } else {
        None
    };

    DecisionTableBehaviorDiff {
        block_id: after.id.clone(),
        block_title: after.title.clone(),
        condition_labels,
        outcome_labels,
        comparable: true,
        reason: None,
        equivalent,
        total_combinations: total,
        changed_outcomes,
        newly_covered,
        newly_uncovered,
        changed_regions,
        added_conflicts,
        removed_conflicts,
    }
}

#[cfg(test)]
mod interval_tests {
    use super::*;

    #[test]
    fn touching_bounds_intersect_only_when_both_include_the_endpoint() {
        for low_closed in [true, false] {
            for high_closed in [true, false] {
                let left = NumericInterval {
                    low: -1.0,
                    high: 0.0,
                    low_closed: true,
                    high_closed,
                };
                let right = NumericInterval {
                    low: 0.0,
                    high: 1.0,
                    low_closed,
                    high_closed: true,
                };
                assert_eq!(interval_contains(left, 0.0), high_closed);
                assert_eq!(interval_contains(right, 0.0), low_closed);
                assert_eq!(
                    intersect_two_intervals(left, right).is_some(),
                    low_closed && high_closed
                );
            }
        }
    }
}
