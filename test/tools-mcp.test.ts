import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { JikuMcpServer, MCP_TOOL_DEFINITIONS } from "../src/tools/mcp";

const root = resolve(import.meta.dir, "..");

const sampleJiku = `[spec SHOP] "Shop Rules"
version = 1

[[decision_table #shipping]] "Shipping Fee"
hit_policy = unique
condition_domains.tier = ["pro", "free"]
| "tier" => "fee" |
| --- => --- |
| "pro" => "0" |
| "free" => "5" |

[[api_operation #create_order]] "Create Order"
method = POST
path = "/orders"
[response "201"] "Created"
content."application/json".schema = { type = "object", properties = { id = { type = "string" } } }

[[data_model #orders_db]] "Orders DB"
mode = physical
[table #orders]
primary_key = [id]
| "name" | "type" | "nullable" | "description" |
| --- | --- | --- | --- |
| id | uuid | false | "Order ID" |
`;

test("JikuMcpServer handles initialize, ping, notifications, tools/list, and unknown methods", () => {
  const server = new JikuMcpServer({ version: "2.1.0" });

  const init = server.handleMessage({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-03-26" },
  });
  expect(init?.result).toEqual({
    protocolVersion: "2025-03-26",
    capabilities: { tools: { listChanged: false } },
    serverInfo: { name: "jiku", version: "2.1.0" },
  });

  // Notifications must produce no reply.
  expect(
    server.handleMessage({ jsonrpc: "2.0", method: "notifications/initialized" }),
  ).toBeNull();

  expect(server.handleMessage({ jsonrpc: "2.0", id: 2, method: "ping" })?.result).toEqual({});

  const list = server.handleMessage({ jsonrpc: "2.0", id: 3, method: "tools/list" }) as any;
  expect(list.result.tools.map((t: any) => t.name)).toEqual(
    MCP_TOOL_DEFINITIONS.map((t) => t.name),
  );
  expect(list.result.tools).toHaveLength(6);

  const unknown = server.handleMessage({ jsonrpc: "2.0", id: 4, method: "unknown/op" });
  expect(unknown?.error?.code).toBe(-32601);
});

test("JikuMcpServer executes all 6 tools across .jiku and Markdown inputs", () => {
  const server = new JikuMcpServer();

  // 1. jiku_lint on Markdown with conflict
  const mdConflict = `# Checkout\n\n\`\`\`jiku\n[[decision_table #fee]] "Fee"\nhit_policy = unique\n| "tier" | "total" => "fee" |\n| --- | --- => --- |\n| "pro" | "*" => "0" |\n| "*" | "< 50" => "5" |\n\`\`\`\n`;
  const lintRes = server.handleMessage({
    jsonrpc: "2.0",
    id: 10,
    method: "tools/call",
    params: { name: "jiku_lint", arguments: { source: mdConflict, filename: "checkout.md" } },
  }) as any;
  expect(lintRes.result.isError).toBe(false);
  const lintPayload = JSON.parse(lintRes.result.content[0].text);
  expect(lintPayload.valid).toBe(true);
  expect(lintPayload.warnings.some((w: any) => w.rule === "decision_table_conflict")).toBe(true);

  // 1b. jiku_verify returns formal proofs + CEGIS repairs on conflict and verified on clean spec
  const verifyClean = server.handleMessage({
    jsonrpc: "2.0",
    id: 101,
    method: "tools/call",
    params: { name: "jiku_verify", arguments: { source: sampleJiku } },
  }) as any;
  expect(verifyClean.result.isError).toBe(false);
  expect(verifyClean.result.structuredContent.verdict).toBe("verified");
  expect(verifyClean.result.structuredContent.complete).toBe(true);
  expect(verifyClean.result.structuredContent.decisionTables).toHaveLength(1);

  const verifyConflict = server.handleMessage({
    jsonrpc: "2.0",
    id: 102,
    method: "tools/call",
    params: { name: "jiku_verify", arguments: { source: mdConflict, filename: "checkout.md" } },
  }) as any;
  expect(verifyConflict.result.isError).toBe(false);
  expect(verifyConflict.result.structuredContent.verdict).toBe("failed");
  expect(verifyConflict.result.structuredContent.repairs.length).toBeGreaterThan(0);

  // 2. jiku_diff
  const afterJiku = sampleJiku.replace('| "free" => "5" |', '| "free" => "8" |');
  const diffRes = server.handleMessage({
    jsonrpc: "2.0",
    id: 11,
    method: "tools/call",
    params: { name: "jiku_diff", arguments: { before: sampleJiku, after: afterJiku } },
  }) as any;
  expect(diffRes.result.isError).toBe(false);
  const diffPayload = JSON.parse(diffRes.result.content[0].text);
  expect(diffPayload.hasChanges).toBe(true);

  // 3. jiku_format on Markdown
  const fmtRes = server.handleMessage({
    jsonrpc: "2.0",
    id: 12,
    method: "tools/call",
    params: {
      name: "jiku_format",
      arguments: {
        source: `# Keep\n\n\`\`\`jiku\n[[decision_table #fee]]   "Fee"\nhit_policy=unique\n|"tier"=>"fee"|\n|---=>---|\n|"pro"=>"0"|\n\`\`\`\n`,
        filename: "keep.md",
      },
    },
  }) as any;
  expect(fmtRes.result.isError).toBe(false);
  expect(fmtRes.result.content[0].text).toStartWith("# Keep\n\n```jiku\n");
  expect(fmtRes.result.content[0].text).toContain("hit_policy = unique");

  // 4. jiku_export (openapi, sql, oracle)
  for (const [target, needle] of [
    ["openapi", "openapi: 3.1.0"],
    ["sql", "CREATE TABLE"],
    ["oracle", '"specKey": "SHOP"'],
  ] as const) {
    const expRes = server.handleMessage({
      jsonrpc: "2.0",
      id: 13,
      method: "tools/call",
      params: { name: "jiku_export", arguments: { source: sampleJiku, target } },
    }) as any;
    expect(expRes.result.isError).toBe(false);
    expect(expRes.result.content[0].text).toContain(needle);
  }

  // 5. jiku_render_svg on both .jiku and .md
  const svgRes = server.handleMessage({
    jsonrpc: "2.0",
    id: 14,
    method: "tools/call",
    params: { name: "jiku_render_svg", arguments: { source: mdConflict, filename: "checkout.md" } },
  }) as any;
  expect(svgRes.result.isError).toBe(false);
  const svgs = JSON.parse(svgRes.result.content[0].text);
  expect(svgs).toHaveLength(1);
  expect(svgs[0].svg).toContain("<svg ");
});

test("official AI coding agent SKILL.md has valid YAML frontmatter and documents all 6 MCP tools", () => {
  const skillText = readFileSync(
    join(root, "skills/jiku-spec-verification/SKILL.md"),
    "utf8",
  );
  const fm = /^---\n([\s\S]*?)\n---\n/.exec(skillText);
  expect(fm).not.toBeNull();
  expect(fm![1]).toContain("name: jiku-spec-verification");
  expect(fm![1]).toContain("description:");
  for (const tool of MCP_TOOL_DEFINITIONS) {
    expect(skillText).toContain(tool.name);
  }
  for (const block of [
    "state_transitions",
    "decision_table",
    "permission_matrix",
    "acceptance_criteria",
    "api_operation",
    "data_model",
  ]) {
    expect(skillText).toContain(block);
  }
});
