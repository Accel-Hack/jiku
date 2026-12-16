//! Attaches `//` comments to Layer 1 AST nodes for canonical formatting.

use crate::ast::{Comments, DocumentAst};
use crate::lexer::Comment;

#[derive(Clone, Copy)]
enum Target {
    Header,
    TopProp(usize),
    Block(usize),
    BlockStmt(usize, usize),
    Section(usize, usize),
    SectionStmt(usize, usize, usize),
}

#[derive(Clone, Copy)]
struct Anchor {
    target: Target,
    start: usize,
    end: usize,
}

fn collect_anchors(ast: &DocumentAst) -> Vec<Anchor> {
    let mut anchors = Vec::new();
    if let Some(header) = &ast.header
        && let Some(span) = header.span
    {
        anchors.push(Anchor {
            target: Target::Header,
            start: span.start.line,
            end: span.end.line,
        });
    }
    for (i, prop) in ast.properties.iter().enumerate() {
        if let Some(span) = prop.span {
            anchors.push(Anchor {
                target: Target::TopProp(i),
                start: span.start.line,
                end: span.end.line,
            });
        }
    }
    for (bi, block) in ast.blocks.iter().enumerate() {
        if let Some(span) = block.span {
            anchors.push(Anchor {
                target: Target::Block(bi),
                start: span.start.line,
                end: span.end.line,
            });
        }
        for (si, stmt) in block.statements.iter().enumerate() {
            if let Some(span) = stmt.span() {
                anchors.push(Anchor {
                    target: Target::BlockStmt(bi, si),
                    start: span.start.line,
                    end: span.end.line,
                });
            }
        }
        for (seci, sec) in block.sections.iter().enumerate() {
            if let Some(span) = sec.span {
                anchors.push(Anchor {
                    target: Target::Section(bi, seci),
                    start: span.start.line,
                    end: span.end.line,
                });
            }
            for (si, stmt) in sec.statements.iter().enumerate() {
                if let Some(span) = stmt.span() {
                    anchors.push(Anchor {
                        target: Target::SectionStmt(bi, seci, si),
                        start: span.start.line,
                        end: span.end.line,
                    });
                }
            }
        }
    }
    anchors
}

fn comments_slot<'a>(ast: &'a mut DocumentAst, target: Target) -> &'a mut Option<Comments> {
    match target {
        Target::Header => &mut ast.header.as_mut().unwrap().comments,
        Target::TopProp(i) => &mut ast.properties[i].comments,
        Target::Block(bi) => &mut ast.blocks[bi].comments,
        Target::BlockStmt(bi, si) => ast.blocks[bi].statements[si].comments_mut(),
        Target::Section(bi, seci) => &mut ast.blocks[bi].sections[seci].comments,
        Target::SectionStmt(bi, seci, si) => {
            ast.blocks[bi].sections[seci].statements[si].comments_mut()
        }
    }
}

fn add_leading(ast: &mut DocumentAst, target: Target, text: String) {
    let slot = comments_slot(ast, target);
    slot.get_or_insert_with(Comments::default)
        .leading
        .push(text);
}

fn attach_same_line(ast: &mut DocumentAst, owner: Option<Anchor>, text: String) {
    match owner {
        None => ast.trailing_comments.push(text),
        Some(anchor) => {
            let slot = comments_slot(ast, anchor.target);
            let existing_trailing = slot.as_ref().and_then(|c| c.trailing.as_ref()).is_some();
            if anchor.start == anchor.end && !existing_trailing {
                slot.get_or_insert_with(Comments::default).trailing = Some(text);
            } else {
                slot.get_or_insert_with(Comments::default)
                    .leading
                    .push(text);
            }
        }
    }
}

fn is_sorted_by_start(anchors: &[Anchor]) -> bool {
    anchors.windows(2).all(|w| w[1].start >= w[0].start)
}

fn is_sorted_by_line(comments: &[Comment]) -> bool {
    comments
        .windows(2)
        .all(|w| w[1].span.start.line >= w[0].span.start.line)
}

pub fn attach_jiku_comments(ast: &mut DocumentAst, comments: &[Comment]) {
    if comments.is_empty() {
        return;
    }
    let anchors = collect_anchors(ast);
    if is_sorted_by_start(&anchors) && is_sorted_by_line(comments) {
        let mut active: Vec<Anchor> = Vec::new();
        let mut cursor = 0usize;

        for comment in comments {
            let line = comment.span.start.line;
            while cursor < anchors.len() && anchors[cursor].start <= line {
                let candidate = anchors[cursor];
                if candidate.end >= line {
                    active.push(candidate);
                }
                cursor += 1;
            }
            active.retain(|item| item.end >= line);

            if !comment.own_line {
                let owner = active.last().copied();
                attach_same_line(ast, owner, comment.text.clone());
                continue;
            }

            let enclosing = active.iter().rev().find(|a| a.start < line).copied();
            let next = enclosing.or_else(|| anchors.get(cursor).copied());
            if let Some(target) = next {
                add_leading(ast, target.target, comment.text.clone());
            } else {
                ast.trailing_comments.push(comment.text.clone());
            }
        }
        return;
    }

    for comment in comments {
        let line = comment.span.start.line;
        if !comment.own_line {
            let owner = anchors
                .iter()
                .rev()
                .find(|a| a.start <= line && line <= a.end)
                .copied();
            attach_same_line(ast, owner, comment.text.clone());
            continue;
        }
        let enclosing = anchors
            .iter()
            .rev()
            .find(|a| a.start < line && line <= a.end)
            .copied();
        let next = enclosing.or_else(|| anchors.iter().find(|a| a.start > line).copied());
        if let Some(target) = next {
            add_leading(ast, target.target, comment.text.clone());
        } else {
            ast.trailing_comments.push(comment.text.clone());
        }
    }
}

