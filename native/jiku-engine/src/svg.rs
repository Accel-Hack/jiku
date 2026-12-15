//! Zero-dependency pure Rust SVG renderer for `state_transitions` and `decision_table` blocks.

use crate::model::{ConditionCell, DecisionTableBlock, SpecBlock, SpecDocument, StateTransitionsBlock};
use crate::state_machine::analyze_state_machine;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap, HashSet};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SvgOutput {
    pub block_id: String,
    pub block_type: String,
    pub title: String,
    pub svg: String,
}

fn escape_xml(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

pub fn render_state_machine_svg(block: &StateTransitionsBlock) -> String {
    let analysis = analyze_state_machine(block);
    let deadlocks: HashSet<&str> = analysis.deadlocks.iter().map(String::as_str).collect();

    let mut nodes: Vec<String> = Vec::new();
    let mut seen: BTreeSet<String> = BTreeSet::new();
    let mut edges: Vec<(String, String, String)> = Vec::new();
    let mut initial_set: HashSet<String> = HashSet::new();
    let mut terminal_set: HashSet<String> = HashSet::new();

    if block.mode == "multi" {
        for ax in &block.axes {
            if let Some(i) = &ax.initial {
                let k = format!("{}.{}", ax.id, i);
                initial_set.insert(k.clone());
                if seen.insert(k.clone()) {
                    nodes.push(k);
                }
            }
            for t in &ax.terminal {
                terminal_set.insert(format!("{}.{}", ax.id, t));
            }
            for tr in &ax.transitions {
                let f = format!("{}.{}", ax.id, tr.from);
                let t = format!("{}.{}", ax.id, tr.to);
                if seen.insert(f.clone()) {
                    nodes.push(f.clone());
                }
                if seen.insert(t.clone()) {
                    nodes.push(t.clone());
                }
                edges.push((f, t, tr.event.clone()));
            }
        }
    } else {
        if let Some(i) = &block.initial {
            initial_set.insert(i.clone());
            if seen.insert(i.clone()) {
                nodes.push(i.clone());
            }
        }
        for t in &block.terminal {
            terminal_set.insert(t.clone());
        }
        for ct in &block.creation_transitions {
            if seen.insert(ct.to.clone()) {
                nodes.push(ct.to.clone());
            }
        }
        for tr in &block.transitions {
            if seen.insert(tr.from.clone()) {
                nodes.push(tr.from.clone());
            }
            if seen.insert(tr.to.clone()) {
                nodes.push(tr.to.clone());
            }
            edges.push((tr.from.clone(), tr.to.clone(), tr.event.clone()));
        }
    }

    let node_w = 150usize;
    let node_h = 44usize;
    let gap_x = 80usize;
    let pad = 36usize;
    let cols = nodes.len().clamp(1, 4);
    let rows = nodes.len().div_ceil(cols).max(1);
    let width = pad * 2 + cols * node_w + (cols.saturating_sub(1)) * gap_x;
    let height = pad * 2 + rows * (node_h + 70) + 40;

    let mut pos: HashMap<String, (usize, usize)> = HashMap::new();
    for (idx, n) in nodes.iter().enumerate() {
        let c = idx % cols;
        let r = idx / cols;
        let x = pad + c * (node_w + gap_x);
        let y = pad + 32 + r * (node_h + 70);
        pos.insert(n.clone(), (x, y));
    }

    let mut svg = String::new();
    svg.push_str(&format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {width} {height}\" width=\"{width}\" height=\"{height}\" role=\"img\" aria-label=\"{}\">\n",
        escape_xml(&block.title)
    ));
    svg.push_str("<defs><marker id=\"jiku-arrow\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M 0 1 L 10 5 L 0 9 z\" fill=\"#475569\"/></marker></defs>\n");
    svg.push_str(&format!(
        "<rect width=\"100%\" height=\"100%\" fill=\"#ffffff\" rx=\"8\"/>\n<text x=\"{pad}\" y=\"26\" font-family=\"system-ui, sans-serif\" font-size=\"14\" font-weight=\"700\" fill=\"#0f172a\">{}</text>\n",
        escape_xml(&block.title)
    ));

    for (from, to, ev) in &edges {
        if let (Some(&(fx, fy)), Some(&(tx, ty))) = (pos.get(from), pos.get(to)) {
            let x1 = fx + node_w / 2;
            let y1 = fy + node_h / 2;
            let x2 = tx + node_w / 2;
            let y2 = ty + node_h / 2;
            let mx = (x1 + x2) / 2;
            let my = (y1 + y2) / 2 - 10;
            svg.push_str(&format!(
                "<line x1=\"{x1}\" y1=\"{y1}\" x2=\"{x2}\" y2=\"{y2}\" stroke=\"#475569\" stroke-width=\"1.6\" marker-end=\"url(#jiku-arrow)\"/>\n"
            ));
            svg.push_str(&format!(
                "<text x=\"{mx}\" y=\"{my}\" text-anchor=\"middle\" font-family=\"system-ui, sans-serif\" font-size=\"11\" fill=\"#334155\">{}</text>\n",
                escape_xml(ev)
            ));
        }
    }

    for n in &nodes {
        let (x, y) = pos[n];
        let short_name = n.split('.').next_back().unwrap_or(n);
        let is_deadlock = deadlocks.contains(short_name);
        let is_initial = initial_set.contains(n);
        let is_terminal = terminal_set.contains(n);
        let (fill, stroke) = if is_deadlock {
            ("#fef2f2", "#dc2626")
        } else if is_terminal {
            ("#f0fdf4", "#16a34a")
        } else if is_initial {
            ("#eff6ff", "#2563eb")
        } else {
            ("#f8fafc", "#64748b")
        };
        svg.push_str(&format!(
            "<rect x=\"{x}\" y=\"{y}\" width=\"{node_w}\" height=\"{node_h}\" rx=\"8\" fill=\"{fill}\" stroke=\"{stroke}\" stroke-width=\"2\"/>\n"
        ));
        svg.push_str(&format!(
            "<text x=\"{}\" y=\"{}\" text-anchor=\"middle\" font-family=\"system-ui, sans-serif\" font-size=\"12\" font-weight=\"600\" fill=\"#0f172a\">{}</text>\n",
            x + node_w / 2,
            y + 27,
            escape_xml(n)
        ));
    }

    svg.push_str("</svg>\n");
    svg
}

