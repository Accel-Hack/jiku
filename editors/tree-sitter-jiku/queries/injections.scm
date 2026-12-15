; Inject embedded languages inside triple-quoted fenced strings ("""markdown, """html, """mermaid, etc.).

((fenced_string
  lang: (identifier) @injection.language
  content: (fenced_content) @injection.content))
