; extends

((fenced_code_block
  (info_string
    (language) @_lang)
  (code_fence_content) @injection.content)
  (#any-of? @_lang "jiku" "JIKU")
  (#set! injection.language "jiku"))
