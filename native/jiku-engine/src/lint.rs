//! Pure Rust Layer 3 design-quality linter (all 12 Jiku v2 lint rules) with
//! native bilingual diagnostics (`Locale::En` and `Locale::Ja`).

use crate::intervals::{detect_decision_table_conflicts, evaluate_decision_table};
use crate::model::{DecisionTableBlock, SpecBlock, SpecDocument};
use crate::state_machine::analyze_state_machine;
use serde::{Deserialize, Serialize};
use serde_json::Value as JsonValue;
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Locale {
    #[default]
    En,
    Ja,
}

impl Locale {
    pub fn parse(raw: &str) -> Self {
        let lower = raw.trim().to_ascii_lowercase();
        if lower == "ja" || lower.starts_with("ja-") || lower.starts_with("ja_") {
            Locale::Ja
        } else {
            Locale::En
        }
    }

    pub fn is_ja(self) -> bool {
        matches!(self, Locale::Ja)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LintWarning {
    pub rule: String,
    pub block_id: String,
    pub block_title: String,
    pub block_type: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub code_point: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub index: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub count: Option<usize>,
    pub message: String,
}

fn push_warn(
    out: &mut Vec<LintWarning>,
    block: &SpecBlock,
    rule: &str,
    target_id: Option<String>,
    message: String,
) {
    out.push(LintWarning {
        rule: rule.to_string(),
        block_id: block.id().to_string(),
        block_title: block.title().to_string(),
        block_type: block.block_type().to_string(),
        target_id,
        code_point: None,
        path: None,
        index: None,
        count: None,
        message,
    });
}

fn is_forbidden_invisible(ch: char) -> bool {
    let cp = ch as u32;
    cp == 0xFEFF
        || cp == 0x200B
        || cp == 0x2060
        || cp == 0x00AD
        || (0x202A..=0x202E).contains(&cp)
        || (0x2066..=0x2069).contains(&cp)
}

fn check_invisible_strings(
    all_strings: &[(String, String, String, String)],
    doc: &SpecDocument,
    locale: Locale,
    out: &mut Vec<LintWarning>,
) {
    let title_by_id: HashMap<&str, &str> = doc.blocks.iter().map(|b| (b.id(), b.title())).collect();
    for (block_id, block_type, path, text) in all_strings {
        let mut hits: HashMap<u32, (usize, usize)> = HashMap::new();
        let mut utf16_idx = 0usize;
        for ch in text.chars() {
            if is_forbidden_invisible(ch) {
                let cp = ch as u32;
                hits.entry(cp)
                    .and_modify(|(_, count)| *count += 1)
                    .or_insert((utf16_idx, 1));
            }
            utf16_idx += ch.len_utf16();
        }
        for (cp, (first_idx, count)) in hits {
            let code_point = format!("U+{cp:04X}");
            let message = if locale.is_ja() {
                format!(
                    "ブロック (#{block_id}) の {path} に不可視文字 {code_point} が {count} 箇所含まれています。"
                )
            } else {
                format!(
                    "Block #{block_id} field '{path}' contains {count} occurrence(s) of invisible character {code_point}."
                )
            };
            out.push(LintWarning {
                rule: "invisible_character".to_string(),
                block_id: block_id.clone(),
                block_title: title_by_id.get(block_id.as_str()).copied().unwrap_or("").to_string(),
                block_type: block_type.clone(),
                target_id: None,
                code_point: Some(code_point),
                path: Some(path.clone()),
                index: Some(first_idx),
                count: Some(count),
                message,
            });
        }
    }
}

/// Delegates JSON Schema example validation to `crate::json_schema`.
fn validate_json_schema_example(
    schema: &JsonValue,
    example: &JsonValue,
    locale: Locale,
) -> Option<String> {
    crate::json_schema::validate_json_schema_example_with_locale(
        schema,
        example,
        "$",
        !locale.is_ja(),
    )
    .into_iter()
    .next()
}

fn resolve_same_page_decision_table<'a>(
    doc: &'a SpecDocument,
    uri: &str,
    tables: &HashMap<&str, &'a DecisionTableBlock>,
) -> Option<&'a DecisionTableBlock> {
    let rest = uri.strip_prefix("spec://")?;
    let (page, frag) = rest.split_once('#')?;
    if page.contains('?') || page != doc.spec_key {
        return None;
    }
    let block_id = frag.split('.').next()?;
    tables.get(block_id).copied()
}

