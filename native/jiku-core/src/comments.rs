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

pub fn attach_jiku_comments(ast: &mut DocumentAst, comments: &[Comment]) {
    if comments.is_empty() {
        return;
    }
    let anchors = collect_anchors(ast);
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
}
