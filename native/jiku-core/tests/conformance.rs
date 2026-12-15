use jiku_core::{
    SemanticDiff, diff_jiku_ast, format_jiku_core, format_jiku_diff_summary, parse_jiku_core,
};
use serde::Deserialize;
use serde_json::{Map, Value as JsonValue, json};
use std::fs;
use std::path::{Path, PathBuf};

fn repo_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .to_path_buf()
}

fn load_fixture<T: for<'de> Deserialize<'de>>(relative: &str) -> T {
    let path = repo_root().join("spec/conformance/core").join(relative);
    let raw = fs::read_to_string(&path)
        .unwrap_or_else(|e| panic!("failed to read {}: {e}", path.display()));
    serde_json::from_str(&raw).unwrap_or_else(|e| panic!("failed to parse {}: {e}", path.display()))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ValidSuite {
    spec_version: String,
    layer: String,
    cases: Vec<ValidCase>,
}

#[derive(Deserialize)]
struct ValidCase {
    id: String,
    input: String,
    canonical: String,
    expected: JsonValue,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct InvalidSuite {
    spec_version: String,
    layer: String,
    cases: Vec<InvalidCase>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct InvalidCase {
    id: String,
    input: String,
    expected_diagnostics: Vec<ExpectedDiag>,
}

#[derive(Deserialize)]
struct ExpectedDiag {
    code: String,
    line: usize,
    col: usize,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DiffSuite {
    spec_version: String,
    layer: String,
    cases: Vec<DiffCase>,
}

#[derive(Deserialize)]
struct DiffCase {
    id: String,
    before: String,
    after: String,
    expected: JsonValue,
}

fn semantic_diff_to_json(diff: &SemanticDiff) -> JsonValue {
    let block_changes: Vec<JsonValue> = diff
        .block_changes
        .iter()
        .map(|b| {
            let mut obj = Map::new();
            obj.insert("id".to_owned(), json!(b.id));
            obj.insert("type".to_owned(), json!(b.block_type));
            obj.insert("action".to_owned(), json!(b.action.as_str()));
            if let Some(r) = &b.renamed {
                obj.insert("renamed".to_owned(), json!({ "from": r.from, "to": r.to }));
            }
            if let Some(tc) = &b.type_changed {
                obj.insert(
                    "typeChanged".to_owned(),
                    json!({ "from": tc.from, "to": tc.to }),
                );
            }
            if let Some(m) = &b.moved {
                obj.insert(
                    "moved".to_owned(),
                    json!({ "fromIndex": m.from_index, "toIndex": m.to_index }),
                );
            }
            obj.insert("statementChanges".to_owned(), json!(b.statement_changes));
            let sections: Vec<JsonValue> = b
                .section_changes
                .iter()
                .map(|s| {
                    let mut sobj = Map::new();
                    sobj.insert("key".to_owned(), json!(s.key));
                    sobj.insert("action".to_owned(), json!(s.action.as_str()));
                    if let Some(ft) = &s.from_title {
                        sobj.insert("fromTitle".to_owned(), json!(ft));
                    }
                    if let Some(tt) = &s.to_title {
                        sobj.insert("toTitle".to_owned(), json!(tt));
                    }
                    if let Some(m) = &s.moved {
                        sobj.insert(
                            "moved".to_owned(),
                            json!({ "fromIndex": m.from_index, "toIndex": m.to_index }),
                        );
                    }
                    sobj.insert("statementChanges".to_owned(), json!(s.statement_changes));
                    JsonValue::Object(sobj)
                })
                .collect();
            obj.insert("sectionChanges".to_owned(), JsonValue::Array(sections));
            JsonValue::Object(obj)
        })
        .collect();

    let tbd_changes: Vec<JsonValue> = diff
        .tbd_changes
        .iter()
        .map(|t| {
            let mut obj = Map::new();
            obj.insert("path".to_owned(), json!(t.path));
            obj.insert("action".to_owned(), json!(t.action.as_str()));
            if let Some(fn_) = &t.from_note {
                obj.insert("fromNote".to_owned(), json!(fn_));
            }
            if let Some(tn) = &t.to_note {
                obj.insert("toNote".to_owned(), json!(tn));
            }
            if let Some(rv) = &t.resolved_value {
                obj.insert("resolvedValue".to_owned(), json!(rv));
            }
            JsonValue::Object(obj)
        })
        .collect();

    json!({
        "headerChanged": diff.header_changed,
        "headerChanges": diff.header_changes,
        "blockOrderChanged": diff.block_order_changed,
        "blockChanges": block_changes,
        "tbdChanges": tbd_changes,
        "impactedRefs": diff.impacted_refs,
    })
}

#[test]
fn conformance_core_valid() {
    let suite: ValidSuite = load_fixture("valid.json");
    assert_eq!(suite.spec_version, "1.0");
    assert_eq!(suite.layer, "L1-core");
    assert!(suite.cases.len() >= 10);

    for case in &suite.cases {
        let parsed = parse_jiku_core(&case.input);
        assert!(
            parsed.diagnostics.is_empty(),
            "[{}] unexpected diagnostics: {:?}",
            case.id,
            parsed.diagnostics
        );

        let actual_header = match &parsed.ast.header {
            None => JsonValue::Null,
            Some(h) => json!({ "specKey": h.spec_key, "title": h.title }),
        };
        let actual_props: Vec<String> = parsed
            .ast
            .properties
            .iter()
            .map(|p| p.key.join("."))
            .collect();
        let actual_blocks: Vec<JsonValue> = parsed
            .ast
            .blocks
            .iter()
            .map(|b| {
                let sections: Vec<JsonValue> = b
                    .sections
                    .iter()
                    .map(|sec| {
                        let mut m = Map::new();
                        if let Some(k) = &sec.kind {
                            m.insert("kind".to_owned(), json!(k));
                        }
                        if let Some(id) = &sec.id {
                            m.insert("id".to_owned(), json!(id));
                        }
                        if let Some(key) = &sec.key {
                            m.insert("key".to_owned(), json!(key));
                        }
                        if let Some(title) = &sec.title {
                            m.insert("title".to_owned(), json!(title));
                        }
                        let kinds: Vec<&str> =
                            sec.statements.iter().map(|s| s.kind_name()).collect();
                        m.insert("statementKinds".to_owned(), json!(kinds));
                        JsonValue::Object(m)
                    })
                    .collect();
                json!({
                    "type": b.block_type,
                    "id": b.id,
                    "title": b.title,
                    "statementKinds": b.statements.iter().map(|s| s.kind_name()).collect::<Vec<_>>(),
                    "sections": sections,
                })
            })
            .collect();
        let actual = json!({
            "header": actual_header,
            "propertyKeys": actual_props,
            "blocks": actual_blocks,
        });
        assert_eq!(actual, case.expected, "[{}] AST mismatch", case.id);

        // Canonical format matches golden string and is strictly idempotent.
        let formatted = format_jiku_core(&parsed.ast);
        assert_eq!(formatted, case.canonical, "[{}] canonical format mismatch", case.id);

        let reparsed = parse_jiku_core(&formatted);
        assert!(
            reparsed.diagnostics.is_empty(),
            "[{}] reparsed diagnostics: {:?}",
            case.id,
            reparsed.diagnostics
        );
        assert_eq!(
            format_jiku_core(&reparsed.ast),
            case.canonical,
            "[{}] formatter not idempotent",
            case.id
        );
    }
}

#[test]
fn conformance_core_invalid() {
    let suite: InvalidSuite = load_fixture("invalid.json");
    assert_eq!(suite.spec_version, "1.0");
    assert_eq!(suite.layer, "L1-core");
    assert!(suite.cases.len() >= 18);

    for case in &suite.cases {
        let parsed = parse_jiku_core(&case.input);
        assert!(
            parsed.diagnostics.len() >= case.expected_diagnostics.len(),
            "[{}] expected >= {} diagnostics, got {:?}",
            case.id,
            case.expected_diagnostics.len(),
            parsed.diagnostics
        );
        for exp in &case.expected_diagnostics {
            let matched = parsed.diagnostics.iter().any(|d| {
                d.code == exp.code
                    && d.span.is_some_and(|s| s.start.line == exp.line && s.start.col == exp.col)
            });
            assert!(
                matched,
                "[{}] expected {} at {}:{}, got {:?}",
                case.id,
                exp.code,
                exp.line,
                exp.col,
                parsed
                    .diagnostics
                    .iter()
                    .map(|d| (
                        d.code.as_str(),
                        d.span.map(|s| (s.start.line, s.start.col))
                    ))
                    .collect::<Vec<_>>()
            );
        }
    }
}

#[test]
fn conformance_core_diff() {
    let suite: DiffSuite = load_fixture("diff.json");
    assert_eq!(suite.spec_version, "1.0");
    assert_eq!(suite.layer, "L1-core");

    for case in &suite.cases {
        let before = parse_jiku_core(&case.before);
        let after = parse_jiku_core(&case.after);
        assert!(
            before.diagnostics.is_empty(),
            "[{}] before diagnostics: {:?}",
            case.id,
            before.diagnostics
        );
        assert!(
            after.diagnostics.is_empty(),
            "[{}] after diagnostics: {:?}",
            case.id,
            after.diagnostics
        );
        let diff = diff_jiku_ast(&before.ast, &after.ast);
        let actual = semantic_diff_to_json(&diff);
        assert_eq!(actual, case.expected, "[{}] diff mismatch", case.id);
        let _summary = format_jiku_diff_summary(&diff);
    }
}

#[test]
fn parses_and_roundtrips_all_repository_examples() {
    fn visit(dir: &Path, count: &mut usize) {
        for entry in fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                visit(&path, count);
            } else if path.extension().and_then(|e| e.to_str()) == Some("jiku") {
                *count += 1;
                let source = fs::read_to_string(&path).unwrap();
                let parsed = parse_jiku_core(&source);
                assert!(
                    parsed.diagnostics.is_empty(),
                    "{} had L1 diagnostics: {:?}",
                    path.display(),
                    parsed.diagnostics
                );
                let formatted = format_jiku_core(&parsed.ast);
                let reparsed = parse_jiku_core(&formatted);
                assert!(
                    reparsed.diagnostics.is_empty(),
                    "{} reparsed diagnostics: {:?}",
                    path.display(),
                    reparsed.diagnostics
                );
                assert_eq!(
                    format_jiku_core(&reparsed.ast),
                    formatted,
                    "{} canonical format not idempotent",
                    path.display()
                );
            }
        }
    }
    let mut count = 0usize;
    visit(&repo_root().join("examples"), &mut count);
    assert!(count >= 15, "expected >= 15 example .jiku files, found {count}");
}
