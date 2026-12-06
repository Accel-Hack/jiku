import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { parseSpecJiku } from "../src/specs/jiku";
import { type BlockOf, parseSpecDocument } from "../src/specs/document";
import { documentJsonSchema } from "../src/specs/document-json-schema";
import { collectSpecReferences } from "../src/specs/references";
import { hasReferenceTarget } from "../src/specs/spec-link";

async function loadShowcase() {
  return parseSpecJiku(
    await readFile(
      new URL("../examples/patterns.jiku", import.meta.url),
      "utf8",
    ),
  );
}

test("patterns showcase parses all six cross-cutting blocks and resolves internal references", async () => {
  const page = await loadShowcase();
  expect(page.blocks.map((block) => block.type)).toEqual([
    "permission_matrix",
    "decision_record",
    "config_definitions",
    "checklist",
    "compare",
    "code_tabs",
  ]);
  const refs = collectSpecReferences(page);
  expect(refs.map((ref) => ref.href)).toEqual([
    "spec://PAT-001#adr-approval",
    "spec://PAT-001#rbac",
    "spec://PAT-001#runtime-config",
    "spec://PAT-001#migration-diff",
    "spec://PAT-001#api-examples",
  ]);
  for (const ref of refs) expect(hasReferenceTarget(ref, page)).toBe(true);
});

test("permission_matrix enforces role coverage, conditional justification, and bounds", async () => {
  const page = await loadShowcase();
  const block = page.blocks[0] as BlockOf<"permission_matrix">;
  const makeRoles = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      id: `r${i}`,
      title: `役割${i}`,
    }));
  const makePerms = (count: number) =>
    Object.fromEntries(
      Array.from({ length: count }, (_, i) => [`r${i}`, "allow"]),
    );
  const makeActions = (count: number, perms: Record<string, string>) =>
    Array.from({ length: count }, (_, i) => ({
      action: `操作${i}`,
      permissions: perms,
    }));

  expect(() =>
    parseSpecDocument({ ...page, blocks: [{ ...block, roles: [] }] }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [{ ...block, roles: [block.roles[0], block.roles[0]] }],
    }),
  ).toThrow("重複");
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [
        {
          ...block,
          roles: makeRoles(20),
          actions: makeActions(100, makePerms(20)),
        },
      ],
    }),
  ).not.toThrow();
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [
        {
          ...block,
          roles: makeRoles(21),
          actions: makeActions(1, makePerms(21)),
        },
      ],
    }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [
        {
          ...block,
          roles: makeRoles(1),
          actions: makeActions(101, makePerms(1)),
        },
      ],
    }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [
        {
          ...block,
          roles: makeRoles(1),
          actions: [],
        },
      ],
    }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [
        {
          ...block,
          actions: [
            {
              action: "不正参照",
              permissions: {
                viewer: "allow",
                editor: "allow",
                admin: "allow",
              },
              ref: "javascript:alert(1)",
            },
          ],
        },
      ],
    }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [
        {
          ...block,
          actions: [
            {
              action: "外部・コード参照",
              permissions: {
                viewer: "allow",
                editor: "allow",
                admin: "allow",
              },
              ref: "https://example.test/rule",
            },
            {
              action: "コード参照",
              permissions: {
                viewer: "allow",
                editor: "allow",
                admin: "allow",
              },
              ref: "code://apps/api/src/workspaces/membership.ts#L10-L20",
            },
          ],
        },
      ],
    }),
  ).not.toThrow();
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [
        {
          ...block,
          actions: [{ action: "不足", permissions: { viewer: "allow" } }],
        },
      ],
    }),
  ).toThrow("過不足なく");
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [
        {
          ...block,
          actions: [
            {
              action: "未知",
              permissions: {
                viewer: "allow",
                editor: "allow",
                admin: "allow",
                ghost: "deny",
              },
            },
          ],
        },
      ],
    }),
  ).toThrow("過不足なく");
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [
        {
          ...block,
          actions: [
            {
              action: "条件漏れ",
              permissions: {
                viewer: "deny",
                editor: "conditional",
                admin: "allow",
              },
            },
          ],
        },
      ],
    }),
  ).toThrow("condition");
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [
        {
          ...block,
          actions: [
            {
              action: "不正レベル",
              permissions: {
                viewer: "read",
                editor: "allow",
                admin: "allow",
              },
            },
          ],
        },
      ],
    }),
  ).toThrow();

  // PR 4b: role_conditions covers conditional roles without shared condition
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [
        {
          ...block,
          actions: [
            {
              action: "ロール別条件",
              permissions: {
                viewer: "conditional",
                editor: "conditional",
                admin: "allow",
              },
              role_conditions: {
                viewer: "公開済みのみ",
                editor: "自身が作成したもののみ",
              },
            },
          ],
        },
      ],
    }),
  ).not.toThrow();

  // Shared condition + partial role_conditions override is allowed
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [
        {
          ...block,
          actions: [
            {
              action: "共通条件＋補足",
              permissions: {
                viewer: "conditional",
                editor: "conditional",
                admin: "allow",
              },
              condition: "所属ワークスペース内のみ",
              role_conditions: {
                viewer: "公開済みかつ承認済みに限定",
              },
            },
          ],
        },
      ],
    }),
  ).not.toThrow();

  // Reject: missing role_conditions entry for one of multiple conditional roles (without shared condition)
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [
        {
          ...block,
          actions: [
            {
              action: "片側条件漏れ",
              permissions: {
                viewer: "conditional",
                editor: "conditional",
                admin: "allow",
              },
              role_conditions: {
                viewer: "公開済みのみ",
              },
            },
          ],
        },
      ],
    }),
  ).toThrow("role_conditions");

  const validAction = {
    action: "正常操作",
    permissions: {
      viewer: "allow",
      editor: "allow",
      admin: "allow",
    },
  };
  // Reject: role_conditions key on non-conditional role or unknown role (with valid sibling action to kill every->some)
  for (const badRoleConds of [
    { admin: "管理者は常時可" },
    { viewer: "公開のみ", ghost: "未知ロール" },
  ]) {
    expect(() =>
      parseSpecDocument({
        ...page,
        blocks: [
          {
            ...block,
            actions: [
              validAction,
              {
                action: "不正ロール条件",
                permissions: {
                  viewer: "conditional",
                  editor: "deny",
                  admin: "allow",
                },
                condition: "共通条件",
                role_conditions: badRoleConds,
              },
            ],
          },
        ],
      }),
    ).toThrow("role_conditions のキーには permissions が conditional");
  }
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [
        {
          ...block,
          actions: [
            {
              action: "空ロール条件",
              permissions: {
                viewer: "conditional",
                editor: "deny",
                admin: "allow",
              },
              condition: "共通条件",
              role_conditions: {},
            },
          ],
        },
      ],
    }),
  ).toThrow();
  // Prototype-key safety: role named "toString" marked conditional must NOT pass via Object.prototype.toString
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [
        {
          ...block,
          roles: [
            { id: "toString", title: "閲覧者" },
            { id: "editor", title: "編集者" },
          ],
          actions: [
            {
              action: "プロトタイプキー検査",
              permissions: {
                toString: "conditional",
                editor: "conditional",
              },
              role_conditions: {
                editor: "自身の作成分のみ",
              },
            },
          ],
        },
      ],
    }),
  ).toThrow("role_conditions");
});

