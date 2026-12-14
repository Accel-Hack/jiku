-- Neovim (0.9 or later) support for .jiku files: diagnostics while typing and
-- formatting (vim.lsp.buf.format), from the jiku language server
-- (spec/tooling.en.md 7). Uses the built-in LSP client; no plugin needed.
--
--   vim.opt.runtimepath:append("/path/to/jiku/editors/neovim")
--   require("jiku").setup()                       -- finds the server
--   require("jiku").setup({ cmd = { "bun", "/path/to/jiku/src/tools/lsp.ts" } })
local M = {}

-- Where the server script can live, relative to a directory above the file.
local candidates = {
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

--- The server script for a file: the nearest directory above it that has
--- @jiku-lang/jiku installed or is the jiku repository.
function M.find_server(path)
  for dir in vim.fs.parents(path) do
    for i, candidate in ipairs(candidates) do
      local script = dir .. "/" .. candidate
      if (vim.uv or vim.loop).fs_stat(script) and (i == 1 or is_jiku_package(dir)) then return script end
    end
  end
  return nil
end

function M.setup(opts)
  opts = opts or {}
  vim.filetype.add({ extension = { jiku = "jiku" } })
  vim.api.nvim_create_autocmd("FileType", {
    pattern = "jiku",
    group = vim.api.nvim_create_augroup("jiku", { clear = true }),
    callback = function(args)
      vim.bo[args.buf].commentstring = "// %s"
      local path = vim.api.nvim_buf_get_name(args.buf)
      local cmd = opts.cmd
      if not cmd then
        local script = M.find_server(path)
        if not script then
          vim.notify("jiku: language server not found; pass setup({ cmd = ... })", vim.log.levels.WARN)
          return
        end
        cmd = { opts.runtime or "bun", script }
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
