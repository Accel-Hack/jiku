" Vim / Neovim syntax file for Jiku (.jiku) — Layer 1 syntax only.
if exists("b:current_syntax")
  finish
endif

syn case match

" Comments
syn match jikuComment "//.*$"

" Document header: [spec KEY] "title"
syn match jikuSpecHeader "^\s*\[spec\s\+[A-Za-z][A-Za-z0-9_-]\{0,63}\]" contains=jikuSpecKeyword,jikuSpecKey
syn keyword jikuSpecKeyword spec contained
syn match jikuSpecKey "[A-Za-z][A-Za-z0-9_-]\{0,63}" contained

" Block header: [[type #id]] "title"
syn match jikuBlockHeader "^\s*\[\[[A-Za-z][A-Za-z0-9_-]*\(\s\+#[A-Za-z_][A-Za-z0-9_-]*\)\?\]\]" contains=jikuBlockType,jikuAnchorId
syn match jikuBlockType "\[\[\zs[A-Za-z][A-Za-z0-9_-]*" contained
syn match jikuAnchorId "#[A-Za-z_][A-Za-z0-9_.-]*" contained

" Section header: [kind #id] or [kind "key"]
syn match jikuSectionHeader "^\s*\[[A-Za-z][A-Za-z0-9_-]*\(\s\+\(#[A-Za-z_][A-Za-z0-9_.-]*\|\"[^\"\\]*\"\)\)\?\]" contains=jikuSectionKind,jikuAnchorId,jikuString
syn match jikuSectionKind "\[\zs[A-Za-z][A-Za-z0-9_-]*" contained

" Fenced multiline raw strings
syn region jikuFencedString start='"""[A-Za-z0-9_+-]*' end='^\s*"""' keepend

" Quoted strings with escapes
syn region jikuString start='"' skip='\\"' end='"' contains=jikuEscape
syn match jikuEscape '\\["\\/bfnrt]' contained
syn match jikuEscape '\\u[0-9A-Fa-f]\{4}' contained

" References, TBD, booleans, null, numbers, operators
syn match jikuReference "&[A-Za-z_][^ \t\r\n,\]}){\"|=]*"
syn match jikuTbd "?\(\s\+\"[^\"\\]*\"\)\?"
syn keyword jikuBoolean true false
syn keyword jikuNull null
syn match jikuNumber "\<\-\?\(0\|[1-9][0-9]*\)\(\.[0-9]\+\)\?\([eE][+-]\?[0-9]\+\)\?\>"
syn match jikuOperator "->\|--\|=>\||"
syn match jikuPropertyKey "^\s*[A-Za-z_][A-Za-z0-9_.-]*\ze\s*="

hi def link jikuComment Comment
hi def link jikuSpecKeyword Keyword
hi def link jikuSpecKey Namespace
hi def link jikuBlockType Type
hi def link jikuSectionKind Structure
hi def link jikuAnchorId Tag
hi def link jikuFencedString String
hi def link jikuString String
hi def link jikuEscape SpecialChar
hi def link jikuReference Constant
hi def link jikuTbd Todo
hi def link jikuBoolean Boolean
hi def link jikuNull Constant
hi def link jikuNumber Number
hi def link jikuOperator Operator
hi def link jikuPropertyKey Identifier

let b:current_syntax = "jiku"
