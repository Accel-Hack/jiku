use jiku_engine::{
    diff_jiku, format_jiku, list_tbd, render_svg, validate_jiku, validate_markdown_jiku,
};
use std::fs;
use std::path::PathBuf;

fn repo_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("native")
        .parent()
        .expect("repo root")
        .to_path_buf()
}

#[test]
fn validates_all_repository_jiku_and_markdown_examples() {
    let examples = repo_root().join("examples");
    let mut checked_jiku = 0usize;
    let mut checked_md = 0usize;

    fn visit(dir: &PathBuf, checked_jiku: &mut usize, checked_md: &mut usize) {
        for entry in fs::read_dir(dir).expect("read dir") {
            let entry = entry.expect("entry");
            let path = entry.path();
            if path.is_dir() {
                visit(&path, checked_jiku, checked_md);
            } else if path.extension().and_then(|e| e.to_str()) == Some("jiku") {
                let src = fs::read_to_string(&path).expect("read jiku");
                let res = validate_jiku(&src, false);
                assert!(
                    res.valid,
                    "{} failed validation: {:?}",
                    path.display(),
                    res.diagnostics
                );
                *checked_jiku += 1;
            } else if path.file_name().and_then(|n| n.to_str()) == Some("order-spec.md") {
                let src = fs::read_to_string(&path).expect("read md");
                let res = validate_markdown_jiku(&src, path.to_str(), false);
                assert!(
                    res.valid,
                    "{} failed markdown validation: {:?}",
                    path.display(),
                    res.diagnostics
                );
                *checked_md += 1;
            }
        }
    }

    visit(&examples, &mut checked_jiku, &mut checked_md);
    assert!(checked_jiku >= 7, "expected >= 7 .jiku examples, got {checked_jiku}");
    assert_eq!(checked_md, 1, "expected order-spec.md checked");
}

