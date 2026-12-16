/**
 * Runs the VS Code extension (editors/vscode) in a real VS Code: the suite in
 * editors/vscode/test/suite.js opens a page, waits for diagnostics from the
 * language server, and formats it.
 *
 * CI runs this under Xvfb with a throwaway profile and workspace.
 *
 *   VSCODE_PATH=/path/to/code bun scripts/vscode-e2e.ts
 *   bun scripts/vscode-e2e.ts        # downloads VS Code into .work/vscode
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const cache = join(root, ".work", "vscode");

function vscodeBinary(): string {
  if (process.env.VSCODE_PATH) return process.env.VSCODE_PATH;
  const app =
    process.platform === "darwin"
      ? join(cache, "Visual Studio Code.app/Contents/MacOS/Code")
      : join(cache, "VSCode-linux-x64/code");
  if (existsSync(app)) return app;
  const target = process.platform === "darwin" ? `darwin-${process.arch === "arm64" ? "arm64" : "x64"}` : "linux-x64";
  const archive = join(cache, process.platform === "darwin" ? "vscode.zip" : "vscode.tar.gz");
  mkdirSync(cache, { recursive: true });
  console.log(`downloading VS Code (${target})…`);
  const run = (cmd: string, args: string[]) => {
    const result = spawnSync(cmd, args, { stdio: "inherit" });
    if (result.status !== 0) throw new Error(`${cmd} failed`);
  };
  run("curl", ["-fsSL", "--retry", "3", "-o", archive, `https://update.code.visualstudio.com/latest/${target}/stable`]);
  if (process.platform === "darwin") run("ditto", ["-x", "-k", archive, cache]);
  else run("tar", ["-xzf", archive, "-C", cache]);
  return app;
}

const valid = `[spec A] "頁"
version = 1

[[acceptance_criteria #body]] "本文"
[scenario] "S"
given = "g"
when = "w"
then = "t"
`;
const page = valid + "ref = &A#none\n";
const unformatted = valid.replace('A] "', 'A]   "').replace("version = 1", "version=1");

mkdirSync(join(root, ".work"), { recursive: true });
const binary = vscodeBinary();
const work = mkdtempSync(join(root, ".work", "vscode-e2e-"));
let status: number | null = null;
try {
  const workspace = join(work, "workspace");
  const userData = join(work, "user-data");
  mkdirSync(workspace);
  mkdirSync(join(userData, "User"), { recursive: true });
  writeFileSync(join(workspace, "A.jiku"), page);
  // The workspace is not the jiku repository, so point the extension at the server.
  writeFileSync(
    join(userData, "User", "settings.json"),
    JSON.stringify({ "jiku.server.path": join(root, "src/tools/lsp.ts"), "workbench.startupEditor": "none" }),
  );
  status = spawnSync(
    binary,
    [
      workspace,
      `--extensionDevelopmentPath=${join(root, "editors/vscode")}`,
      `--extensionTestsPath=${join(root, "editors/vscode/test/suite.js")}`,
      `--user-data-dir=${userData}`,
      `--extensions-dir=${join(work, "extensions")}`,
      "--disable-extensions",
      "--disable-gpu",
      // The throwaway workspace was created above; trust it so the extension runs.
      "--disable-workspace-trust",
      "--skip-welcome",
      "--skip-release-notes",
    ],
    {
      stdio: "inherit",
      env: { ...process.env, JIKU_E2E_PAGE: join(workspace, "A.jiku"), JIKU_E2E_UNFORMATTED: unformatted },
      timeout: 180_000,
    },
  ).status;
} finally {
  rmSync(work, { recursive: true, force: true });
}
console.log(status === 0 ? "VS Code e2e passed" : `VS Code e2e failed (status ${status})`);
if (status !== 0) process.exit(1);