pub fn render_decision_table_svg(block: &DecisionTableBlock) -> String {
    let out_cols: Vec<String> = if block.outcome_columns.is_empty() {
        let count = block.rules.first().map_or(1, |r| r.outcomes.len().max(1));
        (0..count).map(|i| if count == 1 { "Outcome".to_string() } else { format!("Outcome {}", i + 1) }).collect()
    } else {
        block.outcome_columns.clone()
    };

    let total_cols = (block.conditions.len() + out_cols.len()).max(1);
    let col_w = 150usize;
    let row_h = 34usize;
    let pad = 20usize;
    let width = pad * 2 + total_cols * col_w;
    let height = pad * 2 + 34 + (block.rules.len() + 1) * row_h;

    let mut svg = String::new();
    svg.push_str(&format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {width} {height}\" width=\"{width}\" height=\"{height}\" role=\"img\" aria-label=\"{}\">\n",
        escape_xml(&block.title)
    ));
    svg.push_str(&format!(
        "<rect width=\"100%\" height=\"100%\" fill=\"#ffffff\" rx=\"8\"/>\n<text x=\"{pad}\" y=\"30\" font-family=\"system-ui, sans-serif\" font-size=\"14\" font-weight=\"700\" fill=\"#0f172a\">{} ({})</text>\n",
        escape_xml(&block.title),
        escape_xml(&block.hit_policy)
    ));

    let table_y = pad + 26;
    // Header row
    for (i, h) in block.conditions.iter().enumerate() {
        let x = pad + i * col_w;
        svg.push_str(&format!(
            "<rect x=\"{x}\" y=\"{table_y}\" width=\"{col_w}\" height=\"{row_h}\" fill=\"#eff6ff\" stroke=\"#cbd5e1\"/>\n<text x=\"{}\" y=\"{}\" font-family=\"system-ui, sans-serif\" font-size=\"12\" font-weight=\"700\" fill=\"#1e3a8a\">{}</text>\n",
            x + 10,
            table_y + 22,
            escape_xml(h)
        ));
    }
    for (i, h) in out_cols.iter().enumerate() {
        let x = pad + (block.conditions.len() + i) * col_w;
        svg.push_str(&format!(
            "<rect x=\"{x}\" y=\"{table_y}\" width=\"{col_w}\" height=\"{row_h}\" fill=\"#f0fdf4\" stroke=\"#cbd5e1\"/>\n<text x=\"{}\" y=\"{}\" font-family=\"system-ui, sans-serif\" font-size=\"12\" font-weight=\"700\" fill=\"#14532d\">{}</text>\n",
            x + 10,
            table_y + 22,
            escape_xml(h)
        ));
    }

    for (r_idx, rule) in block.rules.iter().enumerate() {
        let y = table_y + (r_idx + 1) * row_h;
        let bg = if r_idx % 2 == 0 { "#ffffff" } else { "#f8fafc" };
        for (c_idx, cell) in rule.values.iter().enumerate() {
            let x = pad + c_idx * col_w;
            let txt = match cell {
                ConditionCell::Single(s) => s.clone(),
                ConditionCell::Multi(l) => l.join(", "),
            };
            svg.push_str(&format!(
                "<rect x=\"{x}\" y=\"{y}\" width=\"{col_w}\" height=\"{row_h}\" fill=\"{bg}\" stroke=\"#e2e8f0\"/>\n<text x=\"{}\" y=\"{}\" font-family=\"ui-monospace, monospace\" font-size=\"12\" fill=\"#0f172a\">{}</text>\n",
                x + 10,
                y + 22,
                escape_xml(&txt)
            ));
        }
        for (o_idx, val) in rule.outcomes.iter().enumerate() {
            let x = pad + (block.conditions.len() + o_idx) * col_w;
            svg.push_str(&format!(
                "<rect x=\"{x}\" y=\"{y}\" width=\"{col_w}\" height=\"{row_h}\" fill=\"{bg}\" stroke=\"#e2e8f0\"/>\n<text x=\"{}\" y=\"{}\" font-family=\"system-ui, sans-serif\" font-size=\"12\" font-weight=\"600\" fill=\"#0f172a\">{}</text>\n",
                x + 10,
                y + 22,
                escape_xml(val)
            ));
        }
    }

    svg.push_str("</svg>\n");
    svg
}

pub fn render_document_svgs(doc: &SpecDocument) -> Vec<SvgOutput> {
    let mut out = Vec::new();
    for blk in &doc.blocks {
        match blk {
            SpecBlock::StateTransitions(st) => out.push(SvgOutput {
                block_id: st.id.clone(),
                block_type: "state_transitions".to_string(),
                title: st.title.clone(),
                svg: render_state_machine_svg(st),
            }),
            SpecBlock::DecisionTable(dt) => out.push(SvgOutput {
                block_id: dt.id.clone(),
                block_type: "decision_table".to_string(),
                title: dt.title.clone(),
                svg: render_decision_table_svg(dt),
            }),
            _ => {}
        }
    }
    out
}