#[test]
fn interval_decision_table_detects_overlaps_and_gaps() {
    let overlapping = r#"[spec DT-1] "Tiered pricing"
version = 1

[[decision_table #price]] "Discount"
hit_policy = unique
condition_domains."Amount" = ["0", "50", "100", "200"]
| "Amount" => "Rate" |
| --- => --- |
| 0..100 => "5%" |
| >= 100 => "10%" |
"#;
    let res = validate_jiku(overlapping, false);
    assert!(res.valid);
    assert!(
        res.warnings
            .iter()
            .any(|w| w.rule == "decision_table_conflict" && w.target_id.as_deref() == Some("1-2")),
        "expected conflict at boundary 100, got: {:?}",
        res.warnings
    );

    let disjoint = r#"[spec DT-2] "Tiered pricing disjoint"
version = 1

[[decision_table #price]] "Discount"
hit_policy = unique
condition_domains."Amount" = ["0", "50", "100", "200"]
| "Amount" => "Rate" |
| --- => --- |
| 0..<100 => "5%" |
| >= 100 => "10%" |
"#;
    let ok = validate_jiku(disjoint, false);
    assert!(ok.valid);
    assert!(
        !ok.warnings.iter().any(|w| w.rule == "decision_table_conflict"),
        "unexpected conflict: {:?}",
        ok.warnings
    );
    assert!(
        !ok.warnings.iter().any(|w| w.rule == "decision_table_gap"),
        "unexpected gap: {:?}",
        ok.warnings
    );
}

#[test]
fn state_machine_bfs_handles_set_flags_sync_deadlocks_and_invariants() {
    let src = r#"[spec SM-1] "Order & Payment"
version = 1

[[state_transitions #order]] "Lifecycle"
mode = multi

[flag #fraud_checked] "Fraud Checked" { default = false }

[axis #order] "Order"
initial = draft
terminal = [completed, cancelled]
draft -> pending : "submit" { set_flags.fraud_checked = true }
pending -> completed : "complete" { sync = "finalize", requires.flags.fraud_checked = true }
pending -> orphan_deadlock : "stall"

[axis #payment] "Payment"
initial = unpaid
terminal = [paid]
unpaid -> paid : "capture" { sync = "finalize" }

[invariant #no_complete_without_fraud] "Cannot complete without fraud check"
forbid.axes.order = [completed]
forbid.flags.fraud_checked = false
"#;
    let res = validate_jiku(src, false);
    assert!(res.valid, "diagnostics: {:?}", res.diagnostics);
    assert!(
        res.warnings
            .iter()
            .any(|w| w.rule == "state_deadlock" && w.target_id.as_deref() == Some("orphan_deadlock")),
        "expected deadlock on orphan_deadlock, got {:?}",
        res.warnings
    );
    assert!(
        !res.warnings
            .iter()
            .any(|w| w.rule == "state_invariant_violation"),
        "invariant should hold because fraud_checked is set before finalize: {:?}",
        res.warnings
    );
    assert!(
        !res.warnings
            .iter()
            .any(|w| w.rule == "state_unreachable_transition"),
        "synchronized finalize transition should be reachable: {:?}",
        res.warnings
    );
}

#[test]
fn charts_follow_their_table_in_native_svg_and_preview() {
    let src = fs::read_to_string(repo_root().join("examples/charts.jiku")).unwrap();
    let svgs = render_svg(&src);
    let ids: Vec<_> = svgs.iter().map(|s| s.block_id.as_str()).collect();
    assert_eq!(ids, ["rates", "prices", "days", "share"]);
    assert!(svgs[1].svg.contains("1,750"));
    assert!(svgs[2].svg.contains("<polyline"));
    assert!(svgs[3].svg.contains("38.8%"));

    let broken = src.replacen("DELIVERY#rates", "DELIVERY#missing", 1);
    let validation = validate_jiku(&broken, false);
    assert!(validation.valid);
    let html = jiku_engine::render_preview_html(&validation.document.unwrap(), &validation.warnings);
    assert!(html.contains("表 spec://DELIVERY#missing"));
    assert!(html.contains("id=\"prices\""));
    assert!(html.contains("&quot;series&quot;"));
    assert!(html.contains("38.8%"));
}

#[test]
fn behavior_diff_svg_format_and_tbd_work_end_to_end() {
    let before = r#"[spec DIFF-1] "Order"
version = 1

[[state_transitions #st]] "States"
mode = single
initial = draft
terminal = [done]
draft -> review : "submit"
draft -> done : "close"
"#;
    let after = r#"[spec DIFF-1] "Order"
version = 1

[[state_transitions #st]] "States"
mode = single
initial = draft
terminal = [done]
draft -> review : "submit"
review -> done : "approve"
draft -> done : "close"
"#;
    let diff = diff_jiku(before, after);
    assert!(diff.has_changes);
    assert_eq!(diff.state_machines.len(), 1);
    assert_eq!(diff.state_machines[0].resolved_deadlocks, vec!["review"]);

    let svgs = render_svg(after);
    assert_eq!(svgs.len(), 1);
    assert!(svgs[0].svg.contains("<svg "));
    assert!(svgs[0].svg.contains("review"));

    let formatted = format_jiku(after).expect("format ok");
    assert!(formatted.contains("review -> done : \"approve\""));

    let draft = r#"[spec TBD-1] "Draft"
version = 1

[[decision_table #dt]] "Rules"
description = ? "confirm with finance"
| "Tier" => "Fee" |
| --- => --- |
| "pro" => "0" |
"#;
    let tbds = list_tbd(draft);
    assert_eq!(tbds.len(), 1);
    assert_eq!(tbds[0].note.as_deref(), Some("confirm with finance"));
}

#[test]
fn markdown_embedded_error_remaps_line_numbers() {
    let md = "# Spec Doc\n\nIntro line.\n\n```jiku\n[[state_transitions #st]] \"States\"\nmode = single\ndraft -> done\n```\n";
    let res = validate_markdown_jiku(md, Some("order.md"), false);
    assert!(!res.valid);
    let err = res
        .diagnostics
        .iter()
        .find(|d| d.code == "JIKU_STATE_EDGE_EVENT")
        .expect("expected JIKU_STATE_EDGE_EVENT");
    assert_eq!(err.span.as_ref().map(|s| s.start.line), Some(8));
}

#[test]
fn logic_decision_state_and_json_schema_ssot_invariants() {
    use jiku_engine::json_schema::validate_json_schema_example;
    use jiku_engine::logic::{
        decision::detect_decision_table_conflicts_full,
        state_machine::analyze_state_machine_full,
        InputDecisionTableBlock, InputStateTransitionsBlock,
    };
    use serde_json::json;

    // 1. hit_policy = unique with wildcard '*' vs concrete atom detects conflict
    let unique_dt: InputDecisionTableBlock = serde_json::from_value(json!({
        "type": "decision_table",
        "id": "dt1",
        "title": "Shipping",
        "hit_policy": "unique",
        "conditions": ["Tier"],
        "outcomes": ["Fee"],
        "rules": [
            { "values": ["*"], "outcomes": ["0"] },
            { "values": ["pro"], "outcomes": ["5"] }
        ]
    }))
    .expect("unique dt");
    let unique_conflicts = detect_decision_table_conflicts_full(&unique_dt);
    assert_eq!(unique_conflicts.len(), 1);
    assert_eq!(unique_conflicts[0].witness, vec!["pro"]);

    // 2. hit_policy = any with identical outcomes has zero conflicts
    let any_dt: InputDecisionTableBlock = serde_json::from_value(json!({
        "type": "decision_table",
        "id": "dt2",
        "title": "Shipping Any",
        "hit_policy": "any",
        "conditions": ["Tier"],
        "outcomes": ["Fee"],
        "rules": [
            { "values": ["*"], "outcomes": ["0"] },
            { "values": ["pro"], "outcomes": ["0"] }
        ]
    }))
    .expect("any dt");
    assert!(detect_decision_table_conflicts_full(&any_dt).is_empty());

    // 3. creation_transitions start BFS from pre-creation null and requires.axes blocks unreachable edges
    let sm_block: InputStateTransitionsBlock = serde_json::from_value(json!({
        "type": "state_transitions",
        "id": "sm1",
        "title": "Order & Invoice",
        "mode": "multi",
        "axes": [
            {
                "id": "order",
                "title": "Order",
                "initial": "draft",
                "terminal": ["paid"],
                "transitions": [
                    {
                        "from": "draft",
                        "to": "paid",
                        "event": "pay",
                        "requires": { "axes": { "invoice": ["never_state"] } }
                    }
                ]
            },
            {
                "id": "invoice",
                "title": "Invoice",
                "initial": "issued",
                "terminal": ["issued"],
                "creation_transitions": [
                    { "to": "issued", "event": "create_invoice" }
                ],
                "transitions": []
            }
        ]
    }))
    .expect("sm block");
    let analysis = analyze_state_machine_full(&sm_block, &Default::default());
    assert!(
        !analysis
            .unreachable_transitions
            .iter()
            .any(|t| t.event == "create_invoice"),
        "expected creation_transition to be reachable from pre-creation null state"
    );
    assert!(
        analysis
            .unreachable_transitions
            .iter()
            .any(|t| t.event == "pay"),
        "expected requires.axes to block 'pay' transition"
    );

    // 4. JSON Schema type check catches mismatch
    let errs = validate_json_schema_example(&json!({ "type": "number" }), &json!("bad"), "$");
    assert!(!errs.is_empty());
}


#[test]
fn markdown_behavior_uses_fenced_rules_and_ignores_prose() {
    let before = include_str!("../../../examples/review/approved/shipping.md");
    let after = include_str!("../../../examples/review/proposed/shipping.md");
    let diff = diff_jiku(before, after);
    assert_eq!(diff.decision_tables.len(), 1);
    let table = &diff.decision_tables[0];
    assert!(table.comparable);
    assert!(table.changed_domain_inputs.contains(&vec!["free".to_string(), "55".to_string()]));
    assert!(!diff_jiku(before, &format!("# New heading\n\n{before}\nExtra prose.")).has_changes);
}

#[test]
fn markdown_comparison_merges_fences_but_ignores_other_languages() {
    let rules = "```jiku\n[[permission_matrix #orders]] \"Orders\"\n[role #buyer] \"Buyer\"\n[action] \"View\"\npermissions.buyer = allow\n```";
    let first = include_str!("../../../examples/review/approved/shipping.md");
    let before = format!("{first}\n\n```text\nnot Jiku\n```\n\n{rules}\n");
    let after = before.replace("= allow", "= deny");
    let result = diff_jiku(&before, &after);
    assert_eq!(result.permission_matrices.len(), 1);
    assert!(result.decision_tables.is_empty());
}

#[test]
fn review_protects_the_old_predicate_and_respects_schema_direction() {
    let approved = include_str!("../../../examples/review/approved/payment.md");
    let proposed = include_str!("../../../examples/review/proposed/payment.md");
    let report = diff_jiku(approved, proposed).review;
    assert_eq!(report.impact, "breaking");
    assert!(report.approvals.iter().any(|s| s == "invariant_removed"));
    assert!(report.findings.iter().any(|f| f.reason == "baseline_invariant_violated"
        && f.example.contains("confirm → ship")));
    let api = include_str!("../../../examples/spec-catalog/API-001.jiku");
    for changed in [
        api.replacen("minimum = 1", "minimum = 2", 1),
        api.replace("\"id\", \"status\", \"version\"", "\"id\", \"version\""),
    ] {
        let r = diff_jiku(api, &changed).review;
        assert!(r.findings.iter().any(|f| f.reason == "api_schema_incompatible"), "{r:?}");
        assert_eq!(r.impact, "breaking");
    }
    assert_eq!(diff_jiku(api, &api.replacen("minimum = 1", "minimum = 0", 1)).review.impact, "impact");
}

#[test]
fn approval_survives_replacement_and_condition_edits() {
    let approved = include_str!("../../../examples/review/approved/payment.md");
    let proposed = include_str!("../../../examples/review/proposed/payment.md").replace("#lifecycle", "#next");
    let report = diff_jiku(approved, &proposed).review;
    assert!(report.approvals.iter().any(|s| s == "invariant_removed"));
    assert!(!report.complete);
    let roles = include_str!("../../../examples/spec-catalog/RULE-001.jiku");
    let replacement = roles.replace("#rbac", "#fresh").replace("applicant = deny", "applicant = allow");
    let r = diff_jiku(roles, &replacement).review;
    assert!(r.approvals.iter().any(|s| s == "permission_grant_added"));
    assert!(r.findings.iter().any(|f| f.reason == "permission_grant_removed"));
    assert!(r.findings.iter().any(|f| f.reason == "permission_condition_changed"
        && f.side == "before" && f.example.ends_with("→ —")));
    let r = diff_jiku(roles, &roles.replace("申請者本人以外かつ", "")).review;
    assert_eq!(r.approvals, ["permission_condition_changed"]);
}

#[test]
fn decision_tables_reject_shifted_cells_and_track_tbd_before_chart_export() {
    let source = r#"[spec SAMPLE] "Weights"
version = 1

[[decision_table #t]] "Weights"
| "Item" | "Weight" => |
| --- | --- => |
| "A" | "5" => "ok" |

[[x-chart #c]] "Weight"
type = bar
source = &#t
series = ["Weight"]
"#;
    let charts = render_svg(source);
    assert_eq!(charts.len(), 2);
    assert!(charts[1].svg.contains("A: Weight 5."));
    assert!(format_jiku(source).unwrap().contains("| --- | --- => --- |"));
    for (from, to, code) in [
        ("| \"5\" =>", "=> \"5\" |", "JIKU_SCHEMA_INVALID"),
        ("| --- | --- =>", "| --- =>", "JIKU_DECISION_SEP_MISMATCH"),
        ("\"Weight\" => |", "\"Weight\" => ? |", "JIKU_UNRESOLVED_TBD"),
        ("\"Item\"", "? \"name\"", "JIKU_UNRESOLVED_TBD"),
        ("\"ok\"", "{ amount = ? }", "JIKU_UNRESOLVED_TBD"),
        ("\"ok\"", "[?]", "JIKU_UNRESOLVED_TBD"),
    ] {
        let input = source.replace(from, to);
        let checked = validate_jiku(&input, false);
        assert!(!checked.valid, "{input}");
        assert!(checked.diagnostics.iter().any(|d| d.code == code), "{input}");
        if code == "JIKU_UNRESOLVED_TBD" {
            assert_eq!(checked.tbd_items.len(), 1);
            assert_eq!(validate_jiku(&input, true).tbd_items.len(), 1);
        }
        assert!(format_jiku(&input).is_err());
        assert!(render_svg(&input).is_empty());
    }
}

#[test]
fn extension_json_and_markdown_keys_are_canonical() {
    for (filename, key) in [
        ("word.md", "word"),
        ("docs/01_checkout.markdown", "S-01_checkout"),
        ("docs/a..B.md", "a-B"),
        (r"docs\Mixed-Case.MD", "Mixed-Case"),
        ("仕様.md", "DOC-a808f5dc"),
        ("---.md", "SPEC-DOC"),
    ] {
        assert_eq!(jiku_engine::derive_spec_key(Some(filename)), key);
    }
    let input = "[spec EX] \"Page\"\n\n[[x-note #n]] \"Note\"\nmeta.y = &#t\nmeta.x = 2\n\n[[x-note #t]] \"Empty\"\n";
    let once = format_jiku(input).unwrap();
    assert!(once.contains("version = 1"));
    assert!(once.contains("meta = {\n  y = \"spec://EX#t\",\n  x = 2,\n}"));
    assert_eq!(format_jiku(&once).unwrap(), once);
    let doc = serde_json::to_value(validate_jiku(input, false).document.unwrap()).unwrap();
    assert!(doc["blocks"][1].get("properties").is_none());
    assert!(doc["blocks"][1].get("sections").is_none());
}
