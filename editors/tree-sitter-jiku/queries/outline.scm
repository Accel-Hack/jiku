; Outline queries for editors supporting Tree-sitter symbol trees (Zed, Helix, Neovim).

(document_header
  key: (identifier) @name
  title: (string) @context) @item

(block_header
  type: (identifier) @context
  id: (anchor_id) @name) @item

(section_header
  kind: (identifier) @context
  id: (anchor_id) @name) @item
