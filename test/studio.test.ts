import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  renderStudioHtml,
  resolveWorkspacePath,
  startStudioServer,
} from "../src/tools/studio";

const SAMPLE_JIKU = `[spec SHOP] "Shipping"
version = 1

[[decision_table #shipping]] "Shipping Fee"
hit_policy = unique
condition_domains.tier = ["pro", "free"]
condition_domains.total = [< 50, >= 50]
| "tier" | "total" => "fee" |
| --- | --- => --- |
| "pro" | "*" => "free" |
| "free" | >= 50 => "free" |
| "free" | < 50 => "$5" |
`;

const SAMPLE_MD = `# Policy

Human-written rationale that stays untouched.

\`\`\`jiku
[[decision_table #shipping]] "Shipping Fee"
hit_policy = unique
| "tier" => "fee" |
| --- => --- |
| "pro" => "free" |
| "free" => "$5" |
\`\`\`
`;

describe("jiku studio local loopback server", () => {
  test("studio browser bundle asset exists and studio HTML embeds CSRF meta", () => {
    const asset = resolve(import.meta.dir, "../assets/studio/studio.js");
    expect(existsSync(asset)).toBe(true);
    expect(readFileSync(asset, "utf8").length).toBeGreaterThan(10_000);

    const html = renderStudioHtml("deadbeef1234", "ja");
    expect(html).toContain('meta name="jiku-studio-token" content="deadbeef1234"');
    expect(html).toContain('meta name="jiku-studio-locale" content="ja"');
    expect(html).toContain('/assets/studio.js');
  });

  test("rejects traversal, absolute paths, and non-spec extensions in resolveWorkspacePath", () => {
    const root = mkdtempSync(join(tmpdir(), "jiku-studio-path-"));
    try {
      writeFileSync(join(root, "ok.jiku"), SAMPLE_JIKU, "utf8");
      writeFileSync(join(root, "secret.env"), "SECRET=1", "utf8");

      expect(resolveWorkspacePath(root, "ok.jiku", { mustExist: true })).not.toBeNull();
      expect(resolveWorkspacePath(root, "../outside.jiku")).toBeNull();
      expect(resolveWorkspacePath(root, "sub/../../outside.jiku")).toBeNull();
      expect(resolveWorkspacePath(root, "/etc/passwd")).toBeNull();
      expect(resolveWorkspacePath(root, "C:\\windows\\system.jiku")).toBeNull();
      expect(resolveWorkspacePath(root, "secret.env")).toBeNull();
      expect(resolveWorkspacePath(root, "ok.jiku\0.md")).toBeNull();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("serves Studio UI, lists specs, enforces CSRF & traversal guards, loads git HEAD baseline, and saves atomically", async () => {
    const root = mkdtempSync(join(tmpdir(), "jiku-studio-e2e-"));
    try {
      mkdirSync(join(root, "specs"), { recursive: true });
      writeFileSync(join(root, "specs", "shipping.jiku"), SAMPLE_JIKU, "utf8");
      writeFileSync(join(root, "policy.md"), SAMPLE_MD, "utf8");
      writeFileSync(join(root, "README.md"), "# Plain markdown without jiku\n", "utf8");

      // Commit initial state in a local git repo so baselineSource is returned
      execFileSync("git", ["init", "-q"], { cwd: root });
      execFileSync("git", ["config", "user.email", "test@jiku.local"], { cwd: root });
      execFileSync("git", ["config", "user.name", "Jiku Test"], { cwd: root });
      execFileSync("git", ["add", "."], { cwd: root });
      execFileSync("git", ["commit", "-q", "-m", "init"], { cwd: root });

      const studio = await startStudioServer({
        rootDir: root,
        port: 0,
        locale: "en",
        noOpen: true,
      });

      try {
        expect(studio.url.startsWith("http://127.0.0.1:")).toBe(true);
        expect(studio.filesCount).toBe(2);

        // 1. HTML, studio.js, and WASM assets serve cleanly
        const htmlRes = await fetch(`${studio.url}/`);
        expect(htmlRes.status).toBe(200);
        const html = await htmlRes.text();
        expect(html).toContain(studio.token);

        const jsRes = await fetch(`${studio.url}/assets/studio.js`);
        expect(jsRes.status).toBe(200);
        expect((await jsRes.text()).length).toBeGreaterThan(10_000);

        const wasmRes = await fetch(`${studio.url}/assets/jiku_wasm.wasm`);
        expect(wasmRes.status).toBe(200);
        const wasmBytes = new Uint8Array(await wasmRes.arrayBuffer());
        expect(wasmBytes[0]).toBe(0x00);
        expect(wasmBytes[1]).toBe(0x61); // '\0asm'

        // 2. File listing includes .jiku & embedded-jiku .md only
        const listRes = await fetch(`${studio.url}/api/files`);
        expect(listRes.status).toBe(200);
        const listJson = (await listRes.json()) as {
          files: { path: string; kind: string }[];
        };
        expect(listJson.files).toEqual([
          { path: "policy.md", kind: "markdown" },
          { path: "specs/shipping.jiku", kind: "jiku" },
        ]);

        // 3. Reading a file returns source + Git HEAD baselineSource
        const readRes = await fetch(
          `${studio.url}/api/file?path=${encodeURIComponent("specs/shipping.jiku")}`,
        );
        expect(readRes.status).toBe(200);
        const readJson = (await readRes.json()) as {
          path: string;
          source: string;
          baselineSource: string | null;
        };
        expect(readJson.path).toBe("specs/shipping.jiku");
        expect(readJson.source).toBe(SAMPLE_JIKU);
        expect(readJson.baselineSource).toBe(SAMPLE_JIKU);

        // 4. Traversal attempts on GET and POST return 403
        const travGet = await fetch(`${studio.url}/api/file?path=..%2Fetc%2Fpasswd`);
        expect(travGet.status).toBe(403);

        // 5. POST /api/file without CSRF token or with wrong token returns 403
        const noTok = await fetch(`${studio.url}/api/file`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ path: "specs/shipping.jiku", source: SAMPLE_JIKU }),
        });
        expect(noTok.status).toBe(403);

        const badTok = await fetch(`${studio.url}/api/file`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Jiku-Studio-Token": "00000000000000000000000000000000",
          },
          body: JSON.stringify({ path: "specs/shipping.jiku", source: SAMPLE_JIKU }),
        });
        expect(badTok.status).toBe(403);

        // 6. Authenticated POST /api/file saves atomically and preserves prose
        const updatedMd = SAMPLE_MD.replace('"$5"', '"$7"');
        const saveRes = await fetch(`${studio.url}/api/file`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Jiku-Studio-Token": studio.token,
          },
          body: JSON.stringify({ path: "policy.md", source: updatedMd }),
        });
        expect(saveRes.status).toBe(200);
        expect(readFileSync(join(root, "policy.md"), "utf8")).toBe(updatedMd);

        // 7. POST /api/new creates starter spec and returns 409 on duplicate
        const newRes = await fetch(`${studio.url}/api/new`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Jiku-Studio-Token": studio.token,
          },
          body: JSON.stringify({ path: "specs/flow.jiku", template: "state_transitions" }),
        });
        expect(newRes.status).toBe(201);
        expect(readFileSync(join(root, "specs", "flow.jiku"), "utf8")).toContain(
          "[[state_transitions #lifecycle]]",
        );

        const dupRes = await fetch(`${studio.url}/api/new`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Jiku-Studio-Token": studio.token,
          },
          body: JSON.stringify({ path: "specs/flow.jiku" }),
        });
        expect(dupRes.status).toBe(409);
      } finally {
        await studio.close();
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
