//! Symbolic decision-table verification engine (Pure Rust, zero external crates).
//!
//! Uses exact elementary domain partitioning (disjoint intervals for numeric
//! columns, finite atoms for discrete columns) combined with clause-guided
//! disjoint sharp-product space partitioning (`region \ cube`) to verify:
//!
//! - Complete gap analysis without brute-force Cartesian explosion
//! - Dead / subsumed rule detection and semantic redundancy analysis
//! - Semantic equivalence proofs and symbolic diff regions across two revisions

use crate::logic::decision::{
    NumericInterval, collect_column_atoms, format_js_number, interval_contains,
    is_numeric_atoms_set, matches_decision_condition_cell, parse_numeric_atom_intervals,
    parse_string_neq_atom, pick_interval_witness,
};
use crate::logic::{InputConditionCell, InputDecisionTableBlock, OrderedMap};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashSet};

pub const DEFAULT_MAX_SYMBOLIC_NODES: usize = 16_384;
const MAX_SAMPLE_REGIONS: usize = 32;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SymbolicDecisionOptions {
    #[serde(rename = "maxNodes", default)]
    pub max_nodes: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SymbolicRegion {
    pub constraints: OrderedMap<String>,
    pub witness: Vec<String>,
    pub cardinality: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SubsumedRuleFinding {
    #[serde(rename = "ruleIndex")]
    pub rule_index: usize,
    #[serde(rename = "subsumedBy")]
    pub subsumed_by: Vec<usize>,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RedundantRuleFinding {
    #[serde(rename = "ruleIndex")]
    pub rule_index: usize,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DecisionTableSymbolicAnalysis {
    #[serde(rename = "blockId")]
    pub block_id: String,
    #[serde(rename = "hitPolicy")]
    pub hit_policy: String,
    pub method: String,
    pub checked: bool,
    pub complete: bool,
    pub truncated: bool,
    #[serde(rename = "domainSize")]
    pub domain_size: u64,
    #[serde(rename = "regionsExplored")]
    pub regions_explored: usize,
    #[serde(rename = "uncoveredCount")]
    pub uncovered_count: u64,
    #[serde(rename = "uncoveredRegions")]
    pub uncovered_regions: Vec<SymbolicRegion>,
    #[serde(rename = "subsumedRules")]
    pub subsumed_rules: Vec<SubsumedRuleFinding>,
    #[serde(rename = "redundantRules")]
    pub redundant_rules: Vec<RedundantRuleFinding>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SymbolicDecisionDiffRegion {
    pub kind: String, // "changed" | "newly_covered" | "newly_uncovered"
    pub region: OrderedMap<String>,
    pub witness: Vec<String>,
    pub cardinality: u64,
    #[serde(rename = "beforeOutcomes")]
    pub before_outcomes: Vec<Vec<String>>,
    #[serde(rename = "afterOutcomes")]
    pub after_outcomes: Vec<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DecisionTableEquivalenceResult {
    #[serde(rename = "blockId")]
    pub block_id: String,
    pub comparable: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    pub equivalent: bool,
    pub complete: bool,
    pub truncated: bool,
    #[serde(rename = "domainSize")]
    pub domain_size: u64,
    #[serde(rename = "regionsExplored")]
    pub regions_explored: usize,
    #[serde(rename = "changedRegions")]
    pub changed_regions: Vec<SymbolicDecisionDiffRegion>,
}

// ============================================================================
// Column Domain Compilation (Exact Elementary Partition)
// ============================================================================

#[derive(Debug, Clone)]
enum ColumnKind {
    Numeric(Vec<NumericInterval>),
    Discrete(Vec<String>),
}

#[derive(Debug, Clone)]
pub(crate) struct ColumnDomain {
    pub(crate) label: String,
    kind: ColumnKind,
    witnesses: Vec<String>,
}

impl ColumnDomain {
    fn len(&self) -> usize {
        self.witnesses.len()
    }

    fn is_empty(&self) -> bool {
        self.witnesses.is_empty()
    }

    fn format_subset(&self, indices: &[usize]) -> String {
        if indices.len() == self.len() && !indices.is_empty() {
            return "*".to_owned();
        }
        match &self.kind {
            ColumnKind::Numeric(intervals) => format_numeric_subset(intervals, indices),
            ColumnKind::Discrete(values) => {
                if indices.len() == 1 {
                    values[indices[0]].clone()
                } else {
                    indices
                        .iter()
                        .map(|&i| values[i].as_str())
                        .collect::<Vec<_>>()
                        .join(" | ")
                }
            }
        }
    }

    fn pick_witness(&self, indices: &[usize]) -> String {
        if indices.is_empty() {
            return String::new();
        }
        // Prefer a finite interior witness (e.g. 55 for 50..<60) when available,
        // falling back to a closed finite point or the first elementary atom.
        if let ColumnKind::Numeric(intervals) = &self.kind {
            if let Some(&idx) = indices.iter().find(|&&i| {
                let iv = intervals[i];
                iv.low.is_finite() && iv.high.is_finite() && iv.low < iv.high
            }) {
                return self.witnesses[idx].clone();
            }
            if let Some(&idx) = indices.iter().find(|&&i| {
                let iv = intervals[i];
                iv.low.is_finite() && iv.high.is_finite()
            }) {
                return self.witnesses[idx].clone();
            }
        }
        self.witnesses[indices[0]].clone()
    }

    fn matching_atoms(&self, cell: Option<&InputConditionCell>) -> Vec<usize> {
        let mut matched = Vec::new();
        for (i, w) in self.witnesses.iter().enumerate() {
            if matches_decision_condition_cell(cell, w) {
                matched.push(i);
            }
        }
        matched
    }
}

fn build_elementary_numeric_intervals(
    atoms: &[String],
    domain_atoms: &[String],
) -> Vec<(NumericInterval, String)> {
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

    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for iv in elementary {
        let w = pick_interval_witness(iv);
        if !in_domain(w) {
            continue;
        }
        let s = format_js_number(w);
        if seen.insert(s.clone()) {
            out.push((iv, s));
        }
    }
    out
}

fn format_single_interval(iv: NumericInterval) -> String {
    match (iv.low.is_finite(), iv.high.is_finite()) {
        (false, false) => "*".to_owned(),
        (false, true) => {
            let op = if iv.high_closed { "<=" } else { "<" };
            format!("{op} {}", format_js_number(iv.high))
        }
        (true, false) => {
            let op = if iv.low_closed { ">=" } else { ">" };
            format!("{op} {}", format_js_number(iv.low))
        }
        (true, true) => {
            if iv.low == iv.high {
                format_js_number(iv.low)
            } else if iv.low_closed && iv.high_closed {
                format!("{}..{}", format_js_number(iv.low), format_js_number(iv.high))
            } else if iv.low_closed && !iv.high_closed {
                format!(
                    "{}..<{}",
                    format_js_number(iv.low),
                    format_js_number(iv.high)
                )
            } else {
                let left = if iv.low_closed { ">=" } else { ">" };
                let right = if iv.high_closed { "<=" } else { "<" };
                format!(
                    "{left} {} && {right} {}",
                    format_js_number(iv.low),
                    format_js_number(iv.high)
                )
            }
        }
    }
}

fn format_numeric_subset(intervals: &[NumericInterval], indices: &[usize]) -> String {
    if indices.is_empty() {
        return "∅".to_owned();
    }
    let mut merged: Vec<NumericInterval> = Vec::new();
    for &idx in indices {
        let iv = intervals[idx];
        if let Some(last) = merged.last_mut() {
            let touches =
                last.high.is_finite() && iv.low.is_finite() && last.high == iv.low && (last.high_closed || iv.low_closed);
            if touches {
                last.high = iv.high;
                last.high_closed = iv.high_closed;
                continue;
            }
        }
        merged.push(iv);
    }

    // Recognize single-point exclusion (-inf, x) U (x, +inf) as "!= x".
    if merged.len() == 2
        && !merged[0].low.is_finite()
        && merged[0].high.is_finite()
        && !merged[0].high_closed
        && merged[1].low.is_finite()
        && !merged[1].low_closed
        && !merged[1].high.is_finite()
        && merged[0].high == merged[1].low
    {
        return format!("!= {}", format_js_number(merged[0].high));
    }

    merged
        .into_iter()
        .map(format_single_interval)
        .collect::<Vec<_>>()
        .join(" | ")
}

fn build_column_domains(
    blocks: &[&InputDecisionTableBlock],
    allow_wildcard_placeholder: bool,
) -> Vec<ColumnDomain> {
    let Some(first) = blocks.first() else {
        return Vec::new();
    };
    first
        .conditions
        .iter()
        .enumerate()
        .map(|(col_idx, label)| {
            let mut combined_atoms = Vec::new();
            let mut combined_domains = Vec::new();
            let mut all_have_domains = true;
            for blk in blocks {
                let (atoms, doms) = collect_column_atoms(blk, col_idx);
                combined_atoms.extend(atoms);
                if doms.is_empty() {
                    all_have_domains = false;
                } else {
                    combined_domains.extend(doms);
                }
            }
            let effective_domains = if all_have_domains {
                combined_domains
            } else {
                Vec::new()
            };

            if is_numeric_atoms_set(&combined_atoms) {
                let pairs = build_elementary_numeric_intervals(&combined_atoms, &effective_domains);
                let intervals: Vec<NumericInterval> = pairs.iter().map(|(iv, _)| *iv).collect();
                let witnesses: Vec<String> = pairs.into_iter().map(|(_, w)| w).collect();
                return ColumnDomain {
                    label: label.clone(),
                    kind: ColumnKind::Numeric(intervals),
                    witnesses,
                };
            }

            let mut seen = HashSet::new();
            let mut values = Vec::new();
            let mut saw_negated = false;
            let mut add = |raw: &str| {
                let trimmed = raw.trim();
                if trimmed.is_empty() || trimmed == "*" {
                    return;
                }
                if let Some(neq_target) = parse_string_neq_atom(trimmed) {
                    saw_negated = true;
                    if seen.insert(neq_target.clone()) {
                        values.push(neq_target);
                    }
                    return;
                }
                if seen.insert(trimmed.to_owned()) {
                    values.push(trimmed.to_owned());
                }
            };
            for blk in blocks {
                if let Some(vals) = blk.condition_domains.as_ref().and_then(|d| d.get(label)) {
                    for v in vals {
                        add(v);
                    }
                }
                for rule in &blk.rules {
                    let Some(cell) = rule.values.get(col_idx) else {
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
            }
            if saw_negated && !all_have_domains && values.len() == 1 {
                values.push("__other__".to_owned());
            }
            if values.is_empty() && allow_wildcard_placeholder {
                values.push("*".to_owned());
            }
            ColumnDomain {
                label: label.clone(),
                kind: ColumnKind::Discrete(values.clone()),
                witnesses: values,
            }
        })
        .collect()
}

// ============================================================================
// Sorted Index Set Primitives & Disjoint Sharp-Product Partitioning
// ============================================================================

#[derive(Debug, Clone)]
struct RuleCube {
    cols: Vec<Vec<usize>>,
    is_empty: bool,
}

fn compile_rule_cubes(block: &InputDecisionTableBlock, domains: &[ColumnDomain]) -> Vec<RuleCube> {
    block
        .rules
        .iter()
        .map(|rule| {
            let mut cols = Vec::with_capacity(domains.len());
            let mut is_empty = rule.values.len() != domains.len();
            for (c, dom) in domains.iter().enumerate() {
                let m = dom.matching_atoms(rule.values.get(c));
                if m.is_empty() {
                    is_empty = true;
                }
                cols.push(m);
            }
            RuleCube { cols, is_empty }
        })
        .collect()
}

fn sorted_intersect(a: &[usize], b: &[usize]) -> Vec<usize> {
    let mut out = Vec::new();
    let (mut i, mut j) = (0usize, 0usize);
    while i < a.len() && j < b.len() {
        match a[i].cmp(&b[j]) {
            std::cmp::Ordering::Less => i += 1,
            std::cmp::Ordering::Greater => j += 1,
            std::cmp::Ordering::Equal => {
                out.push(a[i]);
                i += 1;
                j += 1;
            }
        }
    }
    out
}

fn sorted_has_intersection(a: &[usize], b: &[usize]) -> bool {
    let (mut i, mut j) = (0usize, 0usize);
    while i < a.len() && j < b.len() {
        match a[i].cmp(&b[j]) {
            std::cmp::Ordering::Less => i += 1,
            std::cmp::Ordering::Greater => j += 1,
            std::cmp::Ordering::Equal => return true,
        }
    }
    false
}

fn sorted_is_subset(sub: &[usize], sup: &[usize]) -> bool {
    if sub.len() > sup.len() {
        return false;
    }
    let (mut i, mut j) = (0usize, 0usize);
    while i < sub.len() && j < sup.len() {
        match sub[i].cmp(&sup[j]) {
            std::cmp::Ordering::Less => return false,
            std::cmp::Ordering::Greater => j += 1,
            std::cmp::Ordering::Equal => {
                i += 1;
                j += 1;
            }
        }
    }
    i == sub.len()
}

fn sorted_diff(a: &[usize], b: &[usize]) -> Vec<usize> {
    let mut out = Vec::new();
    let (mut i, mut j) = (0usize, 0usize);
    while i < a.len() && j < b.len() {
        match a[i].cmp(&b[j]) {
            std::cmp::Ordering::Less => {
                out.push(a[i]);
                i += 1;
            }
            std::cmp::Ordering::Greater => j += 1,
            std::cmp::Ordering::Equal => {
                i += 1;
                j += 1;
            }
        }
    }
    while i < a.len() {
        out.push(a[i]);
        i += 1;
    }
    out
}

type Region = Vec<Vec<usize>>;

fn full_region(domains: &[ColumnDomain]) -> Region {
    domains.iter().map(|d| (0..d.len()).collect()).collect()
}

fn region_cardinality(region: &[Vec<usize>]) -> u64 {
    let mut prod = 1u64;
    for col in region {
        prod = prod.saturating_mul(col.len() as u64);
    }
    prod
}

fn cube_overlaps_region(cube: &RuleCube, region: &[Vec<usize>]) -> bool {
    if cube.is_empty {
        return false;
    }
    cube.cols
        .iter()
        .zip(region.iter())
        .all(|(c, r)| sorted_has_intersection(c, r))
}

fn cube_covers_region(cube: &RuleCube, region: &[Vec<usize>]) -> bool {
    if cube.is_empty {
        return false;
    }
    cube.cols
        .iter()
        .zip(region.iter())
        .all(|(c, r)| sorted_is_subset(r, c))
}

fn intersect_region_cube(region: &[Vec<usize>], cube: &RuleCube) -> Region {
    region
        .iter()
        .zip(cube.cols.iter())
        .map(|(r, c)| sorted_intersect(r, c))
        .collect()
}

/// Exact disjoint sharp-product decomposition of `region \ cube`.
///
/// Precondition: `cube_overlaps_region(cube, region)` is true.
/// Postcondition: returned regions are pairwise disjoint, none intersects `cube`,
/// and their union equals `region \ cube`.
fn subtract_cube_from_region(region: &[Vec<usize>], cube: &RuleCube) -> Vec<Region> {
    let mut pieces = Vec::new();
    let mut prefix: Region = region.to_vec();
    for c in 0..region.len() {
        let outside = sorted_diff(&prefix[c], &cube.cols[c]);
        if outside.is_empty() {
            continue;
        }
        let mut piece = prefix.clone();
        piece[c] = outside;
        pieces.push(piece);
        // Remaining pieces must lie INSIDE `cube.cols[c]` so all pieces stay disjoint.
        prefix[c] = sorted_intersect(&prefix[c], &cube.cols[c]);
        if prefix[c].is_empty() {
            break;
        }
    }
    pieces
}

fn region_to_symbolic(region: &[Vec<usize>], domains: &[ColumnDomain]) -> SymbolicRegion {
    let mut constraints = OrderedMap::new();
    let mut witness = Vec::with_capacity(domains.len());
    for (c, dom) in domains.iter().enumerate() {
        constraints.insert(dom.label.clone(), dom.format_subset(&region[c]));
        witness.push(dom.pick_witness(&region[c]));
    }
    SymbolicRegion {
        constraints,
        witness,
        cardinality: region_cardinality(region),
    }
}

/// Choose the overlapping rule with fewest non-covering columns (minimizing split fan-out).
fn pick_best_split_rule(cubes: &[RuleCube], cands: &[usize], region: &[Vec<usize>]) -> usize {
    let mut best_idx = cands[0];
    let mut best_key = (usize::MAX, 0usize);
    for &idx in cands {
        let cube = &cubes[idx];
        let mut split_cols = 0usize;
        let mut covered_atoms = 0usize;
        for c in 0..region.len() {
            let inter_len = sorted_intersect(&region[c], &cube.cols[c]).len();
            covered_atoms += inter_len;
            if inter_len < region[c].len() {
                split_cols += 1;
            }
        }
        // Minimize split_cols, break ties by maximizing covered atoms.
        let key = (split_cols, usize::MAX - covered_atoms);
        if key < best_key {
            best_key = key;
            best_idx = idx;
        }
    }
    best_idx
}

// ============================================================================
// 1. Symbolic Completeness / Gap Proof & Coverage Collector
// ============================================================================

struct GapSolverState {
    nodes_explored: usize,
    max_nodes: usize,
    truncated: bool,
    uncovered_count: u64,
    uncovered_regions: Vec<SymbolicRegion>,
    uncovered_raw: Vec<Region>,
    collect_raw: bool,
    covering_rules: BTreeSet<usize>,
}

fn solve_uncovered_recursive(
    region: Region,
    cubes: &[RuleCube],
    cands: &[usize],
    domains: &[ColumnDomain],
    state: &mut GapSolverState,
) {
    if state.truncated {
        return;
    }
    state.nodes_explored += 1;
    if state.nodes_explored > state.max_nodes {
        state.truncated = true;
        return;
    }

    let mut overlapping = Vec::new();
    for &r in cands {
        if !cube_overlaps_region(&cubes[r], &region) {
            continue;
        }
        if cube_covers_region(&cubes[r], &region) {
            state.covering_rules.insert(r);
            return;
        }
        overlapping.push(r);
    }

    if overlapping.is_empty() {
        state.uncovered_count = state
            .uncovered_count
            .saturating_add(region_cardinality(&region));
        if state.uncovered_regions.len() < MAX_SAMPLE_REGIONS {
            state
                .uncovered_regions
                .push(region_to_symbolic(&region, domains));
        }
        if state.collect_raw {
            state.uncovered_raw.push(region);
        }
        return;
    }

    let split_r = pick_best_split_rule(cubes, &overlapping, &region);
    state.covering_rules.insert(split_r);
    let remaining_cands: Vec<usize> = overlapping
        .into_iter()
        .filter(|&r| r != split_r)
        .collect();
    let pieces = subtract_cube_from_region(&region, &cubes[split_r]);
    for piece in pieces {
        solve_uncovered_recursive(piece, cubes, &remaining_cands, domains, state);
        if state.truncated {
            return;
        }
    }
}

pub(crate) struct SymbolicGapCheck {
    pub checked: bool,
    pub truncated: bool,
    pub total_combinations: u64,
    pub uncovered_count: u64,
    pub uncovered_regions: Vec<SymbolicRegion>,
    pub regions_explored: usize,
}

pub(crate) fn check_gaps_symbolic(
    block: &InputDecisionTableBlock,
    max_nodes: usize,
) -> SymbolicGapCheck {
    let domains = build_column_domains(&[block], false);
    if domains.is_empty() || domains.iter().any(ColumnDomain::is_empty) {
        return SymbolicGapCheck {
            checked: false,
            truncated: false,
            total_combinations: 0,
            uncovered_count: 0,
            uncovered_regions: Vec::new(),
            regions_explored: 0,
        };
    }

    let root = full_region(&domains);
    let total = region_cardinality(&root);
    let cubes = compile_rule_cubes(block, &domains);
    let all_rules: Vec<usize> = (0..cubes.len()).collect();

    let mut state = GapSolverState {
        nodes_explored: 0,
        max_nodes,
        truncated: false,
        uncovered_count: 0,
        uncovered_regions: Vec::new(),
        uncovered_raw: Vec::new(),
        collect_raw: false,
        covering_rules: BTreeSet::new(),
    };
    solve_uncovered_recursive(root, &cubes, &all_rules, &domains, &mut state);

    SymbolicGapCheck {
        checked: !state.truncated,
        truncated: state.truncated,
        total_combinations: total,
        uncovered_count: state.uncovered_count,
        uncovered_regions: state.uncovered_regions,
        regions_explored: state.nodes_explored,
    }
}

// ============================================================================
// 2. Subsumed (Dead) & Redundant Rule Proofs
// ============================================================================

#[derive(Debug, Clone, PartialEq, Eq)]
enum UniformVerdict {
    Uncovered,
    Outcomes(Vec<Vec<String>>),
}

enum RegionEval {
    Uniform(UniformVerdict),
    Split(usize),
}

fn evaluate_region_uniform(
    policy: &str,
    block: &InputDecisionTableBlock,
    cubes: &[RuleCube],
    cands: &[usize],
    region: &[Vec<usize>],
) -> (RegionEval, Vec<usize>) {
    let mut overlapping = Vec::new();
    for &r in cands {
        if cube_overlaps_region(&cubes[r], region) {
            overlapping.push(r);
        }
    }
    if overlapping.is_empty() {
        return (RegionEval::Uniform(UniformVerdict::Uncovered), overlapping);
    }

    if policy == "first" {
        let first = overlapping[0];
        if cube_covers_region(&cubes[first], region) {
            return (
                RegionEval::Uniform(UniformVerdict::Outcomes(vec![
                    block.rules[first].outcomes.clone(),
                ])),
                overlapping,
            );
        }
        return (RegionEval::Split(first), overlapping);
    }

    // unique | any | collect: every overlapping rule must uniformly cover `region`.
    for &r in &overlapping {
        if !cube_covers_region(&cubes[r], region) {
            return (RegionEval::Split(r), overlapping);
        }
    }

    let outcomes = match policy {
        "unique" | "any" | "collect" => overlapping
            .iter()
            .map(|&r| block.rules[r].outcomes.clone())
            .collect(),
        _ => vec![block.rules[overlapping[0]].outcomes.clone()],
    };
    (
        RegionEval::Uniform(UniformVerdict::Outcomes(outcomes)),
        overlapping,
    )
}

fn region_always_yields_outcome(
    region: Region,
    expected_outcomes: &[String],
    policy: &str,
    block: &InputDecisionTableBlock,
    cubes: &[RuleCube],
    cands: &[usize],
    nodes: &mut usize,
    max_nodes: usize,
) -> Option<bool> {
    *nodes += 1;
    if *nodes > max_nodes {
        return None;
    }
    let (eval, overlapping) = evaluate_region_uniform(policy, block, cubes, cands, &region);
    match eval {
        RegionEval::Uniform(UniformVerdict::Uncovered) => Some(false),
        RegionEval::Uniform(UniformVerdict::Outcomes(outs)) => {
            Some(outs.len() == 1 && outs[0] == expected_outcomes)
        }
        RegionEval::Split(split_r) => {
            let inside = intersect_region_cube(&region, &cubes[split_r]);
            if !region_always_yields_outcome(
                inside,
                expected_outcomes,
                policy,
                block,
                cubes,
                &overlapping,
                nodes,
                max_nodes,
            )? {
                return Some(false);
            }
            let remaining: Vec<usize> = overlapping
                .into_iter()
                .filter(|&r| r != split_r)
                .collect();
            for piece in subtract_cube_from_region(&region, &cubes[split_r]) {
                if !region_always_yields_outcome(
                    piece,
                    expected_outcomes,
                    policy,
                    block,
                    cubes,
                    &remaining,
                    nodes,
                    max_nodes,
                )? {
                    return Some(false);
                }
            }
            Some(true)
        }
    }
}

pub fn analyze_decision_table_symbolic(
    block: &InputDecisionTableBlock,
    options: &SymbolicDecisionOptions,
) -> DecisionTableSymbolicAnalysis {
    let max_nodes = options.max_nodes.unwrap_or(DEFAULT_MAX_SYMBOLIC_NODES).max(1);
    let policy = block.hit_policy.as_deref().unwrap_or("first").to_owned();

    let gap_res = check_gaps_symbolic(block, max_nodes);

    // Subsumption & redundancy use placeholder atoms for wildcard-only columns so
    // rules like `| "*" | "< 30" |` after `| "*" | "< 50" |` are still verified.
    let domains = build_column_domains(&[block], true);
    let cubes = compile_rule_cubes(block, &domains);

    let mut subsumed_rules = Vec::new();
    let mut redundant_rules = Vec::new();
    let mut total_nodes = gap_res.regions_explored;
    let mut truncated = gap_res.truncated;

    for i in 0..cubes.len() {
        if cubes[i].is_empty {
            subsumed_rules.push(SubsumedRuleFinding {
                rule_index: i,
                subsumed_by: Vec::new(),
                reason: "empty_predicate".to_owned(),
            });
            redundant_rules.push(RedundantRuleFinding {
                rule_index: i,
                reason: "subsumed".to_owned(),
            });
            continue;
        }

        if policy == "first" {
            let earlier: Vec<usize> = (0..i).collect();
            let mut st = GapSolverState {
                nodes_explored: 0,
                max_nodes,
                truncated: false,
                uncovered_count: 0,
                uncovered_regions: Vec::new(),
                uncovered_raw: Vec::new(),
                collect_raw: true,
                covering_rules: BTreeSet::new(),
            };
            solve_uncovered_recursive(cubes[i].cols.clone(), &cubes, &earlier, &domains, &mut st);
            total_nodes = total_nodes.saturating_add(st.nodes_explored);
            if st.truncated {
                truncated = true;
                continue;
            }
            if st.uncovered_count == 0 {
                subsumed_rules.push(SubsumedRuleFinding {
                    rule_index: i,
                    subsumed_by: st.covering_rules.into_iter().collect(),
                    reason: "subsumed_by_earlier_rules".to_owned(),
                });
                redundant_rules.push(RedundantRuleFinding {
                    rule_index: i,
                    reason: "subsumed".to_owned(),
                });
            } else if i + 1 < cubes.len() {
                // Check whether later rules produce the exact same outcome on every active sub-region.
                let later: Vec<usize> = ((i + 1)..cubes.len()).collect();
                let mut all_same = true;
                let mut check_nodes = 0usize;
                for active_region in st.uncovered_raw {
                    match region_always_yields_outcome(
                        active_region,
                        &block.rules[i].outcomes,
                        &policy,
                        block,
                        &cubes,
                        &later,
                        &mut check_nodes,
                        max_nodes,
                    ) {
                        Some(true) => {}
                        Some(false) => {
                            all_same = false;
                            break;
                        }
                        None => {
                            truncated = true;
                            all_same = false;
                            break;
                        }
                    }
                }
                total_nodes = total_nodes.saturating_add(check_nodes);
                if all_same {
                    redundant_rules.push(RedundantRuleFinding {
                        rule_index: i,
                        reason: "same_outcome_as_fallback".to_owned(),
                    });
                }
            }
        } else if policy == "any" {
            let same_outcome_earlier: Vec<usize> = (0..i)
                .filter(|&j| block.rules[j].outcomes == block.rules[i].outcomes)
                .collect();
            if !same_outcome_earlier.is_empty() {
                let mut st = GapSolverState {
                    nodes_explored: 0,
                    max_nodes,
                    truncated: false,
                    uncovered_count: 0,
                    uncovered_regions: Vec::new(),
                    uncovered_raw: Vec::new(),
                    collect_raw: false,
                    covering_rules: BTreeSet::new(),
                };
                solve_uncovered_recursive(
                    cubes[i].cols.clone(),
                    &cubes,
                    &same_outcome_earlier,
                    &domains,
                    &mut st,
                );
                total_nodes = total_nodes.saturating_add(st.nodes_explored);
                if st.truncated {
                    truncated = true;
                } else if st.uncovered_count == 0 {
                    redundant_rules.push(RedundantRuleFinding {
                        rule_index: i,
                        reason: "duplicate_outcome_under_any".to_owned(),
                    });
                }
            }
        }
    }

    DecisionTableSymbolicAnalysis {
        block_id: block.id.clone(),
        hit_policy: policy,
        method: "symbolic_partition".to_owned(),
        checked: gap_res.checked,
        complete: gap_res.checked && !truncated,
        truncated,
        domain_size: gap_res.total_combinations,
        regions_explored: total_nodes,
        uncovered_count: gap_res.uncovered_count,
        uncovered_regions: gap_res.uncovered_regions,
        subsumed_rules,
        redundant_rules,
    }
}

// ============================================================================
// 3. Semantic Equivalence & Symbolic Behavioral Diff
// ============================================================================

struct EquivSolverState {
    nodes_explored: usize,
    max_nodes: usize,
    truncated: bool,
    changed_regions: Vec<SymbolicDecisionDiffRegion>,
}

#[allow(clippy::too_many_arguments)]
fn solve_equiv_recursive(
    region: Region,
    before: &InputDecisionTableBlock,
    after: &InputDecisionTableBlock,
    before_policy: &str,
    after_policy: &str,
    before_cubes: &[RuleCube],
    after_cubes: &[RuleCube],
    b_cands: &[usize],
    a_cands: &[usize],
    domains: &[ColumnDomain],
    state: &mut EquivSolverState,
) {
    if state.truncated {
        return;
    }
    state.nodes_explored += 1;
    if state.nodes_explored > state.max_nodes {
        state.truncated = true;
        return;
    }

    let (b_eval, b_overlap) =
        evaluate_region_uniform(before_policy, before, before_cubes, b_cands, &region);
    let (a_eval, a_overlap) =
        evaluate_region_uniform(after_policy, after, after_cubes, a_cands, &region);

    match (b_eval, a_eval) {
        (RegionEval::Uniform(vb), RegionEval::Uniform(va)) => {
            if vb == va {
                return;
            }
            let sym = region_to_symbolic(&region, domains);
            let (kind, before_outcomes, after_outcomes) = match (vb, va) {
                (UniformVerdict::Uncovered, UniformVerdict::Outcomes(ao)) => {
                    ("newly_covered".to_owned(), Vec::new(), ao)
                }
                (UniformVerdict::Outcomes(bo), UniformVerdict::Uncovered) => {
                    ("newly_uncovered".to_owned(), bo, Vec::new())
                }
                (UniformVerdict::Outcomes(bo), UniformVerdict::Outcomes(ao)) => {
                    ("changed".to_owned(), bo, ao)
                }
                (UniformVerdict::Uncovered, UniformVerdict::Uncovered) => return,
            };
            state.changed_regions.push(SymbolicDecisionDiffRegion {
                kind,
                region: sym.constraints,
                witness: sym.witness,
                cardinality: sym.cardinality,
                before_outcomes,
                after_outcomes,
            });
        }
        (RegionEval::Split(split_b), _) => {
            let inside = intersect_region_cube(&region, &before_cubes[split_b]);
            solve_equiv_recursive(
                inside,
                before,
                after,
                before_policy,
                after_policy,
                before_cubes,
                after_cubes,
                &b_overlap,
                &a_overlap,
                domains,
                state,
            );
            let b_rem: Vec<usize> = b_overlap.into_iter().filter(|&r| r != split_b).collect();
            for piece in subtract_cube_from_region(&region, &before_cubes[split_b]) {
                solve_equiv_recursive(
                    piece,
                    before,
                    after,
                    before_policy,
                    after_policy,
                    before_cubes,
                    after_cubes,
                    &b_rem,
                    &a_overlap,
                    domains,
                    state,
                );
                if state.truncated {
                    return;
                }
            }
        }
        (_, RegionEval::Split(split_a)) => {
            let inside = intersect_region_cube(&region, &after_cubes[split_a]);
            solve_equiv_recursive(
                inside,
                before,
                after,
                before_policy,
                after_policy,
                before_cubes,
                after_cubes,
                &b_overlap,
                &a_overlap,
                domains,
                state,
            );
            let a_rem: Vec<usize> = a_overlap.into_iter().filter(|&r| r != split_a).collect();
            for piece in subtract_cube_from_region(&region, &after_cubes[split_a]) {
                solve_equiv_recursive(
                    piece,
                    before,
                    after,
                    before_policy,
                    after_policy,
                    before_cubes,
                    after_cubes,
                    &b_overlap,
                    &a_rem,
                    domains,
                    state,
                );
                if state.truncated {
                    return;
                }
            }
        }
    }
}

pub fn check_decision_table_equivalence(
    before: &InputDecisionTableBlock,
    after: &InputDecisionTableBlock,
    options: &SymbolicDecisionOptions,
) -> DecisionTableEquivalenceResult {
    if before.conditions != after.conditions {
        let reason = if before.conditions.len() != after.conditions.len() {
            "condition_count_changed"
        } else {
            "condition_columns_changed"
        };
        return DecisionTableEquivalenceResult {
            block_id: after.id.clone(),
            comparable: false,
            reason: Some(reason.to_owned()),
            equivalent: false,
            complete: false,
            truncated: false,
            domain_size: 0,
            regions_explored: 0,
            changed_regions: Vec::new(),
        };
    }

    let domains = build_column_domains(&[before, after], false);
    if domains.is_empty() || domains.iter().any(ColumnDomain::is_empty) {
        return DecisionTableEquivalenceResult {
            block_id: after.id.clone(),
            comparable: false,
            reason: Some("no_concrete_choices".to_owned()),
            equivalent: false,
            complete: false,
            truncated: false,
            domain_size: 0,
            regions_explored: 0,
            changed_regions: Vec::new(),
        };
    }

    let max_nodes = options.max_nodes.unwrap_or(DEFAULT_MAX_SYMBOLIC_NODES).max(1);
    let root = full_region(&domains);
    let domain_size = region_cardinality(&root);
    let before_cubes = compile_rule_cubes(before, &domains);
    let after_cubes = compile_rule_cubes(after, &domains);
    let b_cands: Vec<usize> = (0..before_cubes.len()).collect();
    let a_cands: Vec<usize> = (0..after_cubes.len()).collect();
    let before_policy = before.hit_policy.as_deref().unwrap_or("first");
    let after_policy = after.hit_policy.as_deref().unwrap_or("first");

    let mut state = EquivSolverState {
        nodes_explored: 0,
        max_nodes,
        truncated: false,
        changed_regions: Vec::new(),
    };
    solve_equiv_recursive(
        root,
        before,
        after,
        before_policy,
        after_policy,
        &before_cubes,
        &after_cubes,
        &b_cands,
        &a_cands,
        &domains,
        &mut state,
    );

    DecisionTableEquivalenceResult {
        block_id: after.id.clone(),
        comparable: !state.truncated,
        reason: if state.truncated {
            Some("symbolic_budget_exceeded".to_owned())
        } else {
            None
        },
        equivalent: !state.truncated && state.changed_regions.is_empty(),
        complete: !state.truncated,
        truncated: state.truncated,
        domain_size,
        regions_explored: state.nodes_explored,
        changed_regions: state.changed_regions,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::logic::InputDecisionRule;

    fn make_table(
        hit_policy: &str,
        conditions: &[&str],
        domains: Vec<(&str, Vec<&str>)>,
        rules: Vec<(Vec<&str>, Vec<&str>)>,
    ) -> InputDecisionTableBlock {
        let mut dom_map = OrderedMap::new();
        for (k, vs) in domains {
            dom_map.insert(
                k.to_owned(),
                vs.into_iter().map(str::to_owned).collect(),
            );
        }
        InputDecisionTableBlock {
            id: "dt".to_owned(),
            title: "Test".to_owned(),
            hit_policy: Some(hit_policy.to_owned()),
            conditions: conditions.iter().map(|s| (*s).to_owned()).collect(),
            condition_domains: if dom_map.is_empty() {
                None
            } else {
                Some(dom_map)
            },
            outcome_columns: Some(vec!["out".to_owned()]),
            rules: rules
                .into_iter()
                .map(|(vals, outs)| InputDecisionRule {
                    values: vals
                        .into_iter()
                        .map(|s| InputConditionCell::Single(s.to_owned()))
                        .collect(),
                    outcomes: outs.into_iter().map(str::to_owned).collect(),
                    reason: None,
                })
                .collect(),
        }
    }

    #[test]
    fn symbolic_gap_solves_million_combination_table_without_truncation() {
        // 6 columns * 10 values = 1,000,000 combinations — brute force would explode.
        let vals: Vec<&str> = vec!["v0", "v1", "v2", "v3", "v4", "v5", "v6", "v7", "v8", "v9"];
        let tbl = make_table(
            "first",
            &["c1", "c2", "c3", "c4", "c5", "c6"],
            vec![
                ("c1", vals.clone()),
                ("c2", vals.clone()),
                ("c3", vals.clone()),
                ("c4", vals.clone()),
                ("c5", vals.clone()),
                ("c6", vals.clone()),
            ],
            vec![
                (vec!["v0", "*", "*", "*", "*", "*"], vec!["A"]),
                (vec!["*", "v0", "*", "*", "*", "*"], vec!["B"]),
            ],
        );
        let res = analyze_decision_table_symbolic(&tbl, &Default::default());
        assert!(res.complete);
        assert!(!res.truncated);
        assert_eq!(res.domain_size, 1_000_000);
        // Uncovered = c1 != v0 (9) * c2 != v0 (9) * 10^4 = 810,000
        assert_eq!(res.uncovered_count, 810_000);
        assert!(res.regions_explored < 20);
    }

    #[test]
    fn symbolic_subsumed_and_redundant_rule_detection() {
        let tbl = make_table(
            "first",
            &["tier", "amount"],
            vec![],
            vec![
                (vec!["pro", "*"], vec!["free"]),
                (vec!["free", ">= 50"], vec!["free"]),
                // Subsumed: pro & >= 100 is already completely covered by row 0
                (vec!["pro", ">= 100"], vec!["vip"]),
                // Active but redundant: free & 0..<20 gives "paid" just like fallback row 4
                (vec!["free", "0..<20"], vec!["paid"]),
                (vec!["free", "< 50"], vec!["paid"]),
            ],
        );
        let res = analyze_decision_table_symbolic(&tbl, &Default::default());
        assert_eq!(res.subsumed_rules.len(), 1);
        assert_eq!(res.subsumed_rules[0].rule_index, 2);
        assert_eq!(res.subsumed_rules[0].subsumed_by, vec![0]);
        assert!(
            res.redundant_rules
                .iter()
                .any(|r| r.rule_index == 3 && r.reason == "same_outcome_as_fallback")
        );
    }

    #[test]
    fn symbolic_equivalence_proves_refactored_rules_equal_and_finds_exact_diff_region() {
        let before = make_table(
            "first",
            &["tier", "amount"],
            vec![],
            vec![
                (vec!["pro", "*"], vec!["free"]),
                (vec!["free", "< 50"], vec!["$5"]),
                (vec!["free", ">= 50"], vec!["free"]),
            ],
        );
        // Refactored with split intervals and hit_policy = unique — semantically identical!
        let refactored = make_table(
            "unique",
            &["tier", "amount"],
            vec![],
            vec![
                (vec!["pro", "*"], vec!["free"]),
                (vec!["free", "< 25"], vec!["$5"]),
                (vec!["free", "25..<50"], vec!["$5"]),
                (vec!["free", ">= 50"], vec!["free"]),
            ],
        );
        let eq = check_decision_table_equivalence(&before, &refactored, &Default::default());
        assert!(eq.comparable);
        assert!(eq.complete);
        assert!(eq.equivalent);
        assert!(eq.changed_regions.is_empty());

        // Changed threshold 50 -> 60: exact symbolic diff region is tier=free && amount=50..<60
        let changed = make_table(
            "first",
            &["tier", "amount"],
            vec![],
            vec![
                (vec!["pro", "*"], vec!["free"]),
                (vec!["free", "< 60"], vec!["$5"]),
                (vec!["free", ">= 60"], vec!["free"]),
            ],
        );
        let diff = check_decision_table_equivalence(&before, &changed, &Default::default());
        assert!(diff.comparable);
        assert!(diff.complete);
        assert!(!diff.equivalent);
        assert_eq!(diff.changed_regions.len(), 1);
        let r = &diff.changed_regions[0];
        assert_eq!(r.kind, "changed");
        assert_eq!(r.region.get("tier").map(String::as_str), Some("free"));
        assert_eq!(r.region.get("amount").map(String::as_str), Some("50..<60"));
        assert_eq!(r.before_outcomes, vec![vec!["free".to_owned()]]);
        assert_eq!(r.after_outcomes, vec![vec!["$5".to_owned()]]);
    }
}