fn comment_texts(comments: Option<&Comments>) -> Vec<String> {
    let Some(c) = comments else {
        return Vec::new();
    };
    let mut out = c.leading.clone();
    if let Some(t) = &c.trailing {
        out.push(t.clone());
    }
    out
}

fn prepend_leading(slot: &mut Option<Comments>, texts: &[String]) {
    if texts.is_empty() {
        return;
    }
    let comments = slot.get_or_insert_with(Comments::default);
    let mut next = texts.to_vec();
    next.extend(comments.leading.drain(..));
    comments.leading = next;
}

fn block_has_comments(block: &crate::ast::BlockNode) -> bool {
    if block.comments.is_some() {
        return true;
    }
    if block.statements.iter().any(|s| s.comments().is_some()) {
        return true;
    }
    for sec in &block.sections {
        if sec.comments.is_some() || sec.statements.iter().any(|s| s.comments().is_some()) {
            return true;
        }
    }
    false
}

fn has_any_comments(ast: &DocumentAst) -> bool {
    if ast.header.as_ref().and_then(|h| h.comments.as_ref()).is_some() {
        return true;
    }
    if !ast.trailing_comments.is_empty() {
        return true;
    }
    if ast.properties.iter().any(|p| p.comments.is_some()) {
        return true;
    }
    ast.blocks.iter().any(block_has_comments)
}

struct KeyQueue<T> {
    keys: Vec<String>,
    queues: std::collections::HashMap<String, std::collections::VecDeque<T>>,
}

impl<T> KeyQueue<T> {
    fn new(items: Vec<(String, T)>) -> Self {
        let mut keys = Vec::new();
        let mut queues: std::collections::HashMap<String, std::collections::VecDeque<T>> =
            std::collections::HashMap::new();
        for (k, v) in items {
            if !queues.contains_key(&k) {
                keys.push(k.clone());
            }
            queues.entry(k).or_default().push_back(v);
        }
        Self { keys, queues }
    }

    fn take(&mut self, key: &str) -> Option<T> {
        self.queues.get_mut(key).and_then(|q| q.pop_front())
    }

    fn rest(mut self) -> Vec<T> {
        let mut out = Vec::new();
        for k in self.keys {
            if let Some(q) = self.queues.remove(&k) {
                out.extend(q);
            }
        }
        out
    }
}

fn transfer_statements(
    source: &[crate::ast::Statement],
    target: &mut [crate::ast::Statement],
) -> Vec<String> {
    let commented: Vec<(String, &Comments)> = source
        .iter()
        .filter_map(|s| {
            s.comments()
                .map(|c| (crate::formatter::format_jiku_statement(s), c))
        })
        .collect();
    if commented.is_empty() {
        return Vec::new();
    }
    let mut queue = KeyQueue::new(commented);
    for stmt in target.iter_mut() {
        let key = crate::formatter::format_jiku_statement(stmt);
        if let Some(c) = queue.take(&key) {
            *stmt.comments_mut() = Some(c.clone());
        }
    }
    queue
        .rest()
        .into_iter()
        .flat_map(|c| comment_texts(Some(c)))
        .collect()
}

fn block_all_comments(block: &crate::ast::BlockNode) -> Vec<String> {
    let mut out = comment_texts(block.comments.as_ref());
    for s in &block.statements {
        out.extend(comment_texts(s.comments()));
    }
    for sec in &block.sections {
        out.extend(comment_texts(sec.comments.as_ref()));
        for s in &sec.statements {
            out.extend(comment_texts(s.comments()));
        }
    }
    out
}