pub fn collect_lint_warnings(
    doc: &SpecDocument,
    all_strings: &[(String, String, String, String)],
) -> Vec<LintWarning> {
    collect_lint_warnings_with_locale(doc, all_strings, Locale::En)
}

pub fn collect_lint_warnings_with_locale(
    doc: &SpecDocument,
    all_strings: &[(String, String, String, String)],
    locale: Locale,
) -> Vec<LintWarning> {
    let ja = locale.is_ja();
    let mut out = Vec::new();
    let mut decision_tables: HashMap<&str, &DecisionTableBlock> = HashMap::new();
    for blk in &doc.blocks {
        if let SpecBlock::DecisionTable(dt) = blk {
            decision_tables.insert(dt.id.as_str(), dt);
        }
    }

    for blk in &doc.blocks {
        match blk {
            SpecBlock::StateTransitions(st) => {
                let analysis = analyze_state_machine(st);
                for dl in analysis.deadlocks {
                    let msg = if ja {
                        format!(
                            "状態遷移「{}」(#{}) の状態「{dl}」は出口遷移がなく terminal にも登録されていません。",
                            st.title, st.id
                        )
                    } else {
                        format!(
                            "State '{dl}' in #{} has no outgoing transitions and is not declared terminal.",
                            st.id
                        )
                    };
                    push_warn(&mut out, blk, "state_deadlock", Some(dl), msg);
                }
                for cyc in analysis.cycles_without_terminal {
                    let msg = if ja {
                        format!(
                            "状態遷移「{}」(#{}) の状態「{cyc}」を含む循環は終端状態に到達できません。",
                            st.title, st.id
                        )
                    } else {
                        format!(
                            "Cycle containing '{cyc}' in #{} cannot reach any terminal state.",
                            st.id
                        )
                    };
                    push_warn(&mut out, blk, "state_cycle_without_terminal", Some(cyc), msg);
                }
                for unreach in analysis.unreachable_transitions {
                    let msg = if ja {
                        format!(
                            "状態遷移「{}」(#{}) の遷移「{unreach}」は初期状態から到達できません。",
                            st.title, st.id
                        )
                    } else {
                        format!(
                            "Transition '{unreach}' in #{} is unreachable from the initial state.",
                            st.id
                        )
                    };
                    push_warn(
                        &mut out,
                        blk,
                        "state_unreachable_transition",
                        Some(unreach),
                        msg,
                    );
                }
                for viol in analysis.invariant_violations {
                    let steps = viol.trace.len();
                    let msg = match viol.kind.as_str() {
                        "precedence" => {
                            if ja {
                                format!(
                                    "状態遷移「{}」(#{}) の先行条件不変条件 '#{}' が {steps} ステップで破られます。",
                                    st.title, st.id, viol.invariant_id
                                )
                            } else {
                                format!(
                                    "Precedence invariant '#{}' in #{} is violated in {steps} step(s).",
                                    viol.invariant_id, st.id
                                )
                            }
                        }
                        "eventually" => {
                            if ja {
                                format!(
                                    "状態遷移「{}」(#{}) の到達可能性不変条件 '#{}' が {steps} ステップ後の状態から満たせません。",
                                    st.title, st.id, viol.invariant_id
                                )
                            } else {
                                format!(
                                    "Eventually invariant '#{}' in #{} cannot reach its target after {steps} step(s).",
                                    viol.invariant_id, st.id
                                )
                            }
                        }
                        "irreversible" => {
                            if ja {
                                format!(
                                    "状態遷移「{}」(#{}) の不可逆不変条件 '#{}' が {steps} ステップで破られます。",
                                    st.title, st.id, viol.invariant_id
                                )
                            } else {
                                format!(
                                    "Irreversible invariant '#{}' in #{} is violated in {steps} step(s).",
                                    viol.invariant_id, st.id
                                )
                            }
                        }
                        _ => {
                            if ja {
                                format!(
                                    "状態遷移「{}」(#{}) の禁止不変条件 '#{}' に {steps} ステップで到達します。",
                                    st.title, st.id, viol.invariant_id
                                )
                            } else {
                                format!(
                                    "Forbidden invariant '#{}' in #{} is reachable in {steps} step(s).",
                                    viol.invariant_id, st.id
                                )
                            }
                        }
                    };
                    push_warn(
                        &mut out,
                        blk,
                        "state_invariant_violation",
                        Some(viol.invariant_id.clone()),
                        msg,
                    );
                }
                if analysis.truncated {
                    let msg = if ja {
                        format!(
                            "状態遷移「{}」(#{}) の状態空間探索が上限に達したため探索を打ち切りました。",
                            st.title, st.id
                        )
                    } else {
                        format!(
                            "State space exploration in #{} reached the symbolic exploration limit.",
                            st.id
                        )
                    };
                    push_warn(
                        &mut out,
                        blk,
                        "state_space_truncated",
                        Some("truncated".to_string()),
                        msg,
                    );
                }
            }
            SpecBlock::DecisionTable(dt) => {
                for conflict in detect_decision_table_conflicts(dt) {
                    let msg = if ja {
                        format!(
                            "判定表「{}」(#{}) のルール #{} と #{} が競合しています（hit_policy = {} 違反）。",
                            dt.title,
                            dt.id,
                            conflict.row_a + 1,
                            conflict.row_b + 1,
                            conflict.policy
                        )
                    } else {
                        format!(
                            "Decision table #{} ({}) has overlapping rules at rows #{} and #{}.",
                            dt.id,
                            conflict.policy,
                            conflict.row_a + 1,
                            conflict.row_b + 1
                        )
                    };
                    push_warn(
                        &mut out,
                        blk,
                        "decision_table_conflict",
                        Some(format!("{}-{}", conflict.row_a, conflict.row_b)),
                        msg,
                    );
                }
                let input_dt: crate::logic::InputDecisionTableBlock = dt.into();
                let sym = crate::logic::symbolic_decision::analyze_decision_table_symbolic(
                    &input_dt,
                    &Default::default(),
                );
                for sub in &sym.subsumed_rules {
                    let row = sub.rule_index + 1;
                    let msg = if ja {
                        if sub.subsumed_by.is_empty() {
                            format!(
                                "判定表「{}」(#{}) のルール #{row} は条件が空集合のため一度も一致しません。",
                                dt.title, dt.id
                            )
                        } else {
                            let by = sub
                                .subsumed_by
                                .iter()
                                .map(|i| format!("#{}", i + 1))
                                .collect::<Vec<_>>()
                                .join("・");
                            format!(
                                "判定表「{}」(#{}) のルール #{row} は先行ルール（{by}）に完全に包含されるため一度も採用されません。",
                                dt.title, dt.id
                            )
                        }
                    } else if sub.subsumed_by.is_empty() {
                        format!(
                            "Rule #{row} in #{} has an unsatisfiable condition and can never match.",
                            dt.id
                        )
                    } else {
                        let by = sub
                            .subsumed_by
                            .iter()
                            .map(|i| format!("#{}", i + 1))
                            .collect::<Vec<_>>()
                            .join(", ");
                        format!(
                            "Rule #{row} in #{} is completely subsumed by earlier rule(s) ({by}) and can never fire.",
                            dt.id
                        )
                    };
                    push_warn(
                        &mut out,
                        blk,
                        "decision_table_subsumed_rule",
                        Some(row.to_string()),
                        msg,
                    );
                }
                let all_domains_declared = !dt.conditions.is_empty()
                    && dt.conditions.iter().all(|col| {
                        dt.condition_domains
                            .get(col)
                            .is_some_and(|vals| !vals.is_empty())
                    });
                if all_domains_declared {
                    if !sym.checked && sym.domain_size > 0 {
                        let msg = if ja {
                            format!(
                                "判定表「{}」(#{}) の網羅性検査が記号分割上限に達しました（全 {} 通り）。",
                                dt.title, dt.id, sym.domain_size
                            )
                        } else {
                            format!(
                                "Decision table #{} completeness check exceeded the symbolic verification budget ({} combinations).",
                                dt.id, sym.domain_size
                            )
                        };
                        push_warn(
                            &mut out,
                            blk,
                            "decision_table_gap_truncated",
                            Some("gap_truncated".to_string()),
                            msg,
                        );
                    } else if sym.checked && sym.uncovered_count > 0 {
                        let sample = sym
                            .uncovered_regions
                            .first()
                            .map(|r| r.witness.join(" / "))
                            .unwrap_or_default();
                        let msg = if ja {
                            format!(
                                "判定表「{}」(#{}) の宣言済みドメインに {} 件の未定義組合せがあります（例: {sample}）。",
                                dt.title, dt.id, sym.uncovered_count
                            )
                        } else {
                            format!(
                                "Decision table #{} has {} uncovered domain combination(s) (e.g. {sample}).",
                                dt.id, sym.uncovered_count
                            )
                        };
                        push_warn(
                            &mut out,
                            blk,
                            "decision_table_gap",
                            Some("gap".to_string()),
                            msg,
                        );
                    }
                }
            }
            SpecBlock::AcceptanceCriteria(ac) => {
                for sc in &ac.scenarios {
                    for case in &sc.cases {
                        let target_ref = case
                            .requirement_ref
                            .as_deref()
                            .or(sc.ref_target.as_deref());
                        let Some(uri) = target_ref else { continue };
                        let Some(dt) =
                            resolve_same_page_decision_table(doc, uri, &decision_tables)
                        else {
                            continue;
                        };
                        let mut input_vec = Vec::with_capacity(dt.conditions.len());
                        let mut complete = true;
                        for col in &dt.conditions {
                            if let Some(val) = case.inputs.get(col) {
                                let s = val
                                    .as_str()
                                    .map(str::to_string)
                                    .unwrap_or_else(|| val.to_string());
                                input_vec.push(s);
                            } else {
                                complete = false;
                                break;
                            }
                        }
                        if !complete {
                            continue;
                        }
                        match evaluate_decision_table(dt, &input_vec) {
                            Ok(Some(outcomes)) => {
                                let joined = outcomes.join(", ");
                                if joined != case.expected
                                    && outcomes.first().map(String::as_str)
                                        != Some(case.expected.as_str())
                                {
                                    let msg = if ja {
                                        format!(
                                            "受入ケース #{} の期待値 '{}' が判定表 #{} の結果 '{}' と一致しません。",
                                            case.id, case.expected, dt.id, joined
                                        )
                                    } else {
                                        format!(
                                            "Acceptance case #{} expected '{}' but decision table #{} produced '{}'.",
                                            case.id, case.expected, dt.id, joined
                                        )
                                    };
                                    push_warn(
                                        &mut out,
                                        blk,
                                        "acceptance_case_mismatch",
                                        Some(case.id.clone()),
                                        msg,
                                    );
                                }
                            }
                            Ok(None) => {
                                let msg = if ja {
                                    format!(
                                        "受入ケース #{} の入力が判定表 #{} のどのルールにも一致しません。",
                                        case.id, dt.id
                                    )
                                } else {
                                    format!(
                                        "Acceptance case #{} inputs matched no rule in decision table #{}.",
                                        case.id, dt.id
                                    )
                                };
                                push_warn(
                                    &mut out,
                                    blk,
                                    "acceptance_case_mismatch",
                                    Some(case.id.clone()),
                                    msg,
                                );
                            }
                            Err(err) => {
                                let msg = if ja {
                                    format!(
                                        "受入ケース #{} の評価で判定表 #{} のルール競合が発生しました: {err}",
                                        case.id, dt.id
                                    )
                                } else {
                                    format!(
                                        "Acceptance case #{} hit conflict in decision table #{}: {err}.",
                                        case.id, dt.id
                                    )
                                };
                                push_warn(
                                    &mut out,
                                    blk,
                                    "acceptance_case_mismatch",
                                    Some(case.id.clone()),
                                    msg,
                                );
                            }
                        }
                    }
                }
            }
            SpecBlock::ApiOperation(api) => {
                for (media, payload) in &api.request_body {
                    if let (Some(schema), Some(example)) = (&payload.schema, &payload.example) {
                        if let Some(err) = validate_json_schema_example(schema, example, locale) {
                            let msg = if ja {
                                format!(
                                    "API 操作「{}」(#{}) のリクエスト例（{media}）がスキーマに適合しません: {err}",
                                    api.title, api.id
                                )
                            } else {
                                format!(
                                    "API #{} request_body ({media}) example violates schema: {err}",
                                    api.id
                                )
                            };
                            push_warn(
                                &mut out,
                                blk,
                                "api_example_invalid",
                                Some(format!("request_body:{media}")),
                                msg,
                            );
                        }
                    }
                }
                for (status, media_map) in &api.responses {
                    for (media, payload) in media_map {
                        if let (Some(schema), Some(example)) = (&payload.schema, &payload.example) {
                            if let Some(err) =
                                validate_json_schema_example(schema, example, locale)
                            {
                                let msg = if ja {
                                    format!(
                                        "API 操作「{}」(#{}) の応答 {status} 例（{media}）がスキーマに適合しません: {err}",
                                        api.title, api.id
                                    )
                                } else {
                                    format!(
                                        "API #{} response {status} ({media}) example violates schema: {err}",
                                        api.id
                                    )
                                };
                                push_warn(
                                    &mut out,
                                    blk,
                                    "api_example_invalid",
                                    Some(format!("response:{status}:{media}")),
                                    msg,
                                );
                            }
                        }
                    }
                }
            }
            SpecBlock::DataModel(dm) => {
                if dm.mode == "physical" && !dm.groups.is_empty() {
                    let used: HashSet<&str> = dm
                        .tables
                        .iter()
                        .filter_map(|t| t.group.as_deref())
                        .collect();
                    for g in &dm.groups {
                        if !used.contains(g.id.as_str()) {
                            let msg = if ja {
                                format!(
                                    "データモデル「{}」(#{}) のグループ '#{}' はどのテーブルからも参照されていません。",
                                    dm.title, dm.id, g.id
                                )
                            } else {
                                format!(
                                    "Group '#{}' in data_model #{} is not referenced by any table.",
                                    g.id, dm.id
                                )
                            };
                            push_warn(&mut out, blk, "unused_group", Some(g.id.clone()), msg);
                        }
                    }
                }
            }
            SpecBlock::PermissionMatrix(_) | SpecBlock::Extension(_) => {}
        }
    }

    // Cross-block formal verification (state_transitions × decision_table / permission_matrix / data_model)
    let cross_report = crate::logic::cross_block::verify_cross_block_native(doc);
    let block_by_id: HashMap<&str, &SpecBlock> =
        doc.blocks.iter().map(|b| (b.id(), b)).collect();
    for finding in cross_report.findings {
        if let Some(blk) = block_by_id.get(finding.block_id.as_str()) {
            let msg = if ja { finding.detail_ja } else { finding.detail };
            push_warn(
                &mut out,
                blk,
                &finding.rule,
                Some(finding.target_id),
                msg,
            );
        }
    }

    check_invisible_strings(all_strings, doc, locale, &mut out);
    out
}
