//! Pure Rust Jiku Layer 1 semantic AST diff matching `src/core/diff.ts` and `spec/conformance/core/diff.json`.

use std::collections::{HashMap, HashSet};

use crate::ast::{
    BlockNode, DocumentAst, EdgeEndpoint, PropertyStatement, SectionNode, Statement, Value,
};
use crate::formatter::{format_jiku_object, format_jiku_statement, format_jiku_value, format_key_segment, json_quote};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IndexMove {
    pub from_index: usize,
    pub to_index: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StringChange {
    pub from: String,
    pub to: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DiffAction {
    Added,
    Removed,
    Modified,
    Renamed,
}

impl DiffAction {
    pub fn as_str(&self) -> &'static str {
        match self {
            DiffAction::Added => "added",
            DiffAction::Removed => "removed",
            DiffAction::Modified => "modified",
            DiffAction::Renamed => "renamed",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SectionDiff {
    pub key: String,
    pub action: DiffAction,
    pub from_title: Option<String>,
    pub to_title: Option<String>,
    pub moved: Option<IndexMove>,
    pub statement_changes: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BlockDiff {
    pub id: String,
    pub block_type: String,
    pub action: DiffAction,
    pub renamed: Option<StringChange>,
    pub type_changed: Option<StringChange>,
    pub moved: Option<IndexMove>,
    pub statement_changes: Vec<String>,
    pub section_changes: Vec<SectionDiff>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TbdAction {
    Added,
    Resolved,
    Updated,
}

impl TbdAction {
    pub fn as_str(&self) -> &'static str {
        match self {
            TbdAction::Added => "added",
            TbdAction::Resolved => "resolved",
            TbdAction::Updated => "updated",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TbdChange {
    pub path: String,
    pub action: TbdAction,
    pub from_note: Option<String>,
    pub to_note: Option<String>,
    pub resolved_value: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SemanticDiff {
    pub header_changed: bool,
    pub header_changes: Vec<String>,
    pub block_order_changed: bool,
    pub block_changes: Vec<BlockDiff>,
    pub tbd_changes: Vec<TbdChange>,
    pub impacted_refs: Vec<String>,
}

/// Deterministic insertion-ordered map with zero external crate dependencies.
struct OrderedMap<V> {
    keys: Vec<String>,
    values: HashMap<String, V>,
}

impl<V> OrderedMap<V> {
    fn new() -> Self {
        Self {
            keys: Vec::new(),
            values: HashMap::new(),
        }
    }

    fn insert(&mut self, key: String, val: V) {
        if !self.values.contains_key(&key) {
            self.keys.push(key.clone());
        }
        self.values.insert(key, val);
    }

    fn get(&self, key: &str) -> Option<&V> {
        self.values.get(key)
    }

    fn keys(&self) -> &[String] {
        &self.keys
    }
}

fn union_keys(first: &[String], second: &[String]) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for k in first.iter().chain(second.iter()) {
        if seen.insert(k.as_str()) {
            out.push(k.clone());
        }
    }
    out
}

fn canonical_statements(statements: &[Statement]) -> Vec<String> {
    statements.iter().map(format_jiku_statement).collect()
}

fn document_properties(ast: &DocumentAst) -> Vec<Statement> {
    let mut out = Vec::new();
    if let Some(attrs) = ast.header.as_ref().and_then(|h| h.attrs.as_ref()) {
        for entry in &attrs.entries {
            out.push(Statement::Property(PropertyStatement {
                key: entry.key.clone(),
                value: entry.value.clone(),
                span: entry.span,
                comments: None,
            }));
        }
    }
    for prop in &ast.properties {
        out.push(Statement::Property(prop.clone()));
    }
    out
}

fn section_identity(section: &SectionNode, index: usize) -> String {
    let kind = section.kind.as_deref().unwrap_or("item");
    if let Some(id) = &section.id {
        return format!("{kind}#{id}");
    }
    if let Some(key) = &section.key {
        return format!("{kind}[{key}]");
    }
    if let Some(title) = &section.title {
        return format!("{kind}:\"{title}\"");
    }
    if let Some(attrs) = &section.attrs {
        return format!("{kind}{}", format_jiku_object(attrs, 0, true));
    }
    format!("{kind}@{index}")
}

pub fn assign_section_keys<'a>(sections: &'a [SectionNode]) -> Vec<(String, &'a SectionNode)> {
    let mut counts: HashMap<String, usize> = HashMap::new();
    sections
        .iter()
        .enumerate()
        .map(|(idx, section)| {
            let base = section_identity(section, idx);
            let count = counts.entry(base.clone()).or_insert(0);
            *count += 1;
            let key = if *count == 1 {
                base
            } else {
                format!("{base}#{}", *count)
            };
            (key, section)
        })
        .collect()
}

#[derive(Clone, PartialEq, Eq, Hash)]
enum PathSeg {
    Key(String),
    Index(usize),
}

struct TbdInfo {
    path: String,
    note: Option<String>,
}

struct TbdScopeTarget {
    has_root: bool,
    first_keys: HashSet<PathSeg>,
    ids: HashSet<String>,
}

struct TbdCollection {
    tbds: OrderedMap<TbdInfo>,
    values: HashMap<String, String>,
    scopes: HashMap<String, TbdScopeTarget>,
}

fn encode_identity(scope: &str, segments: &[PathSeg]) -> String {
    let mut out = String::from("[");
    out.push_str(&json_quote(scope));
    for seg in segments {
        out.push(',');
        match seg {
            PathSeg::Key(k) => out.push_str(&json_quote(k)),
            PathSeg::Index(i) => out.push_str(&i.to_string()),
        }
    }
    out.push(']');
    out
}

fn format_tbd_path(scope: &str, segments: &[PathSeg]) -> String {
    let mut path = scope.to_owned();
    for seg in segments {
        match seg {
            PathSeg::Index(i) => path.push_str(&format!("[{i}]")),
            PathSeg::Key(k) => {
                path.push('.');
                path.push_str(&format_key_segment(k));
            }
        }
    }
    path
}

fn visit_value_tbd(
    value: &Value,
    scope: &str,
    segments: &mut Vec<PathSeg>,
    collect_scopes: bool,
    target_scopes: Option<&HashMap<String, TbdScopeTarget>>,
    out: &mut TbdCollection,
) {
    if let Value::Tbd { note, .. } = value {
        let identity = encode_identity(scope, segments);
        let path = format_tbd_path(scope, segments);
        out.tbds.insert(
            identity.clone(),
            TbdInfo {
                path,
                note: note.clone(),
            },
        );
        if collect_scopes {
            let entry = out
                .scopes
                .entry(scope.to_owned())
                .or_insert_with(|| TbdScopeTarget {
                    has_root: false,
                    first_keys: HashSet::new(),
                    ids: HashSet::new(),
                });
            entry.ids.insert(identity.clone());
            if let Some(first) = segments.first() {
                entry.first_keys.insert(first.clone());
            } else {
                entry.has_root = true;
            }
        }
        if let Some(target) = target_scopes.and_then(|m| m.get(scope))
            && target.ids.contains(&identity)
        {
            out.values
                .insert(identity, format_jiku_value(value, 0, true));
        }
        return;
    }

    if let Some(target) = target_scopes.and_then(|m| m.get(scope)) {
        let maybe_match = match segments.first() {
            None => target.has_root,
            Some(first) => target.first_keys.contains(first),
        };
        if maybe_match {
            let identity = encode_identity(scope, segments);
            if target.ids.contains(&identity) {
                out.values
                    .insert(identity, format_jiku_value(value, 0, true));
            }
        }
    }

    match value {
        Value::List { items, .. } | Value::Tuple { items, .. } => {
            let prev_len = segments.len();
            for (i, item) in items.iter().enumerate() {
                segments.push(PathSeg::Index(i));
                visit_value_tbd(item, scope, segments, collect_scopes, target_scopes, out);
                segments.truncate(prev_len);
            }
        }
        Value::Object(obj) => {
            let prev_len = segments.len();
            for entry in &obj.entries {
                for k in &entry.key {
                    segments.push(PathSeg::Key(k.clone()));
                }
                visit_value_tbd(
                    &entry.value,
                    scope,
                    segments,
                    collect_scopes,
                    target_scopes,
                    out,
                );
                segments.truncate(prev_len);
            }
        }
        _ => {}
    }
}

fn collect_ast_tbds_and_values(
    ast: &DocumentAst,
    collect_scopes: bool,
    target_scopes: Option<&HashMap<String, TbdScopeTarget>>,
) -> TbdCollection {
    let mut out = TbdCollection {
        tbds: OrderedMap::new(),
        values: HashMap::new(),
        scopes: HashMap::new(),
    };
    let mut segments: Vec<PathSeg> = Vec::new();

    let visit_stmt = |stmt: &Statement,
                      prefix: &str,
                      stmt_idx: usize,
                      segments: &mut Vec<PathSeg>,
                      out: &mut TbdCollection| {
        match stmt {
            Statement::Property(prop) => {
                let prev_len = segments.len();
                for k in &prop.key {
                    segments.push(PathSeg::Key(k.clone()));
                }
                visit_value_tbd(
                    &prop.value,
                    prefix,
                    segments,
                    collect_scopes,
                    target_scopes,
                    out,
                );
                segments.truncate(prev_len);
            }
            Statement::PipeRow(row) => {
                let stmt_prefix = format!("{prefix}.pipe_row[{stmt_idx}]");
                for (ci, cell) in row.cells.iter().enumerate() {
                    let p = if row.outcomes.is_some() {
                        format!("{stmt_prefix}.conditions[{ci}]")
                    } else {
                        format!("{stmt_prefix}[{ci}]")
                    };
                    visit_value_tbd(cell, &p, segments, collect_scopes, target_scopes, out);
                }
                if let Some(outcomes) = &row.outcomes {
                    for (oi, out_val) in outcomes.iter().enumerate() {
                        let p = format!("{stmt_prefix}.outcomes[{oi}]");
                        visit_value_tbd(out_val, &p, segments, collect_scopes, target_scopes, out);
                    }
                }
                if let Some(attrs) = &row.attrs {
                    visit_value_tbd(
                        &Value::Object(attrs.clone()),
                        &stmt_prefix,
                        segments,
                        collect_scopes,
                        target_scopes,
                        out,
                    );
                }
            }
            Statement::Edge(edge) => {
                if let Some(attrs) = &edge.attrs {
                    let stmt_prefix = format!("{prefix}.edge[{stmt_idx}]");
                    visit_value_tbd(
                        &Value::Object(attrs.clone()),
                        &stmt_prefix,
                        segments,
                        collect_scopes,
                        target_scopes,
                        out,
                    );
                }
            }
            Statement::PipeSep(_) => {}
        }
    };

    for (idx, prop) in document_properties(ast).iter().enumerate() {
        visit_stmt(prop, "document", idx, &mut segments, &mut out);
    }
    for block in &ast.blocks {
        let b_prefix = format!("#{}", block.id);
        if let Some(attrs) = &block.attrs {
            visit_value_tbd(
                &Value::Object(attrs.clone()),
                &b_prefix,
                &mut segments,
                collect_scopes,
                target_scopes,
                &mut out,
            );
        }
        for (idx, stmt) in block.statements.iter().enumerate() {
            visit_stmt(stmt, &b_prefix, idx, &mut segments, &mut out);
        }
        for (key, sec) in assign_section_keys(&block.sections) {
            let s_prefix = format!("{b_prefix}.{key}");
            if let Some(attrs) = &sec.attrs {
                visit_value_tbd(
                    &Value::Object(attrs.clone()),
                    &s_prefix,
                    &mut segments,
                    collect_scopes,
                    target_scopes,
                    &mut out,
                );
            }
            for (idx, stmt) in sec.statements.iter().enumerate() {
                visit_stmt(stmt, &s_prefix, idx, &mut segments, &mut out);
            }
        }
    }

    out
}

fn collect_refs_in_value(val: &Value, refs: &mut HashSet<String>) {
    match val {
        Value::Ref { value, .. } => {
            refs.insert(value.clone());
        }
        Value::List { items, .. } | Value::Tuple { items, .. } => {
            for item in items {
                collect_refs_in_value(item, refs);
            }
        }
        Value::Object(obj) => {
            for entry in &obj.entries {
                collect_refs_in_value(&entry.value, refs);
            }
        }
        _ => {}
    }
}

fn collect_stmt_refs(stmt: &Statement, refs: &mut HashSet<String>) {
    match stmt {
        Statement::Property(p) => collect_refs_in_value(&p.value, refs),
        Statement::PipeRow(row) => {
            for cell in &row.cells {
                collect_refs_in_value(cell, refs);
            }
            if let Some(outcomes) = &row.outcomes {
                for out_val in outcomes {
                    collect_refs_in_value(out_val, refs);
                }
            }
            if let Some(attrs) = &row.attrs {
                collect_refs_in_value(&Value::Object(attrs.clone()), refs);
            }
        }
        Statement::Edge(edge) => {
            if let EdgeEndpoint::Ref(r) = &edge.from {
                refs.insert(r.clone());
            }
            if let EdgeEndpoint::Ref(r) = &edge.to {
                refs.insert(r.clone());
            }
            if let Some(attrs) = &edge.attrs {
                collect_refs_in_value(&Value::Object(attrs.clone()), refs);
            }
        }
        Statement::PipeSep(_) => {}
    }
}

fn collect_block_refs(block: &BlockNode, refs: &mut HashSet<String>) {
    if let Some(attrs) = &block.attrs {
        collect_refs_in_value(&Value::Object(attrs.clone()), refs);
    }
    for stmt in &block.statements {
        collect_stmt_refs(stmt, refs);
    }
    for sec in &block.sections {
        if let Some(attrs) = &sec.attrs {
            collect_refs_in_value(&Value::Object(attrs.clone()), refs);
        }
        for stmt in &sec.statements {
            collect_stmt_refs(stmt, refs);
        }
    }
}

fn diff_line_sets(before: &[String], after: &[String]) -> Vec<String> {
    let mut changes = Vec::new();
    let mut before_counts: HashMap<&str, usize> = HashMap::new();
    let mut after_counts: HashMap<&str, usize> = HashMap::new();
    for line in before {
        *before_counts.entry(line.as_str()).or_insert(0) += 1;
    }
    for line in after {
        *after_counts.entry(line.as_str()).or_insert(0) += 1;
    }
    for line in before {
        if let Some(rem) = after_counts.get_mut(line.as_str())
            && *rem > 0
        {
            *rem -= 1;
        } else {
            changes.push(format!("- {line}"));
        }
    }
    for line in after {
        if let Some(rem) = before_counts.get_mut(line.as_str())
            && *rem > 0
        {
            *rem -= 1;
        } else {
            changes.push(format!("+ {line}"));
        }
    }
    changes
}

/// Classifies a property statement into a named ordered diff group, if any.
pub type OrderedPropertyClassifier<'a> =
    dyn Fn(&str, Option<&str>, &PropertyStatement) -> Option<String> + 'a;

fn ordered_statement_group(
    stmt: &Statement,
    block_type: &str,
    section_kind: Option<&str>,
    classifier: Option<&OrderedPropertyClassifier<'_>>,
) -> Option<String> {
    match stmt {
        Statement::PipeRow(_) | Statement::PipeSep(_) => Some("rows".to_owned()),
        Statement::Edge(e) => {
            if matches!(e.from, EdgeEndpoint::Wildcard) {
                Some("wildcard_edge".to_owned())
            } else {
                Some("edge".to_owned())
            }
        }
        Statement::Property(p) => classifier
            .and_then(|f| f(block_type, section_kind, p))
            .map(|g| format!("prop:{g}")),
    }
}

fn partition_statements(
    attrs: Option<&crate::ast::ObjectValue>,
    statements: &[Statement],
    block_type: &str,
    section_kind: Option<&str>,
    classifier: Option<&OrderedPropertyClassifier<'_>>,
) -> (Vec<String>, OrderedMap<Vec<String>>) {
    let mut other = Vec::new();
    if let Some(a) = attrs {
        other.push(format!("@attrs = {}", format_jiku_object(a, 0, true)));
    }
    let mut ordered: OrderedMap<Vec<String>> = OrderedMap::new();
    for stmt in statements {
        let line = format_jiku_statement(stmt);
        match ordered_statement_group(stmt, block_type, section_kind, classifier) {
            Some(group) => {
                if let Some(existing) = ordered.values.get_mut(&group) {
                    existing.push(line);
                } else {
                    ordered.insert(group, vec![line]);
                }
            }
            None => other.push(line),
        }
    }
    (other, ordered)
}

fn diff_ordered_lines(before: &[String], after: &[String]) -> Vec<String> {
    let mut changes = Vec::new();
    let mut start = 0usize;
    let mut old_end = before.len();
    let mut new_end = after.len();
    while start < old_end && start < new_end && before[start] == after[start] {
        start += 1;
    }
    while old_end > start && new_end > start && before[old_end - 1] == after[new_end - 1] {
        old_end -= 1;
        new_end -= 1;
    }
    for i in start..old_end {
        if old_end != new_end || before[i] != after[i] {
            changes.push(format!("- {}", before[i]));
        }
    }
    for i in start..new_end {
        if old_end != new_end || before[i] != after[i] {
            changes.push(format!("+ {}", after[i]));
        }
    }
    changes
}

fn diff_statements(
    before_attrs: Option<&crate::ast::ObjectValue>,
    before_stmts: &[Statement],
    after_attrs: Option<&crate::ast::ObjectValue>,
    after_stmts: &[Statement],
    before_block_type: &str,
    after_block_type: &str,
    before_section_kind: Option<&str>,
    after_section_kind: Option<&str>,
    classifier: Option<&OrderedPropertyClassifier<'_>>,
) -> Vec<String> {
    let (prev_other, prev_ord) = partition_statements(
        before_attrs,
        before_stmts,
        before_block_type,
        before_section_kind,
        classifier,
    );
    let (next_other, next_ord) = partition_statements(
        after_attrs,
        after_stmts,
        after_block_type,
        after_section_kind,
        classifier,
    );
    let mut out = diff_line_sets(&prev_other, &next_other);
    for group in union_keys(prev_ord.keys(), next_ord.keys()) {
        let b = prev_ord.get(&group).map(|v| v.as_slice()).unwrap_or(&[]);
        let a = next_ord.get(&group).map(|v| v.as_slice()).unwrap_or(&[]);
        out.extend(diff_ordered_lines(b, a));
    }
    out
}

fn diff_block_sections(
    before: &[SectionNode],
    after: &[SectionNode],
    before_block_type: &str,
    after_block_type: &str,
    classifier: Option<&OrderedPropertyClassifier<'_>>,
) -> Vec<SectionDiff> {
    let mut diffs = Vec::new();
    let mut before_map: OrderedMap<(&SectionNode, usize)> = OrderedMap::new();
    for (idx, (key, sec)) in assign_section_keys(before).into_iter().enumerate() {
        before_map.insert(key, (sec, idx));
    }
    let mut after_map: OrderedMap<(&SectionNode, usize)> = OrderedMap::new();
    for (idx, (key, sec)) in assign_section_keys(after).into_iter().enumerate() {
        after_map.insert(key, (sec, idx));
    }

    for key in union_keys(before_map.keys(), after_map.keys()) {
        match (before_map.get(&key), after_map.get(&key)) {
            (None, Some(&(next, _))) => {
                diffs.push(SectionDiff {
                    key,
                    action: DiffAction::Added,
                    from_title: None,
                    to_title: next.title.clone(),
                    moved: None,
                    statement_changes: canonical_statements(&next.statements)
                        .into_iter()
                        .map(|l| format!("+ {l}"))
                        .collect(),
                });
            }
            (Some(&(prev, _)), None) => {
                diffs.push(SectionDiff {
                    key,
                    action: DiffAction::Removed,
                    from_title: prev.title.clone(),
                    to_title: None,
                    moved: None,
                    statement_changes: canonical_statements(&prev.statements)
                        .into_iter()
                        .map(|l| format!("- {l}"))
                        .collect(),
                });
            }
            (Some(&(prev, prev_idx)), Some(&(next, next_idx))) => {
                let moved = if prev_idx != next_idx {
                    Some(IndexMove {
                        from_index: prev_idx,
                        to_index: next_idx,
                    })
                } else {
                    None
                };
                let stmt_diff = diff_statements(
                    prev.attrs.as_ref(),
                    &prev.statements,
                    next.attrs.as_ref(),
                    &next.statements,
                    before_block_type,
                    after_block_type,
                    prev.kind.as_deref(),
                    next.kind.as_deref(),
                    classifier,
                );
                let title_changed = prev.title != next.title;
                if moved.is_none() && !title_changed && stmt_diff.is_empty() {
                    continue;
                }
                let action = if moved.is_none() && title_changed && stmt_diff.is_empty() {
                    DiffAction::Renamed
                } else {
                    DiffAction::Modified
                };
                diffs.push(SectionDiff {
                    key,
                    action,
                    from_title: if title_changed {
                        prev.title.clone()
                    } else {
                        None
                    },
                    to_title: if title_changed {
                        next.title.clone()
                    } else {
                        None
                    },
                    moved,
                    statement_changes: stmt_diff,
                });
            }
            (None, None) => {}
        }
    }
    diffs
}

/// Computes the deterministic Layer 1 semantic diff between two parsed Jiku ASTs.
pub fn diff_jiku_ast(before: &DocumentAst, after: &DocumentAst) -> SemanticDiff {
    diff_jiku_ast_with_classifier(before, after, None)
}

/// Computes the Layer 1 semantic diff with an optional ordered-property classifier.
pub fn diff_jiku_ast_with_classifier(
    before: &DocumentAst,
    after: &DocumentAst,
    classifier: Option<&OrderedPropertyClassifier<'_>>,
) -> SemanticDiff {
    let mut header_changes = Vec::new();
    let before_key = before.header.as_ref().map(|h| h.spec_key.as_str());
    let after_key = after.header.as_ref().map(|h| h.spec_key.as_str());
    if before_key != after_key {
        header_changes.push(format!(
            "spec_key: {} -> {}",
            before_key.unwrap_or("(none)"),
            after_key.unwrap_or("(none)")
        ));
    }
    let before_title = before.header.as_ref().map(|h| h.title.as_str());
    let after_title = after.header.as_ref().map(|h| h.title.as_str());
    if before_title != after_title {
        header_changes.push(format!(
            "title: {} -> {}",
            json_quote(before_title.unwrap_or("")),
            json_quote(after_title.unwrap_or(""))
        ));
    }
    header_changes.extend(diff_line_sets(
        &canonical_statements(&document_properties(before)),
        &canonical_statements(&document_properties(after)),
    ));

    let mut before_blocks: OrderedMap<(&BlockNode, usize)> = OrderedMap::new();
    for (i, b) in before.blocks.iter().enumerate() {
        before_blocks.insert(b.id.clone(), (b, i));
    }
    let mut after_blocks: OrderedMap<(&BlockNode, usize)> = OrderedMap::new();
    for (i, b) in after.blocks.iter().enumerate() {
        after_blocks.insert(b.id.clone(), (b, i));
    }

    let old_ids: Vec<String> = before.blocks.iter().map(|b| b.id.clone()).collect();
    let new_ids: Vec<String> = after.blocks.iter().map(|b| b.id.clone()).collect();
    let block_order_changed = old_ids != new_ids;

    let mut block_changes = Vec::new();
    let mut impacted_ref_set: HashSet<String> = HashSet::new();

    for id in union_keys(&new_ids, &old_ids) {
        match (before_blocks.get(&id), after_blocks.get(&id)) {
            (None, Some(&(next, _))) => {
                block_changes.push(BlockDiff {
                    id,
                    block_type: next.block_type.clone(),
                    action: DiffAction::Added,
                    renamed: None,
                    type_changed: None,
                    moved: None,
                    statement_changes: canonical_statements(&next.statements)
                        .into_iter()
                        .map(|l| format!("+ {l}"))
                        .collect(),
                    section_changes: diff_block_sections(
                        &[],
                        &next.sections,
                        &next.block_type,
                        &next.block_type,
                        classifier,
                    ),
                });
                collect_block_refs(next, &mut impacted_ref_set);
            }
            (Some(&(prev, _)), None) => {
                block_changes.push(BlockDiff {
                    id,
                    block_type: prev.block_type.clone(),
                    action: DiffAction::Removed,
                    renamed: None,
                    type_changed: None,
                    moved: None,
                    statement_changes: canonical_statements(&prev.statements)
                        .into_iter()
                        .map(|l| format!("- {l}"))
                        .collect(),
                    section_changes: diff_block_sections(
                        &prev.sections,
                        &[],
                        &prev.block_type,
                        &prev.block_type,
                        classifier,
                    ),
                });
                collect_block_refs(prev, &mut impacted_ref_set);
            }
            (Some(&(prev, prev_idx)), Some(&(next, next_idx))) => {
                let statement_changes = diff_statements(
                    prev.attrs.as_ref(),
                    &prev.statements,
                    next.attrs.as_ref(),
                    &next.statements,
                    &prev.block_type,
                    &next.block_type,
                    None,
                    None,
                    classifier,
                );
                let section_changes = diff_block_sections(
                    &prev.sections,
                    &next.sections,
                    &prev.block_type,
                    &next.block_type,
                    classifier,
                );
                let renamed = if prev.title != next.title {
                    Some(StringChange {
                        from: prev.title.clone(),
                        to: next.title.clone(),
                    })
                } else {
                    None
                };
                let type_changed = if prev.block_type != next.block_type {
                    Some(StringChange {
                        from: prev.block_type.clone(),
                        to: next.block_type.clone(),
                    })
                } else {
                    None
                };
                let moved = if prev_idx != next_idx {
                    Some(IndexMove {
                        from_index: prev_idx,
                        to_index: next_idx,
                    })
                } else {
                    None
                };
                if renamed.is_none()
                    && type_changed.is_none()
                    && moved.is_none()
                    && statement_changes.is_empty()
                    && section_changes.is_empty()
                {
                    continue;
                }
                block_changes.push(BlockDiff {
                    id,
                    block_type: next.block_type.clone(),
                    action: DiffAction::Modified,
                    renamed,
                    type_changed,
                    moved,
                    statement_changes,
                    section_changes,
                });
                collect_block_refs(prev, &mut impacted_ref_set);
                collect_block_refs(next, &mut impacted_ref_set);
            }
            (None, None) => {}
        }
    }

    let prev_meta = collect_ast_tbds_and_values(before, true, None);
    let next_meta = collect_ast_tbds_and_values(
        after,
        false,
        if prev_meta.tbds.keys().is_empty() {
            None
        } else {
            Some(&prev_meta.scopes)
        },
    );

    let mut tbd_changes = Vec::new();
    for identity in union_keys(prev_meta.tbds.keys(), next_meta.tbds.keys()) {
        match (prev_meta.tbds.get(&identity), next_meta.tbds.get(&identity)) {
            (None, Some(next_tbd)) => {
                tbd_changes.push(TbdChange {
                    path: next_tbd.path.clone(),
                    action: TbdAction::Added,
                    from_note: None,
                    to_note: next_tbd.note.clone(),
                    resolved_value: None,
                });
            }
            (Some(prev_tbd), None) => {
                tbd_changes.push(TbdChange {
                    path: prev_tbd.path.clone(),
                    action: TbdAction::Resolved,
                    from_note: prev_tbd.note.clone(),
                    to_note: None,
                    resolved_value: next_meta.values.get(&identity).cloned(),
                });
            }
            (Some(prev_tbd), Some(next_tbd)) if prev_tbd.note != next_tbd.note => {
                tbd_changes.push(TbdChange {
                    path: next_tbd.path.clone(),
                    action: TbdAction::Updated,
                    from_note: prev_tbd.note.clone(),
                    to_note: next_tbd.note.clone(),
                    resolved_value: None,
                });
            }
            _ => {}
        }
    }

    let mut impacted_refs: Vec<String> = impacted_ref_set.into_iter().collect();
    impacted_refs.sort_by(|a, b| a.encode_utf16().cmp(b.encode_utf16()));

    SemanticDiff {
        header_changed: !header_changes.is_empty(),
        header_changes,
        block_order_changed,
        block_changes,
        tbd_changes,
        impacted_refs,
    }
}

/// Formats a human-readable summary of a Layer 1 semantic diff.
pub fn format_jiku_diff_summary(diff: &SemanticDiff) -> String {
    let mut lines = Vec::new();
    if diff.header_changed {
        lines.push("[~] document header:".to_owned());
        for ch in &diff.header_changes {
            lines.push(format!("  {ch}"));
        }
    }
    for block in &diff.block_changes {
        let marker = match block.action {
            DiffAction::Added => "+",
            DiffAction::Removed => "-",
            _ => "~",
        };
        let mut notes = Vec::new();
        if let Some(r) = &block.renamed {
            notes.push(format!("改題: \"{}\" -> \"{}\"", r.from, r.to));
        }
        if let Some(tc) = &block.type_changed {
            notes.push(format!("種別変更: {} -> {}", tc.from, tc.to));
        }
        if let Some(m) = &block.moved {
            notes.push(format!("順序移動: #{} -> #{}", m.from_index + 1, m.to_index + 1));
        }
        let suffix = if notes.is_empty() {
            String::new()
        } else {
            format!(" ({})", notes.join(" / "))
        };
        lines.push(format!("[{marker}] [[{} #{}]]{suffix}", block.block_type, block.id));
        for stmt in &block.statement_changes {
            lines.push(format!("  {stmt}"));
        }
        for sec in &block.section_changes {
            let sm = match sec.action {
                DiffAction::Added => "+",
                DiffAction::Removed => "-",
                _ => "~",
            };
            let s_note = match (&sec.from_title, &sec.to_title) {
                (Some(f), Some(t)) => format!(" (\"{f}\" -> \"{t}\")"),
                _ => String::new(),
            };
            let move_note = match &sec.moved {
                Some(m) => format!(" (順序移動: #{} -> #{})", m.from_index + 1, m.to_index + 1),
                None => String::new(),
            };
            lines.push(format!("  [{sm}] {}{s_note}{move_note}", sec.key));
            for line in &sec.statement_changes {
                lines.push(format!("    {line}"));
            }
        }
    }
    for tbd in &diff.tbd_changes {
        match tbd.action {
            TbdAction::Resolved => {
                lines.push(format!(
                    "[✓] 未決解決 {}: {}",
                    tbd.path,
                    tbd.resolved_value.as_deref().unwrap_or("(removed)")
                ));
            }
            TbdAction::Added => {
                let note = match &tbd.to_note {
                    Some(n) => format!(" ({n})"),
                    None => String::new(),
                };
                lines.push(format!("[?] 未決追加 {}{note}", tbd.path));
            }
            TbdAction::Updated => {
                lines.push(format!("[?] 未決メモ更新 {}", tbd.path));
            }
        }
    }
    lines.join("\n")
}