fn transfer_block(source: &crate::ast::BlockNode, target: &mut crate::ast::BlockNode) {
    if !block_has_comments(source) {
        return;
    }
    if let Some(c) = &source.comments {
        target.comments = Some(c.clone());
    }
    let mut orphans = transfer_statements(&source.statements, &mut target.statements);
    let source_has_sec_comments = source
        .sections
        .iter()
        .any(|s| s.comments.is_some() || s.statements.iter().any(|st| st.comments().is_some()));
    if source_has_sec_comments {
        let source_sections = crate::diff::assign_section_keys(&source.sections);
        let target_keys: Vec<String> = crate::diff::assign_section_keys(&target.sections)
            .into_iter()
            .map(|(k, _)| k)
            .collect();
        let mut by_key_order = Vec::new();
        let mut by_key: std::collections::HashMap<String, &crate::ast::SectionNode> =
            std::collections::HashMap::new();
        for (k, sec) in source_sections {
            if !by_key.contains_key(&k) {
                by_key_order.push(k.clone());
            }
            by_key.insert(k, sec);
        }
        for (idx, key) in target_keys.iter().enumerate() {
            if let Some(src_sec) = by_key.remove(key) {
                let dst_sec = &mut target.sections[idx];
                if let Some(c) = &src_sec.comments {
                    dst_sec.comments = Some(c.clone());
                }
                let sec_orphans =
                    transfer_statements(&src_sec.statements, &mut dst_sec.statements);
                prepend_leading(&mut dst_sec.comments, &sec_orphans);
            }
        }
        for k in by_key_order {
            if let Some(src_sec) = by_key.remove(&k) {
                orphans.extend(comment_texts(src_sec.comments.as_ref()));
                for st in &src_sec.statements {
                    orphans.extend(comment_texts(st.comments()));
                }
            }
        }
    }
    if !orphans.is_empty() {
        target
            .comments
            .get_or_insert_with(Comments::default)
            .leading
            .extend(orphans);
    }
}

/// Copies comments from a parsed source AST onto a rebuilt target AST by node identity.
pub fn transfer_jiku_comments(source: &DocumentAst, target: &mut DocumentAst) {
    if !has_any_comments(source) {
        return;
    }
    let mut orphans: Vec<String> = Vec::new();
    if let Some(hc) = source.header.as_ref().and_then(|h| h.comments.as_ref()) {
        if let Some(th) = target.header.as_mut() {
            th.comments = Some(hc.clone());
        } else {
            orphans.extend(comment_texts(Some(hc)));
        }
    }
    let commented_props: Vec<(String, &Comments)> = source
        .properties
        .iter()
        .filter_map(|p| p.comments.as_ref().map(|c| (p.key.join("."), c)))
        .collect();
    if !commented_props.is_empty() {
        let mut queue = KeyQueue::new(commented_props);
        for prop in &mut target.properties {
            let key = prop.key.join(".");
            if let Some(c) = queue.take(&key) {
                prop.comments = Some(c.clone());
            }
        }
        orphans.extend(queue.rest().into_iter().flat_map(|c| comment_texts(Some(c))));
    }

    if source.blocks.iter().any(block_has_comments) {
        let items: Vec<(String, &crate::ast::BlockNode)> = source
            .blocks
            .iter()
            .map(|b| (format!("{}#{}", b.block_type, b.id), b))
            .collect();
        let mut queue = KeyQueue::new(items);
        for block in &mut target.blocks {
            let key = format!("{}#{}", block.block_type, block.id);
            if let Some(src_block) = queue.take(&key) {
                transfer_block(src_block, block);
            }
        }
        orphans.extend(queue.rest().into_iter().flat_map(block_all_comments));
    }

    if !orphans.is_empty() {
        if let Some(th) = target.header.as_mut() {
            prepend_leading(&mut th.comments, &orphans);
        } else if let Some(tp) = target.properties.first_mut() {
            prepend_leading(&mut tp.comments, &orphans);
        } else if let Some(tb) = target.blocks.first_mut() {
            prepend_leading(&mut tb.comments, &orphans);
        } else {
            target.trailing_comments = orphans;
        }
    }
    if !source.trailing_comments.is_empty() {
        target
            .trailing_comments
            .extend(source.trailing_comments.iter().cloned());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parser::parse_jiku_core;

    #[test]
    fn attach_and_transfer_preserve_leading_block_and_trailing_comments() {
        let src = "// header note\n[spec C-1] \"Doc\"\n// block note\n[[decision_table #dt]] \"T\"\n| \"A\" => \"B\" |\n| --- => --- |\n| \"1\" => \"2\" |\n// eof note\n";
        let parsed = parse_jiku_core(src);
        assert!(parsed.diagnostics.is_empty());
        assert_eq!(
            parsed
                .ast
                .header
                .as_ref()
                .and_then(|h| h.comments.as_ref())
                .map(|c| c.leading.clone()),
            Some(vec![" header note".to_owned()])
        );
        assert_eq!(
            parsed.ast.blocks[0]
                .comments
                .as_ref()
                .map(|c| c.leading.clone()),
            Some(vec![" block note".to_owned()])
        );
        assert_eq!(
            parsed.ast.trailing_comments,
            vec![" eof note".to_owned()]
        );

        let clean = "[spec C-1] \"Doc\"\n[[decision_table #dt]] \"T\"\n| \"A\" => \"B\" |\n| --- => --- |\n| \"1\" => \"2\" |\n";
        let mut rebuilt = parse_jiku_core(clean).ast;
        transfer_jiku_comments(&parsed.ast, &mut rebuilt);
        assert_eq!(
            rebuilt.blocks[0]
                .comments
                .as_ref()
                .map(|c| c.leading.clone()),
            Some(vec![" block note".to_owned()])
        );
        assert_eq!(rebuilt.trailing_comments, vec![" eof note".to_owned()]);
    }
}

