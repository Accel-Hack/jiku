//! Layer 4 only. Resolve x-chart against the complete, already lowered page.
//! No additional validation, reference edges or derived data in SpecDocument.
mod draw;

use crate::Locale;
use crate::model::{DecisionTableBlock, ExtensionBlock, SpecBlock, SpecDocument};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ChartOutput {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub svg: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Clone, Copy, Deserialize, Default)]
#[serde(default)]
pub struct Options {
    pub dark: bool,
    pub locale: Locale,
}

impl Options {
    fn text(self, en: &str, ja: &str) -> String {
        if self.locale.is_ja() { ja } else { en }.into()
    }
}

#[derive(Deserialize)]
struct Table {
    columns: Vec<String>,
    rows: Vec<Vec<Value>>,
    #[serde(default)]
    unit: String,
}

impl From<&DecisionTableBlock> for Table {
    fn from(block: &DecisionTableBlock) -> Self {
        let mut columns = block.conditions.clone();
        columns.extend(block.outcome_columns.iter().cloned());
        let rows = block
            .rules
            .iter()
            .map(|rule| {
                let mut row = rule
                    .values
                    .iter()
                    .map(|v| serde_json::json!(v))
                    .collect::<Vec<_>>();
                // A single unnamed outcome is valid but cannot be selected
                // by name. Do not append it to the named column projection.
                if !block.outcome_columns.is_empty() {
                    row.extend(rule.outcomes.iter().cloned().map(Value::String));
                }
                row
            })
            .collect();
        Self {
            columns,
            rows,
            unit: String::new(),
        }
    }
}

impl Table {
    fn from_extension(block: &ExtensionBlock) -> Option<Self> {
        let people = match block.block_type.as_str() {
            "x-ah.divisions" => false,
            "x-ah.engineers" => true,
            "x-chart" => return None,
            _ => return serde_json::from_value(block.properties.clone()).ok(),
        };
        let props = &block.properties;
        let mut columns: Vec<String> = serde_json::from_value(props.get("列")?.clone()).ok()?;
        columns.insert(
            0,
            if people {
                "担当".into()
            } else {
                "事業部".into()
            },
        );
        let data = if people {
            props.get("担当別")?
        } else {
            props
        }
        .as_object()?;
        let names = block.property_order.iter().flat_map(|(key, children)| {
            let keys = if !people {
                std::slice::from_ref(key)
            } else if key == "担当別" {
                children.as_slice()
            } else {
                &[]
            };
            keys.iter()
        });
        let mut seen = HashSet::new();
        let mut rows = Vec::new();
        // For constructed documents, include keys without source positions too.
        for name in names.chain(data.keys()) {
            if !seen.insert(name) || name == "合計" {
                continue;
            }
            let Some(value) = data.get(name) else {
                continue;
            };
            if !people
                && (name == "列"
                    || name == "対象期間"
                    || name.ends_with("の列")
                    || !value.is_array())
            {
                continue;
            }
            let values = value.as_array()?;
            if !values.iter().all(Value::is_number) {
                return None;
            }
            let mut row = vec![Value::String(name.clone())];
            row.extend(values.iter().cloned());
            rows.push(row);
        }
        let unit = match props.get("単位") {
            None => String::new(),
            Some(v) => v.as_str()?.to_owned(),
        };
        Some(Self {
            columns,
            rows,
            unit,
        })
    }
}

#[derive(PartialEq)]
enum Kind {
    Bar,
    Line,
    Pie,
}

struct Chart<'a> {
    title: &'a str,
    source: &'a str,
    kind: Kind,
    series: Vec<&'a str>,
    rows: Vec<(String, Vec<f64>)>,
    unit: String,
}

// Reject missing values, booleans, expressions, predicates and formatted currency.
// The table is data, never a program to evaluate.
fn number(cell: &Value) -> Option<f64> {
    let n = if let Some(text) = cell.as_str() {
        let number = text.parse::<f64>().ok()?;
        // Don't turn an underflowed nonzero literal into a zero slice.
        if number == 0.
            && text
                .split(['e', 'E'])
                .next()?
                .bytes()
                .any(|b| matches!(b, b'1'..=b'9'))
        {
            return None;
        }
        number
    } else {
        cell.as_f64()?
    };
    (n.is_finite() && n.abs() <= 9_007_199_254_740_991.0 && (n == 0.0 || n.abs() >= 1e-12))
        .then_some(n)
}

