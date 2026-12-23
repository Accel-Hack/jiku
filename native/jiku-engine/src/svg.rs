//! Zero-dependency pure Rust SVG renderer for `state_transitions` and `decision_table` blocks.

use crate::lint::LintWarning;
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
    let mut violation_edges: HashSet<(String, String, String)> = HashSet::new();
    let mut violation_nodes: HashSet<String> = HashSet::new();
    for viol in &analysis.invariant_violations {
        for step in &viol.trace {
            let to_node = if block.mode == "multi" {
                format!("{}.{}", step.axis_id, step.to)
            } else {
                step.to.clone()
            };
            if let Some(from) = &step.from {
                let from_node = if block.mode == "multi" {
                    format!("{}.{}", step.axis_id, from)
                } else {
                    from.clone()
                };
                violation_edges.insert((from_node, to_node.clone(), step.event.clone()));
            }
            violation_nodes.insert(to_node);
        }
    }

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
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {width} {height}\" width=\"{width}\" height=\"{height}\" style=\"max-width:100%;height:auto;display:block;\" role=\"img\" aria-label=\"{}\">\n",
        escape_xml(&block.title)
    ));
    svg.push_str("<defs><marker id=\"jiku-arrow\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M 0 1 L 10 5 L 0 9 z\" fill=\"#475569\"/></marker><marker id=\"jiku-arrow-violation\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\" orient=\"auto-start-reverse\"><path d=\"M 0 1 L 10 5 L 0 9 z\" fill=\"#dc2626\"/></marker></defs>\n");
    let header_suffix = if analysis.invariant_violations.is_empty() {
        String::new()
    } else {
        format!(" [{} violation(s)]", analysis.invariant_violations.len())
    };
    svg.push_str(&format!(
        "<rect width=\"100%\" height=\"100%\" fill=\"#ffffff\" rx=\"8\"/>\n<text x=\"{pad}\" y=\"26\" font-family=\"system-ui, sans-serif\" font-size=\"14\" font-weight=\"700\" fill=\"{}\">{}{}</text>\n",
        if analysis.invariant_violations.is_empty() { "#0f172a" } else { "#b91c1c" },
        escape_xml(&block.title),
        escape_xml(&header_suffix)
    ));

    for (from, to, ev) in &edges {
        if let (Some(&(fx, fy)), Some(&(tx, ty))) = (pos.get(from), pos.get(to)) {
            let x1 = fx + node_w / 2;
            let y1 = fy + node_h / 2;
            let x2 = tx + node_w / 2;
            let y2 = ty + node_h / 2;
            let mx = (x1 + x2) / 2;
            let my = (y1 + y2) / 2 - 10;
            let is_viol = violation_edges.contains(&(from.clone(), to.clone(), ev.clone()));
            if is_viol {
                svg.push_str(&format!(
                    "<line x1=\"{x1}\" y1=\"{y1}\" x2=\"{x2}\" y2=\"{y2}\" stroke=\"#dc2626\" stroke-width=\"2.6\" stroke-dasharray=\"6,3\" marker-end=\"url(#jiku-arrow-violation)\" data-violation=\"true\"/>\n"
                ));
                svg.push_str(&format!(
                    "<text x=\"{mx}\" y=\"{my}\" text-anchor=\"middle\" font-family=\"system-ui, sans-serif\" font-size=\"11\" font-weight=\"700\" fill=\"#dc2626\">{}</text>\n",
                    escape_xml(ev)
                ));
            } else {
                svg.push_str(&format!(
                    "<line x1=\"{x1}\" y1=\"{y1}\" x2=\"{x2}\" y2=\"{y2}\" stroke=\"#475569\" stroke-width=\"1.6\" marker-end=\"url(#jiku-arrow)\"/>\n"
                ));
                svg.push_str(&format!(
                    "<text x=\"{mx}\" y=\"{my}\" text-anchor=\"middle\" font-family=\"system-ui, sans-serif\" font-size=\"11\" fill=\"#334155\">{}</text>\n",
                    escape_xml(ev)
                ));
            }
        }
    }

    for n in &nodes {
        let (x, y) = pos[n];
        let short_name = n.split('.').next_back().unwrap_or(n);
        let is_deadlock = deadlocks.contains(short_name);
        let is_viol_node = violation_nodes.contains(n);
        let is_initial = initial_set.contains(n);
        let is_terminal = terminal_set.contains(n);
        let (fill, stroke) = if is_deadlock || is_viol_node {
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
    let input_dt = crate::logic::InputDecisionTableBlock {
        id: block.id.clone(),
        title: block.title.clone(),
        hit_policy: Some(block.hit_policy.clone()),
        conditions: block.conditions.clone(),
        condition_domains: if block.condition_domains.is_empty() {
            None
        } else {
            Some(crate::logic::OrderedMap(
                block
                    .condition_domains
                    .iter()
                    .map(|(k, v)| (k.clone(), v.clone()))
                    .collect(),
            ))
        },
        outcome_columns: if block.outcome_columns.is_empty() {
            None
        } else {
            Some(block.outcome_columns.clone())
        },
        rules: block
            .rules
            .iter()
            .map(|r| crate::logic::InputDecisionRule {
                values: r
                    .values
                    .iter()
                    .map(|c| match c {
                        ConditionCell::Single(s) => crate::logic::InputConditionCell::Single(s.clone()),
                        ConditionCell::Multi(v) => crate::logic::InputConditionCell::Multi(v.clone()),
                    })
                    .collect(),
                outcomes: r.outcomes.clone(),
                reason: r.reason.clone(),
            })
            .collect(),
    };
    let sym = crate::logic::symbolic_decision::analyze_decision_table_symbolic(
        &input_dt,
        &crate::logic::symbolic_decision::SymbolicDecisionOptions::default(),
    );
    let subsumed_rows: HashSet<usize> = sym.subsumed_rules.iter().map(|s| s.rule_index).collect();
    let conflict_rows: HashSet<usize> = crate::intervals::detect_decision_table_conflicts(block)
        .into_iter()
        .flat_map(|c| [c.row_a, c.row_b])
        .collect();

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
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {width} {height}\" width=\"{width}\" height=\"{height}\" style=\"max-width:100%;height:auto;display:block;\" role=\"img\" aria-label=\"{}\">\n",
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
        let is_subsumed = subsumed_rows.contains(&r_idx);
        let is_conflict = conflict_rows.contains(&r_idx);
        let bg = if is_subsumed {
            "#f1f5f9"
        } else if is_conflict {
            "#fef3c7"
        } else if r_idx % 2 == 0 {
            "#ffffff"
        } else {
            "#f8fafc"
        };
        let text_fill = if is_subsumed { "#64748b" } else { "#0f172a" };
        let deco = if is_subsumed {
            " text-decoration=\"line-through\" data-subsumed=\"true\""
        } else if is_conflict {
            " data-conflict=\"true\""
        } else {
            ""
        };
        for (c_idx, cell) in rule.values.iter().enumerate() {
            let x = pad + c_idx * col_w;
            let txt = match cell {
                ConditionCell::Single(s) => s.clone(),
                ConditionCell::Multi(l) => l.join(", "),
            };
            svg.push_str(&format!(
                "<rect x=\"{x}\" y=\"{y}\" width=\"{col_w}\" height=\"{row_h}\" fill=\"{bg}\" stroke=\"#e2e8f0\"/>\n<text x=\"{}\" y=\"{}\" font-family=\"ui-monospace, monospace\" font-size=\"12\" fill=\"{text_fill}\"{deco}>{}</text>\n",
                x + 10,
                y + 22,
                escape_xml(&txt)
            ));
        }
        for (o_idx, val) in rule.outcomes.iter().enumerate() {
            let x = pad + (block.conditions.len() + o_idx) * col_w;
            let suffix = if is_subsumed && o_idx + 1 == rule.outcomes.len() {
                " [subsumed]"
            } else if is_conflict && o_idx + 1 == rule.outcomes.len() {
                " [conflict]"
            } else {
                ""
            };
            svg.push_str(&format!(
                "<rect x=\"{x}\" y=\"{y}\" width=\"{col_w}\" height=\"{row_h}\" fill=\"{bg}\" stroke=\"#e2e8f0\"/>\n<text x=\"{}\" y=\"{}\" font-family=\"system-ui, sans-serif\" font-size=\"12\" font-weight=\"600\" fill=\"{text_fill}\"{deco}>{}{}</text>\n",
                x + 10,
                y + 22,
                escape_xml(val),
                suffix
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

/// Renders a zero-React, CSP-hardened standalone HTML preview for editor Webviews
/// (e.g. VS Code `Jiku: Open Live Preview` backed directly by the Pure Rust binary).
pub fn render_preview_html(doc: &SpecDocument, warnings: &[LintWarning]) -> String {
    let warn_html = if warnings.is_empty() {
        format!(
            "<section class=\"card ok\"><strong>0-Token Verified</strong> — {} block(s), 0 warnings.</section>",
            doc.blocks.len()
        )
    } else {
        let items: String = warnings
            .iter()
            .map(|w| {
                format!(
                    "<li><code>{}</code> <strong>#{}</strong>: {}</li>",
                    escape_xml(&w.rule),
                    escape_xml(&w.block_id),
                    escape_xml(&w.message)
                )
            })
            .collect();
        format!(
            "<section class=\"card warn\"><h2>0-Token Findings ({})</h2><ul>{items}</ul></section>",
            warnings.len()
        )
    };

    let mut blocks_html = String::new();
    for blk in &doc.blocks {
        match blk {
            SpecBlock::StateTransitions(st) => {
                blocks_html.push_str(&format!(
                    "<section class=\"card\" id=\"{}\">{}</section>\n",
                    escape_xml(&st.id),
                    render_state_machine_svg(st)
                ));
            }
            SpecBlock::DecisionTable(dt) => {
                blocks_html.push_str(&format!(
                    "<section class=\"card\" id=\"{}\">{}</section>\n",
                    escape_xml(&dt.id),
                    render_decision_table_svg(dt)
                ));
            }
            _ => {
                let json_body = serde_json::to_string_pretty(blk).unwrap_or_default();
                blocks_html.push_str(&format!(
                    "<section class=\"card\" id=\"{}\"><h2>{} <small>#{} ({})</small></h2><pre>{}</pre></section>\n",
                    escape_xml(blk.id()),
                    escape_xml(blk.title()),
                    escape_xml(blk.id()),
                    escape_xml(blk.block_type()),
                    escape_xml(&json_body)
                ));
            }
        }
    }

    let lang = doc.lang.as_deref().unwrap_or("ja");
    format!(
        "<!doctype html>\n<html lang=\"{}\">\n<head>\n<meta charset=\"utf-8\"/>\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"/>\n<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'\"/>\n<title>{}</title>\n<style>\nbody{{margin:0;padding:24px;font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;line-height:1.5}}\n.wrap{{max-width:960px;margin:0 auto}}\nheader{{margin-bottom:16px}}h1{{margin:0 0 4px;font-size:22px}}.meta{{color:#475569;font-size:13px;font-family:ui-monospace,monospace}}\n.card{{background:#fff;border:1px solid #dce4f0;border-radius:10px;padding:16px;margin-bottom:14px;overflow-x:auto}}\n.ok{{background:#ecfdf5;border-color:#a7f3d0;color:#0f6841}}\n.warn{{background:#fffbeb;border-color:#fcd34d;color:#92400e}}\npre{{background:#0b1220;color:#e2e8f0;padding:12px;border-radius:8px;overflow-x:auto;font-size:12px}}\n</style>\n</head>\n<body>\n<div class=\"wrap\">\n<header>\n  <h1>{}</h1>\n  <div class=\"meta\">{}</div>\n</header>\n{}\n{}\n</div>\n</body>\n</html>\n",
        escape_xml(lang),
        escape_xml(&doc.title),
        escape_xml(&doc.title),
        escape_xml(&doc.spec_key),
        warn_html,
        blocks_html
    )
}
