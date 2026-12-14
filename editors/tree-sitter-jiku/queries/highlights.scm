; Tree-sitter highlight queries for Jiku (pure Layer 1).

(comment) @comment

(document_header
  "spec" @keyword
  key: (identifier) @module
  title: (string) @string.special)

(block_header
  type: (identifier) @type
  id: (anchor_id) @label
  title: (string)? @string.special)

(section_header
  kind: (identifier) @keyword.directive
  id: (anchor_id)? @label
  key: (string)? @string.special
  title: (string)? @string.special)

(property_statement
  key: (key_path) @property)

(property_entry
  key: (key_path) @property)

(edge_statement
  operator: _ @operator
  label: (string)? @string)

(pipe_separator) @punctuation.delimiter
(pipe_row "=>" @operator)

(string) @string
(fenced_string
  lang: (identifier)? @label) @string
(number) @number
(boolean) @boolean
(null) @constant.builtin
(tbd) @comment.todo
(reference) @constant
(symbol) @variable

[
  "["
  "]"
  "[["
  "]]"
  "{"
  "}"
  "("
  ")"
] @punctuation.bracket

[
  "="
  ","
  ":"
  "|"
] @punctuation.delimiter