fn resolve<'a>(
    block: &'a ExtensionBlock,
    source: &'a str,
    table: &Table,
    opts: Options,
) -> Result<Chart<'a>, String> {
    let props = &block.properties;
    if !block.sections.is_empty()
        || props.as_object().is_some_and(|p| {
            p.keys()
                .any(|key| !matches!(key.as_str(), "type" | "source" | "series" | "label"))
        })
    {
        return Err(opts.text(
            "Unsupported chart settings. Use only type, source, series and label.",
            "未対応の設定があります。グラフには type、source、series、label のみ指定できます。",
        ));
    }
    let kind = match props["type"].as_str() {
        Some("bar") => Kind::Bar,
        Some("line") => Kind::Line,
        Some("pie") => Kind::Pie,
        _ => {
            return Err(opts.text(
                "Use type = bar, line or pie.",
                "type は bar、line、pie のいずれかにしてください。",
            ));
        }
    };
    let series = props["series"]
        .as_array()
        .and_then(|a| a.iter().map(Value::as_str).collect::<Option<Vec<_>>>())
        .unwrap_or_default();
    if series.is_empty()
        || series.len() > draw::COLORS.len()
        || series.iter().collect::<HashSet<_>>().len() != series.len()
    {
        return Err(opts.text(
            "Select 1–8 distinct series by column name.",
            "series は重複のない列名を1〜8件指定してください。",
        ));
    }
    if kind == Kind::Pie && series.len() != 1 {
        return Err(opts.text(
            "A pie needs one series.",
            "円グラフには1列だけ指定してください。",
        ));
    }
    if table.rows.is_empty() || table.rows.len() > 100 {
        return Err(opts.text("Use 1–100 rows.", "行数は1〜100件にしてください。"));
    }
    // Labels appear in legends, descriptions and tooltips. Bound repeated
    // text as well as the number of marks for previews of untrusted pages.
    let long_label = || opts.text("Chart labels are too long.", "グラフのラベルが長すぎます。");
    if series.iter().any(|s| s.len() > 512) || table.unit.len() > 512 {
        return Err(long_label());
    }
    let column = |name: &str| {
        let mut indices = table.columns.iter().enumerate().filter(|(_, h)| *h == name);
        match (indices.next(), indices.next()) {
            (Some((i, _)), None) if !name.trim().is_empty() => Ok(i),
            _ => Err(opts.text(
                &format!("Missing or ambiguous column “{name}”."),
                &format!("列「{name}」がないか、重複しています。"),
            )),
        }
    };
    let label = match props.get("label") {
        None => column(table.columns.first().map_or("", String::as_str))?,
        Some(v) => column(v.as_str().unwrap_or_default())?,
    };
    let indices = series
        .iter()
        .map(|s| column(s))
        .collect::<Result<Vec<_>, _>>()?;
    if indices.contains(&label) {
        return Err(opts.text(
            "Keep the label column separate from series.",
            "ラベル列は series に含められません。",
        ));
    }
    let mut rows = Vec::new();
    for (i, row) in table.rows.iter().enumerate() {
        let n = i + 1;
        if row.len() != table.columns.len() {
            return Err(opts.text(
                &format!("Wrong column count in row {n}."),
                &format!("{n}行目の列数が一致しません。"),
            ));
        }
        let name = match &row[label] {
            Value::String(s) if !s.trim().is_empty() => s.clone(),
            Value::Number(v) => v.to_string(),
            _ => {
                return Err(opts.text(
                    &format!("Missing or compound label in row {n}."),
                    &format!("{n}行目のラベルは単一の値にしてください。"),
                ));
            }
        };
        if name.len() > 512 {
            return Err(long_label());
        }
        let mut values = Vec::new();
        for (&idx, key) in indices.iter().zip(&series) {
            let value = number(&row[idx]).ok_or_else(|| {
                opts.text(
                    &format!("Expected a number in row {n}, column “{key}”."),
                    &format!("{n}行目「{key}」の値を数値として表示できません。"),
                )
            })?;
            values.push(value);
        }
        rows.push((name, values));
    }
    if kind == Kind::Pie
        && (rows.iter().any(|(_, v)| v[0] < 0.) || rows.iter().all(|(_, v)| v[0] == 0.))
    {
        return Err(opts.text(
            "Pie values must be nonnegative with a positive total.",
            "円グラフには負数を含まず、合計が正の列を指定してください。",
        ));
    }
    Ok(Chart {
        title: &block.title,
        source,
        kind,
        series,
        rows,
        unit: table.unit.clone(),
    })
}

pub fn render_charts(doc: &SpecDocument, opts: Options) -> HashMap<String, ChartOutput> {
    let mut charts = HashMap::new();
    let prefix = format!("spec://{}#", doc.spec_key);
    let mut tables = HashMap::new();
    let mut remaining_bytes = 8 * 1024 * 1024;
    let blocks: HashMap<_, _> = doc.blocks.iter().map(|b| (b.id(), b)).collect();
    for block in &doc.blocks {
        let SpecBlock::Extension(ext) = block else {
            continue;
        };
        if ext.block_type != "x-chart" {
            continue;
        }
        let source = ext.properties["source"].as_str().unwrap_or_default();
        let id = source.strip_prefix(&prefix).filter(|id| !id.is_empty());
        let mut out = ChartOutput {
            source_id: id.map(str::to_owned),
            ..Default::default()
        };
        let result = (|| {
            let Some(id) = id else {
                return Err(opts.text(
                    "Use source = &KEY#table on this page.",
                    "source は同じページの &KEY#表ID を指定してください。",
                ));
            };
            // Bound fan-out when an untrusted page repeats a large source many times.
            if charts.len() >= 64 || remaining_bytes == 0 {
                return Err(opts.text(
                    "Chart preview limit reached.",
                    "グラフの表示上限を超えました。",
                ));
            }
            let table = tables.entry(id).or_insert_with(|| match blocks.get(id)? {
                SpecBlock::DecisionTable(dt) => Some(Table::from(dt)),
                SpecBlock::Extension(b) => Table::from_extension(b),
                _ => None,
            });
            let Some(table) = table else {
                return Err(opts.text(
                    &format!("Table {source} is missing or unsupported."),
                    &format!("表 {source} が見つからないか、未対応の形式です。"),
                ));
            };
            let chart = resolve(ext, source, table, opts)?;
            let svg = draw::svg(&chart, opts.dark);
            if svg.len() > remaining_bytes {
                return Err(opts.text(
                    "Chart preview size limit reached.",
                    "グラフの表示サイズの上限を超えました。",
                ));
            }
            remaining_bytes -= svg.len();
            Ok(svg)
        })();
        match result {
            Ok(svg) => out.svg = Some(svg),
            Err(error) => out.error = Some(error),
        }
        charts.insert(ext.id.clone(), out);
    }
    charts
}