test("decision_record enforces superseded_by, alternatives bounds, and reference collection", async () => {
  const page = await loadShowcase();
  const adr = page.blocks[1] as BlockOf<"decision_record">;
  const makeAlts = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      option: `案${i}`,
      reason: `理由${i}`,
    }));

  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [{ ...adr, status: "superseded" }],
    }),
  ).toThrow("superseded_by");
  const superseded = parseSpecDocument({
    ...page,
    blocks: [
      { ...adr, status: "superseded", superseded_by: "spec://PAT-001#rbac" },
    ],
  });
  expect(collectSpecReferences(superseded).map((r) => r.href)).toEqual([
    "spec://PAT-001#rbac",
  ]);
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [
        {
          ...adr,
          status: "superseded",
          superseded_by: "https://example.test/adr",
        },
      ],
    }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [
        {
          ...adr,
          status: "superseded",
          superseded_by: "code://docs/adr/0002.md",
        },
      ],
    }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({ ...page, blocks: [{ ...adr, status: "draft" }] }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({ ...page, blocks: [{ ...adr, consequences: [] }] }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({ ...page, blocks: [{ ...adr, alternatives: [] }] }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [{ ...adr, alternatives: makeAlts(20) }],
    }),
  ).not.toThrow();
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [{ ...adr, alternatives: makeAlts(21) }],
    }),
  ).toThrow();
});

