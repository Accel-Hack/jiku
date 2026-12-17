use serde_json::{json, Value};
use std::process::Command;

#[test]
fn diff_reports_shipping_inputs_from_markdown() {
    let output = Command::new(env!("CARGO_BIN_EXE_jiku"))
        .args([
            "diff",
            "../examples/review/approved/shipping.md",
            "../examples/review/proposed/shipping.md",
            "--format",
            "json",
        ])
        .output()
        .unwrap();
    assert!(output.status.success(), "{:?}", output.stderr);
    let diff: Value = serde_json::from_slice(&output.stdout).unwrap();
    let table = &diff["decision_tables"][0];
    assert_eq!(table["block_id"], "shipping");
    assert_eq!(table["comparable"], true);
    assert!(table["changed_domain_inputs"].as_array().unwrap().contains(&json!(["free", "55"])));
}

#[test]
fn demo_is_self_contained_and_localized() {
    for (locale,label) in [("en","Review"), ("ja","判定")] {
        let out=Command::new(env!("CARGO_BIN_EXE_jiku"))
            .args(["demo","--locale",locale]).output().unwrap();
        assert!(out.status.success());
        let report = String::from_utf8(out.stdout).unwrap();
        assert!(report.contains(label));
        assert!(report.contains("total=55 · free → $5"));
        assert!(report.contains("baseline_invariant_violated · no_unpaid_ship · confirm → ship"));
    }
}
