/**
 * Pure Layer 1 Tree-sitter grammar for Jiku (.jiku).
 *
 * Strictly encodes only Layer 1 structural primitives (spec/grammar.jp.md):
 * - Document header: [spec KEY] "title" { ... }
 * - Block header:    [[type #id]] "title" { ... }
 * - Section header:  [kind #id | "key"] "title" { ... }
 * - Statements:      property, edge (-> / --), pipe_row (| ... => ... |), pipe_sep
 * - Values:          string, fenced_string, number, boolean, null, tbd, reference, symbol, list, tuple, object
 * - Comments:        // ...
 *
 * Intentionally contains zero Layer 3 block names so new block types and x-*
 * extension blocks work without grammar updates (spec/layers.jp.md).
 */
module.exports = grammar({
  name: "jiku",

  extras: ($) => [/[ \t\r\n]+/, $.comment],

  rules: {
    source_file: ($) =>
      seq(
        optional($.document_header),
        repeat($.property_statement),
        repeat($.block),
      ),

    comment: (_) => token(seq("//", /[^\n]*/)),

    document_header: ($) =>
      seq(
        "[",
        "spec",
        field("key", $.identifier),
        "]",
        field("title", $.string),
        optional(field("attrs", $.object)),
      ),

    block: ($) =>
      seq(
        $.block_header,
        repeat($._statement),
        repeat($.section),
      ),

    block_header: ($) =>
      seq(
        "[[",
        field("type", $.identifier),
        field("id", $.anchor_id),
        "]]",
        optional(field("title", $.string)),
        optional(field("attrs", $.object)),
      ),

    section: ($) => seq($.section_header, repeat($._statement)),

    section_header: ($) =>
      seq(
        "[",
        field("kind", $.identifier),
        optional(choice(field("id", $.anchor_id), field("key", $.string))),
        "]",
        optional(field("title", $.string)),
        optional(field("attrs", $.object)),
      ),

    _statement: ($) =>
      choice(
        $.pipe_separator,
        $.pipe_row,
        $.edge_statement,
        $.property_statement,
      ),

    property_statement: ($) =>
      seq(field("key", $.key_path), "=", field("value", $._value)),

    key_path: ($) =>
      seq($._key_segment, repeat(seq(".", $._key_segment))),

    _key_segment: ($) => choice($.identifier, $.string),

    edge_statement: ($) =>
      seq(
        field("from", $.edge_endpoint),
        field("operator", choice("->", "--")),
        field("to", $.edge_endpoint),
        optional(seq(":", field("label", $.string))),
        optional(field("attrs", $.object)),
      ),

    edge_endpoint: ($) =>
      choice(
        "*",
        $.reference,
        $.join_endpoint,
        $.symbol,
      ),

    join_endpoint: ($) =>
      prec.left(
        1,
        seq(
          $.join_item,
          repeat1(seq(choice("&", "|"), $.join_item)),
        ),
      ),

    join_item: ($) =>
      seq(field("id", $.identifier), optional(seq(":", field("exit", $.identifier)))),

    pipe_separator: (_) =>
      token(seq("|", repeat1(seq(/[ \t]*/, /---+/, /[ \t]*/, choice("=>", "|"))))),

    pipe_row: ($) =>
      seq(
        "|",
        $._value,
        repeat(seq("|", $._value)),
        optional(seq("=>", optional(seq($._value, repeat(seq("|", $._value)))))),
        "|",
        optional(field("attrs", $.object)),
      ),

    _value: ($) =>
      choice(
        $.fenced_string,
        $.string,
        $.number,
        $.boolean,
        $.null,
        $.tbd,
        $.reference,
        $.list,
        $.tuple,
        $.object,
        $.symbol,
      ),

    fenced_string: ($) =>
      seq(
        '"""',
        optional(field("lang", $.identifier)),
        /\r?\n/,
        optional(field("content", $.fenced_content)),
        '"""',
      ),

    fenced_content: (_) => repeat1(choice(/[^"]+/, /"[^"]/, /""[^"]/)),

    string: (_) =>
      token(seq('"', repeat(choice(/[^"\\\r\n]+/, /\\["\\/bfnrt]/, /\\u[0-9A-Fa-f]{4}/)), '"')),

    number: (_) =>
      token(/-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/),

    boolean: (_) => choice("true", "false"),

    null: (_) => "null",

    tbd: ($) => prec.right(seq("?", optional(field("note", $.string)))),

    reference: (_) => token(seq("&", /[A-Za-z_][^\s,\]\}\)\{\|"=]*/)),

    list: ($) =>
      seq("[", optional(seq($._value, repeat(seq(",", $._value)), optional(","))), "]"),

    tuple: ($) =>
      seq("(", $._value, repeat1(seq(",", $._value)), optional(","), ")"),

    object: ($) =>
      seq(
        "{",
        optional(seq($.property_entry, repeat(seq(",", $.property_entry)), optional(","))),
        "}",
      ),

    property_entry: ($) =>
      seq(field("key", $.key_path), "=", field("value", $._value)),

    anchor_id: (_) => token(seq("#", /[A-Za-z_][A-Za-z0-9_.-]*/)),

    symbol: (_) => token(/[A-Za-z_][A-Za-z0-9_-]*(?:\.[A-Za-z_][A-Za-z0-9_-]*)*/),

    identifier: (_) => token(/[A-Za-z_][A-Za-z0-9_-]*/),
  },
});