test("config_definitions rejects duplicate keys, secret defaults, and out-of-range item counts", async () => {
  const page = await loadShowcase();
  const cfg = page.blocks[2] as BlockOf<"config_definitions">;
  const makeItems = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      key: `KEY_${i}`,
      kind: "env" as const,
      type: "string",
      required: false,
      description: `説明${i}`,
    }));

  expect(() =>
    parseSpecDocument({ ...page, blocks: [{ ...cfg, items: [] }] }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [{ ...cfg, items: makeItems(100) }],
    }),
  ).not.toThrow();
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [{ ...cfg, items: makeItems(101) }],
    }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [{ ...cfg, items: [cfg.items[0], cfg.items[0]] }],
    }),
  ).toThrow("重複");
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [
        {
          ...cfg,
          items: [
            {
              key: "API_TOKEN",
              kind: "env",
              type: "string",
              required: true,
              secret: true,
              default: "hardcoded",
              description: "API トークン",
            },
          ],
        },
      ],
    }),
  ).toThrow("default");
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [
        {
          ...cfg,
          items: [
            {
              key: "API_TOKEN",
              kind: "env",
              type: "string",
              required: true,
              secret: true,
              values: { dev: "dev-secret", prd: "prd-secret" },
              description: "API トークン",
            },
          ],
        },
      ],
    }),
  ).toThrow("values");
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [
        {
          ...cfg,
          items: [
            {
              key: "CACHE_TTL",
              kind: "setting",
              type: "integer",
              required: false,
              values: {},
              description: "キャッシュ秒数",
            },
          ],
        },
      ],
    }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [
        {
          ...cfg,
          items: [
            {
              key: "CACHE_TTL",
              kind: "setting",
              type: "integer",
              required: false,
              default: "60",
              values: { dev: "10", stg: "60", prd: "300" },
              description: "キャッシュ秒数",
            },
          ],
        },
      ],
    }),
  ).not.toThrow();
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [
        {
          ...cfg,
          items: [
            {
              key: "PUBLIC_FLAG",
              kind: "flag",
              type: "boolean",
              required: false,
              secret: false,
              default: "false",
              description: "公開フラグ",
            },
          ],
        },
      ],
    }),
  ).not.toThrow();
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [
        {
          ...cfg,
          items: [{ ...cfg.items[0], kind: "secret" }],
        },
      ],
    }),
  ).toThrow();
});

test("checklist, compare, and code_tabs validate bounds, uniqueness, and markdown references", async () => {
  const page = await loadShowcase();
  const list = page.blocks[3] as BlockOf<"checklist">;
  const cmp = page.blocks[4] as BlockOf<"compare">;
  const tabs = page.blocks[5] as BlockOf<"code_tabs">;
  const makeChecks = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      id: `chk-${i}`,
      title: `項目${i}`,
    }));
  const makeTabs = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      title: `Tab ${i}`,
      code: `echo ${i}`,
    }));

  expect(() =>
    parseSpecDocument({ ...page, blocks: [{ ...list, items: [] }] }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [{ ...list, items: makeChecks(100) }],
    }),
  ).not.toThrow();
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [{ ...list, items: makeChecks(101) }],
    }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [{ ...list, items: [list.items[0], list.items[0]] }],
    }),
  ).toThrow("重複");
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [
        { ...list, items: [{ ...list.items[0], ref: "file:///etc/hosts" }] },
      ],
    }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [
        {
          ...list,
          items: [
            { ...list.items[0], ref: "https://example.test/checklist" },
            {
              ...list.items[0],
              id: "code-ref-item",
              ref: "code://scripts/check.ts#L5",
            },
          ],
        },
      ],
    }),
  ).not.toThrow();

  expect(() =>
    parseSpecDocument({ ...page, blocks: [{ ...cmp, mode: "pros_cons" }] }),
  ).toThrow();
  const cmpWithLeftRef = parseSpecDocument({
    ...page,
    blocks: [
      {
        ...cmp,
        mode: "do_dont",
        left: { title: "推奨", body: "[権限](spec://PAT-001#rbac)" },
        right: {
          title: "非推奨",
          body: "[設定](spec://PAT-001#runtime-config)",
        },
      },
    ],
  });
  expect(collectSpecReferences(cmpWithLeftRef).map((r) => r.href)).toEqual([
    "spec://PAT-001#rbac",
    "spec://PAT-001#runtime-config",
  ]);

  expect(() =>
    parseSpecDocument({ ...page, blocks: [{ ...tabs, tabs: [] }] }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({ ...page, blocks: [{ ...tabs, tabs: makeTabs(10) }] }),
  ).not.toThrow();
  expect(() =>
    parseSpecDocument({ ...page, blocks: [{ ...tabs, tabs: makeTabs(11) }] }),
  ).toThrow();
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [{ ...tabs, tabs: [tabs.tabs[0], tabs.tabs[0]] }],
    }),
  ).toThrow("重複");
  expect(() =>
    parseSpecDocument({
      ...page,
      blocks: [
        {
          ...tabs,
          tabs: [{ title: "Bad", language: "ts contract-path", code: "1" }],
        },
      ],
    }),
  ).toThrow("言語名");
});

