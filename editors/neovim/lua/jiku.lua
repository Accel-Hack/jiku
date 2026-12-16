-- Neovim (0.9 or later) support for .jiku files and Markdown-embedded ```jiku
-- blocks: diagnostics while typing, formatting (vim.lsp.buf.format), completion,
-- hover, and go-to-definition from the jiku language server (spec/tooling.en.md 7).
-- Uses the built-in LSP client; no plugin manager needed.
--
--   vim.opt.runtimepath:append("/path/to/jiku/editors/neovim")
--   require("jiku").setup()                       -- finds workspace LSP or native `jiku lsp`
--   require("jiku").setup({ cmd = { "bun", "/path/to/jiku/src/tools/lsp.ts" } })
local M = {}

-- Where the JS/TS server script can live, relative to a directory above the file.
local candidates = {
  "node_modules/@jiku-lang/jiku/dist/tools/lsp.js",
  "node_modules/@jiku-lang/jiku/src/tools/lsp.ts",
  "src/tools/lsp.ts",
}

local function is_jiku_package(dir)
  local file = io.open(dir .. "/package.json", "r")
  if not file then return false end
  local text = file:read("*a")
  file:close()
  return text:find('"name"%s*:%s*"@jiku%-lang/jiku"') ~= nil
end

local function buffer_has_jiku_fence(bufnr)
  local lines = vim.api.nvim_buf_get_lines(bufnr, 0, -1, false)
  for _, line in ipairs(lines) do
    if line:match("^%s*```+%s*[Jj][Ii][Kk][Uu]%f[%W]") or line:match("^%s*~~~+%s*[Jj][Ii][Kk][Uu]%f[%W]") then
      return true
    end
  end
  return false
end

--- The server script for a file: the nearest directory above it that has
--- @jiku-lang/jiku installed or is the jiku repository.
function M.find_server(path)
  for dir in vim.fs.parents(path) do
    for i, candidate in ipairs(candidates) do
      local script = dir .. "/" .. candidate
      local is_repo_local = candidate == "src/tools/lsp.ts"
      if (vim.uv or vim.loop).fs_stat(script) and (not is_repo_local or is_jiku_package(dir)) then
        return script
      end
    end
  end
  return nil
end

local function resolve_cmd(path, opts)
  if opts.cmd then return opts.cmd end
  local script = M.find_server(path)
  if script then
    local is_js = script:match("%.js$") ~= nil
    local runtime = opts.runtime or (is_js and "node" or "bun")
    return { runtime, script }
  end
  if vim.fn.executable("jiku") == 1 then
    return { "jiku", "lsp" }
  end
  return nil
end

function M.setup(opts)
  opts = opts or {}
  vim.filetype.add({ extension = { jiku = "jiku" } })
  local group = vim.api.nvim_create_augroup("jiku", { clear = true })
  vim.api.nvim_create_autocmd("FileType", {
    pattern = { "jiku", "markdown" },
    group = group,
    callback = function(args)
      local is_markdown = vim.bo[args.buf].filetype == "markdown"
      if is_markdown and not buffer_has_jiku_fence(args.buf) then
        return
      end
      if not is_markdown then
        vim.bo[args.buf].commentstring = "// %s"
      end
      local path = vim.api.nvim_buf_get_name(args.buf)
      local cmd = resolve_cmd(path, opts)
      if not cmd then
        if not is_markdown then
          vim.notify("jiku: language server not found; install `jiku` or pass setup({ cmd = ... })", vim.log.levels.WARN)
        end
        return
      end
      local manifest = vim.fs.find("jiku.json", { path = path, upward = true })[1]
      vim.lsp.start({
        name = "jiku",
        cmd = cmd,
        -- Prefer ancestor jiku.json if present; else the edited file's directory (tooling.md 7).
        root_dir = manifest and vim.fs.dirname(manifest) or vim.fs.dirname(path),
      }, { bufnr = args.buf })
    end,
  })
end

return M