test("documentJsonSchema exposes all six cross-cutting block types and conditional rules", () => {
  type SchemaObj = {
    properties?: {
      type?: { const?: string };
      mode?: { const?: string };
      items?: { items?: { if?: unknown; then?: unknown } };
      actions?: { items?: { if?: unknown; then?: unknown } };
      tables?: {
        items?: {
          properties?: { indexes?: { items?: { oneOf?: unknown } } };
        };
      };
      rules?: {
        items?: {
          required?: string[];
        };
      };
    };
    if?: unknown;
    then?: unknown;
    oneOf?: SchemaObj[];
  };
  const schema = documentJsonSchema as {
    properties: {
      blocks: {
        items: {
          oneOf: SchemaObj[];
        };
      };
    };
  };
  const flattened = schema.properties.blocks.items.oneOf.flatMap((entry) =>
    entry.oneOf ? entry.oneOf : [entry],
  );
  const byType = new Map(
    flattened.map((entry) => [
      entry.properties?.mode?.const
        ? `${entry.properties.type?.const}:${entry.properties.mode.const}`
        : entry.properties?.type?.const,
      entry,
    ]),
  );
  for (const name of [
    "permission_matrix",
    "decision_record",
    "config_definitions",
    "checklist",
    "compare",
    "code_tabs",
  ])
    expect(byType.has(name)).toBe(true);
  expect(
    byType.get("permission_matrix")?.properties?.actions?.items?.if,
  ).toEqual({
    properties: {
      permissions: {
        not: {
          additionalProperties: { not: { const: "conditional" } },
        },
      },
    },
    required: ["permissions"],
  });
  expect(
    byType.get("permission_matrix")?.properties?.actions?.items?.then,
  ).toEqual({
    anyOf: [{ required: ["condition"] }, { required: ["role_conditions"] }],
  });
  expect(byType.get("decision_record")?.if).toEqual({
    properties: { status: { const: "superseded" } },
    required: ["status"],
  });
  expect(byType.get("decision_record")?.then).toEqual({
    required: ["superseded_by"],
  });
  expect(
    byType.get("config_definitions")?.properties?.items?.items?.if,
  ).toEqual({
    properties: { secret: { const: true } },
    required: ["secret"],
  });
  expect(
    byType.get("config_definitions")?.properties?.items?.items?.then,
  ).toEqual({
    not: { anyOf: [{ required: ["default"] }, { required: ["values"] }] },
  });
  const dataModelTables = byType.get("data_model:physical")?.properties?.tables;
  expect(dataModelTables?.items?.properties?.indexes?.items?.oneOf).toEqual([
    { required: ["columns"] },
    { required: ["expression"] },
  ]);
  const decisionRules = byType.get("decision_table")?.properties?.rules;
  expect(decisionRules?.items?.required).toContain("outcomes");
  const adrProps = byType.get("decision_record")?.properties as
    | Record<string, { pattern?: string; description?: string }>
    | undefined;
  expect(adrProps?.superseded_by?.pattern).toContain("spec:\\/\\/");
  const impactProps = byType.get("impact_analysis")?.properties as
    | Record<string, { pattern?: string }>
    | undefined;
  expect(impactProps?.origin?.pattern).toContain("spec:\\/\\/");
  const permActionProps = (
    byType.get("permission_matrix")?.properties?.actions?.items as
      | {
          properties?: Record<
            string,
            { description?: string; pattern?: string }
          >;
        }
      | undefined
  )?.properties;
  expect(permActionProps?.ref?.description).toContain("code://");
  expect(permActionProps?.ref?.pattern).toBeUndefined();
});
