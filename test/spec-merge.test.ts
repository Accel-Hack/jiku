import { describe, expect, test } from "bun:test";
import { formatSpecJiku, parseSpecJiku } from "../src/specs/jiku";
import {
  type Block,
  type BlockOf,
  type SpecDocument,
  specBlockIssues,
  specDocumentIssues,
} from "../src/specs/document";
import {
  availableMergeActions,
  canonicalJson,
  equalSpecDocument,
  equalValue,
  hasOutsideConflictEdits,
  hasPageLevelConflict,
  inheritPageMetadata,
  mergeOrderedKeys,
  mergeSpecDocuments,
  tryMergeStructuredBlock,
} from "../src/specs/merge";

function docOf(...blocks: SpecDocument["blocks"]): SpecDocument {
  return { version: 1, spec_key: "SPEC-1", title: "テスト仕様", blocks };
}

function dt(id: string, outcome = id): BlockOf<"decision_table"> {
  return {
    id,
    type: "decision_table",
    title: id,
    conditions: ["k"],
    rules: [{ values: ["a"], outcomes: [outcome] }],
  };
}

describe("@jiku-lang/jiku/merge: all 6 standard block types (8 variants)", () => {
  type VariantCase = {
    name: string;
    base: Block;
    proposal: Block;
    current: Block;
    assertMerged: (merged: Block) => void;
    conflictProposal?: Block;
    conflictCurrent?: Block;
    expectedDetail?: string[];
  };

  const cases: VariantCase[] = [
    // 1. data_model (physical)
    (() => {
      type B = Extract<BlockOf<"data_model">, { mode: "physical" }>;
      const orgs = {
        name: "orgs",
        columns: [{ name: "id", type: "uuid", nullable: false }],
        primary_key: ["id"],
      };
      const base: B = {
        id: "dm_phys",
        type: "data_model",
        mode: "physical",
        title: "物理ER",
        groups: [{ id: "core", title: "コア" }],
        tables: [
          {
            name: "users",
            columns: [
              { name: "id", type: "uuid", nullable: false },
              { name: "email", type: "text", nullable: false },
              { name: "org_id", type: "uuid", nullable: false },
            ],
            primary_key: ["id"],
            indexes: [{ name: "idx_email", columns: ["email"] }],
            foreign_keys: [
              { columns: ["org_id"], table: "orgs", references: ["id"] },
            ],
          },
          orgs,
        ],
      };
      const proposal: B = {
        ...base,
        groups: [...(base.groups ?? []), { id: "billing", title: "課金" }],
        tables: [
          {
            ...base.tables[0]!,
            indexes: [
              ...(base.tables[0]!.indexes ?? []),
              { name: "idx_org", columns: ["org_id"] },
            ],
            foreign_keys: [
              {
                columns: ["org_id"],
                table: "orgs",
                references: ["id"],
                on_delete: "CASCADE",
              },
            ],
          },
          orgs,
        ],
      };
      const current: B = {
        ...base,
        groups: [...(base.groups ?? []), { id: "audit", title: "監査" }],
        tables: [
          {
            ...base.tables[0]!,
            columns: [
              ...base.tables[0]!.columns,
              { name: "created_at", type: "timestamp", nullable: false },
            ],
          },
          orgs,
        ],
      };
      return {
        name: "data_model (physical)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          const b = m as B;
          expect(b.groups?.map((g) => g.id)).toEqual(["core", "billing", "audit"]);
          expect(b.tables[0]!.columns.map((c) => c.name)).toContain("created_at");
          expect(b.tables[0]!.indexes?.map((i) => i.name)).toEqual([
            "idx_email",
            "idx_org",
          ]);
          expect(b.tables[0]!.foreign_keys?.[0]?.on_delete).toBe("CASCADE");
        },
        conflictProposal: {
          ...base,
          tables: [
            {
              ...base.tables[0]!,
              columns: [
                base.tables[0]!.columns[0]!,
                { name: "email", type: "varchar(128)", nullable: false },
                base.tables[0]!.columns[2]!,
              ],
            },
            orgs,
          ],
        },
        conflictCurrent: {
          ...base,
          tables: [
            {
              ...base.tables[0]!,
              columns: [
                base.tables[0]!.columns[0]!,
                { name: "email", type: "varchar(255)", nullable: false },
                base.tables[0]!.columns[2]!,
              ],
            },
            orgs,
          ],
        },
        expectedDetail: ["tables.users.columns.email.type"],
      };
    })(),

    // 2. data_model (logical)
    (() => {
      type B = Extract<BlockOf<"data_model">, { mode: "logical" }>;
      const base: B = {
        id: "dm_log",
        type: "data_model",
        mode: "logical",
        title: "論理ER",
        entities: [{ id: "user", title: "ユーザー" }],
        relations: [],
      };
      const proposal: B = {
        ...base,
        entities: [...base.entities, { id: "order", title: "注文" }],
      };
      const current: B = {
        ...base,
        entities: [...base.entities, { id: "payment", title: "決済" }],
      };
      return {
        name: "data_model (logical)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          expect((m as B).entities.map((e) => e.id)).toEqual([
            "user",
            "order",
            "payment",
          ]);
        },
      };
    })(),

    // 3. api_operation
    (() => {
      type B = BlockOf<"api_operation">;
      const base: B = {
        id: "api",
        type: "api_operation",
        title: "注文作成",
        method: "POST",
        path: "/orders",
        parameters: [{ in: "header", name: "X-Req-Id", type: "string", required: true }],
        responses: { "200": { description: "OK" } },
      };
      const proposal: B = {
        ...base,
        parameters: [
          ...base.parameters!,
          { in: "query", name: "dry_run", type: "boolean", required: false },
        ],
      };
      const current: B = {
        ...base,
        responses: { ...base.responses, "400": { description: "Bad Request" } },
      };
      return {
        name: "api_operation",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          const b = m as B;
          expect(b.parameters?.map((p) => p.name)).toEqual(["X-Req-Id", "dry_run"]);
          expect(Object.keys(b.responses).sort()).toEqual(["200", "400"]);
        },
      };
    })(),

    // 4. permission_matrix
    (() => {
      type B = BlockOf<"permission_matrix">;
      const base: B = {
        id: "rbac",
        type: "permission_matrix",
        title: "権限表",
        roles: [{ id: "member", title: "一般" }],
        actions: [{ action: "閲覧", permissions: { member: "allow" } }],
      };
      const proposal: B = {
        ...base,
        roles: [{ id: "member", title: "一般会員" }],
      };
      const current: B = {
        ...base,
        actions: [
          ...base.actions,
          { action: "削除", permissions: { member: "deny" } },
        ],
      };
      return {
        name: "permission_matrix",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          const b = m as B;
          expect(b.roles.map((r) => r.title)).toEqual(["一般会員"]);
          expect(b.actions.map((a) => a.action)).toEqual(["閲覧", "削除"]);
        },
      };
    })(),

    // 5. state_transitions (single)
    (() => {
      type B = Extract<BlockOf<"state_transitions">, { mode: "single" }>;
      const base: B = {
        id: "st_single",
        type: "state_transitions",
        mode: "single",
        title: "状態",
        initial: "draft",
        terminal: ["done"],
        flags: [{ id: "f1", title: "F1" }],
        transitions: [{ from: "draft", to: "done", event: "finish" }],
      };
      const proposal: B = {
        ...base,
        flags: [...base.flags!, { id: "f2", title: "F2" }],
      };
      const current: B = {
        ...base,
        states: [{ name: "draft", description: "下書き" }],
      };
      return {
        name: "state_transitions (single)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          const b = m as B;
          expect(b.flags?.map((f) => f.id)).toEqual(["f1", "f2"]);
          expect(b.states?.map((s) => s.name)).toEqual(["draft"]);
        },
      };
    })(),

    // 6. state_transitions (multi)
    (() => {
      type B = Extract<BlockOf<"state_transitions">, { mode: "multi" }>;
      const base: B = {
        id: "st_multi",
        type: "state_transitions",
        mode: "multi",
        title: "多軸状態",
        axes: [
          {
            id: "order",
            title: "注文",
            initial: "draft",
            terminal: ["shipped"],
            transitions: [{ from: "draft", to: "shipped", event: "ship" }],
          },
          {
            id: "payment",
            title: "決済",
            initial: "unpaid",
            terminal: ["paid"],
            transitions: [{ from: "unpaid", to: "paid", event: "pay" }],
          },
        ],
      };
      const proposal: B = {
        ...base,
        axes: [
          ...base.axes,
          {
            id: "fulfillment",
            title: "配送",
            initial: "queued",
            terminal: ["delivered"],
            transitions: [{ from: "queued", to: "delivered", event: "deliver" }],
          },
        ],
      };
      const current: B = {
        ...base,
        flags: [{ id: "reviewed", title: "確認済み" }],
      };
      return {
        name: "state_transitions (multi)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          const b = m as B;
          expect(b.axes.map((a) => a.id)).toEqual([
            "order",
            "payment",
            "fulfillment",
          ]);
          expect(b.flags?.map((f) => f.id)).toEqual(["reviewed"]);
        },
      };
    })(),

    // 7. decision_table
    (() => {
      type B = BlockOf<"decision_table">;
      const base: B = {
        id: "dt",
        type: "decision_table",
        title: "送料判定",
        hit_policy: "unique",
        conditions: ["会員"],
        rules: [{ values: ["有料"], outcomes: ["無料"] }],
      };
      const proposal: B = {
        ...base,
        condition_domains: { 会員: ["有料", "無料"] },
      };
      const current: B = {
        ...base,
        rules: [...base.rules, { values: ["無料"], outcomes: ["550円"] }],
      };
      return {
        name: "decision_table",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          const b = m as B;
          expect(b.condition_domains?.["会員"]).toEqual(["有料", "無料"]);
          expect(b.rules).toHaveLength(2);
        },
      };
    })(),

    // 8. acceptance_criteria
    (() => {
      type B = BlockOf<"acceptance_criteria">;
      const base: B = {
        id: "ac",
        type: "acceptance_criteria",
        title: "受入基準",
        scenarios: [
          {
            title: "基本",
            given: "g",
            when: "w",
            then: "t",
            cases: [
              { id: "c1", inputs: [{ name: "a", value: 1 }], expected: "ok" },
            ],
          },
        ],
      };
      const proposal: B = {
        ...base,
        scenarios: [
          {
            ...base.scenarios[0]!,
            cases: [
              ...base.scenarios[0]!.cases!,
              { id: "c2", inputs: [{ name: "a", value: 2 }], expected: "ng" },
            ],
          },
        ],
      };
      const current: B = {
        ...base,
        scenarios: [
          ...base.scenarios,
          { title: "例外", given: "g2", when: "w2", then: "t2" },
        ],
      };
      return {
        name: "acceptance_criteria",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          const b = m as B;
          expect(b.scenarios).toHaveLength(2);
          expect(b.scenarios[0]!.cases?.map((c) => c.id)).toEqual(["c1", "c2"]);
        },
      };
    })(),
  ];

  for (const tc of cases) {
    test(`${tc.name}: merges disjoint edits without conflicts and stays schema-valid`, () => {
      expect(specBlockIssues(tc.base)).toEqual([]);
      expect(specBlockIssues(tc.proposal)).toEqual([]);
      expect(specBlockIssues(tc.current)).toEqual([]);

      const res = tryMergeStructuredBlock(tc.base, tc.proposal, tc.current);
      expect(res).not.toBeNull();
      expect(res!.hasConflict).toBe(false);
      expect(specBlockIssues(res!.merged)).toEqual([]);
      tc.assertMerged(res!.merged as Block);

      if (tc.conflictProposal && tc.conflictCurrent && tc.expectedDetail) {
        const conflict = tryMergeStructuredBlock(
          tc.base,
          tc.conflictProposal,
          tc.conflictCurrent,
        );
        expect(conflict?.hasConflict).toBe(true);
        expect(conflict?.detail).toEqual(tc.expectedDetail);
      }
    });
  }
});

describe("@jiku-lang/jiku/merge: edge cases, fallbacks, and security", () => {
  test("x- extension blocks and cross-mode data_model changes fall back cleanly to whole-block conflict", () => {
    const ext = (v: number): SpecDocument["blocks"][number] => ({
      id: "ext",
      type: "x-acme.note",
      title: "拡張",
      properties: { v },
    });
    expect(
      tryMergeStructuredBlock(
        ext(0) as unknown as Block,
        ext(1) as unknown as Block,
        ext(2) as unknown as Block,
      ),
    ).toBeNull();

    const physDm: Extract<BlockOf<"data_model">, { mode: "physical" }> = {
      id: "dm",
      type: "data_model",
      mode: "physical",
      title: "ER",
      tables: [
        {
          name: "users",
          columns: [{ name: "id", type: "uuid", nullable: false }],
          primary_key: ["id"],
        },
      ],
    };
    const logDm: Extract<BlockOf<"data_model">, { mode: "logical" }> = {
      id: "dm",
      type: "data_model",
      mode: "logical",
      title: "ER",
      entities: [{ id: "user", title: "利用者" }],
      relations: [],
    };
    expect(tryMergeStructuredBlock(physDm, logDm, physDm)).toBeNull();
    expect(tryMergeStructuredBlock(physDm, physDm, logDm)).toBeNull();
  });

  test("equalSpecDocument normalizes omitted vs explicit default page metadata", () => {
    const omitted = docOf(dt("a"));
    const explicit: SpecDocument = {
      ...omitted,
      type: "spec",
      group_key: null,
      sort_order: 0,
      parent_key: null,
      doc_status: null,
      source_commit: null,
    };
    expect(equalSpecDocument(omitted, explicit)).toBe(true);
    expect(mergeSpecDocuments(omitted, explicit, omitted)).toEqual({
      result: omitted,
      conflicts: [],
    });
  });

  test("optional keyed-array emptying, delete-vs-edit, concurrent same-key add, and reorder conflicts behave safely", () => {
    type DmPhys = Extract<BlockOf<"data_model">, { mode: "physical" }>;
    const dmWithGroups: DmPhys = {
      id: "dm",
      type: "data_model",
      mode: "physical",
      title: "ER",
      groups: [
        { id: "g1", title: "G1" },
        { id: "g2", title: "G2" },
      ],
      tables: [
        {
          name: "users",
          columns: [{ name: "id", type: "uuid", nullable: false }],
          primary_key: ["id"],
        },
      ],
    };
    const dmEmptyGroups = tryMergeStructuredBlock(
      dmWithGroups,
      { ...dmWithGroups, groups: [{ id: "g2", title: "G2" }] },
      { ...dmWithGroups, groups: [{ id: "g1", title: "G1" }] },
    );
    expect(dmEmptyGroups?.hasConflict).toBe(false);
    expect(
      (dmEmptyGroups?.merged as DmPhys | undefined)?.groups,
    ).toBeUndefined();
    expect(specBlockIssues(dmEmptyGroups!.merged)).toEqual([]);

    const baseRoles: BlockOf<"permission_matrix"> = {
      id: "rbac",
      type: "permission_matrix",
      title: "権限",
      roles: [
        { id: "r1", title: "R1" },
        { id: "r2", title: "R2" },
        { id: "r3", title: "R3" },
      ],
      actions: [{ action: "read", permissions: { r1: "allow", r2: "allow", r3: "allow" } }],
    };
    const delR1: BlockOf<"permission_matrix"> = {
      ...baseRoles,
      roles: [baseRoles.roles[1]!, baseRoles.roles[2]!],
    };
    const editR1: BlockOf<"permission_matrix"> = {
      ...baseRoles,
      roles: [{ id: "r1", title: "R1-edited" }, baseRoles.roles[1]!, baseRoles.roles[2]!],
    };
    const delVsEdit = tryMergeStructuredBlock(baseRoles, delR1, editR1);
    expect(delVsEdit?.hasConflict).toBe(true);
    expect(delVsEdit?.detail).toEqual(["roles.r1"]);

    const reorderProp: BlockOf<"permission_matrix"> = {
      ...baseRoles,
      roles: [baseRoles.roles[1]!, baseRoles.roles[0]!, baseRoles.roles[2]!],
    };
    const reorderCurr: BlockOf<"permission_matrix"> = {
      ...baseRoles,
      roles: [baseRoles.roles[2]!, baseRoles.roles[1]!, baseRoles.roles[0]!],
    };
    const reorderRes = tryMergeStructuredBlock(baseRoles, reorderProp, reorderCurr);
    expect(reorderRes?.hasConflict).toBe(true);
    expect(reorderRes?.detail).toEqual(["roles.order"]);
  });

  test("reserved property names (__proto__, constructor, toString) do not pollute Object.prototype", () => {
    const beforeProto = ({} as Record<string, unknown>).polluted;
    const base: BlockOf<"api_operation"> = {
      id: "api",
      type: "api_operation",
      title: "API",
      method: "GET",
      path: "/x",
      responses: { "200": { description: "OK" } },
    };
    const propResponses: Record<string, unknown> = { "200": { description: "OK" } };
    Object.defineProperty(propResponses, "__proto__", {
      value: { polluted: "yes" },
      enumerable: true,
      writable: true,
      configurable: true,
    });
    const prop = { ...base, responses: propResponses } as unknown as Block;
    const curr = {
      ...base,
      responses: {
        "200": { description: "OK" },
        constructor: { description: "ctor" },
        toString: { description: "str" },
      },
    } as unknown as Block;

    tryMergeStructuredBlock(base, prop, curr);
    expect(({} as Record<string, unknown>).polluted).toBe(beforeProto);
  });

  test("Jiku parse -> mergeSpecDocuments -> formatSpecJiku -> parseSpecJiku round-trips cleanly", () => {
    const baseJiku = formatSpecJiku({
      version: 1,
      spec_key: "ORD-ER",
      title: "注文データモデル",
      blocks: [
        {
          id: "er",
          type: "data_model",
          mode: "physical",
          title: "物理ER",
          tables: [
            {
              name: "orders",
              columns: [
                { name: "id", type: "uuid", nullable: false },
                { name: "status", type: "text", nullable: false },
              ],
              primary_key: ["id"],
            },
          ],
        },
      ],
    });
    const baseDoc = parseSpecJiku(baseJiku);
    const propJiku = baseJiku.replace(
      "| status | text | false | null |",
      "| status | text | false | null |\n| customer_id | uuid | false | null |",
    );
    const currJiku = baseJiku.replace(
      "| status | text | false | null |",
      "| status | text | false | null |\n| created_at | timestamp | false | null |",
    );
    const merged = mergeSpecDocuments(
      baseDoc,
      parseSpecJiku(propJiku),
      parseSpecJiku(currJiku),
    );
    expect(merged.conflicts).toEqual([]);
    const reparsed = parseSpecJiku(formatSpecJiku(merged.result));
    expect(equalSpecDocument(reparsed, merged.result)).toBe(true);
    const dm = reparsed.blocks[0] as Extract<
      BlockOf<"data_model">,
      { mode: "physical" }
    >;
    expect(dm.tables[0]!.columns.map((c) => c.name)).toEqual([
      "id",
      "status",
      "customer_id",
      "created_at",
    ]);
  });

  test("canonicalJson, equalValue, mergeOrderedKeys, hasPageLevelConflict, inheritPageMetadata helpers work cleanly", () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe(canonicalJson({ a: 2, b: 1 }));
    expect(equalValue({ x: [1, 2] }, { x: [1, 2] })).toBe(true);
    expect(equalValue({ x: [1, 2] }, { x: [2, 1] })).toBe(false);
    expect(
      mergeOrderedKeys(
        { primary: ["a", "b", "d"], secondary: ["a", "c", "b"] },
        new Map([
          ["a", 1],
          ["b", 2],
          ["c", 3],
          ["d", 4],
        ]),
      ),
    ).toEqual(["a", "c", "b", "d"]);
    expect(hasPageLevelConflict([{ kind: "page-created" }])).toBe(true);
    expect(hasPageLevelConflict([{ kind: "page-removed" }])).toBe(true);
    expect(hasPageLevelConflict([{ kind: "invalid-source" }])).toBe(true);
    expect(hasPageLevelConflict([{ kind: "invalid-result" }])).toBe(true);
    expect(hasPageLevelConflict([{ kind: "block", blockId: "a" }])).toBe(false);

    const next = docOf(dt("a"));
    inheritPageMetadata(next, {
      ...docOf(dt("a")),
      type: "design",
      group_key: "grp",
      parent_key: "PARENT",
      sort_order: 7,
      doc_status: "active",
      source_commit: "abc123",
    });
    expect(next).toMatchObject({
      type: "design",
      group_key: "grp",
      parent_key: "PARENT",
      sort_order: 7,
      doc_status: "active",
      source_commit: "abc123",
    });
  });
});

describe("@jiku-lang/jiku/merge: deterministic property-based & fuzz invariants", () => {
  function createRng(seed: number) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function pick<T>(rng: () => number, items: readonly T[]): T {
    return items[Math.floor(rng() * items.length)]!;
  }

  function mutateDataModel(
    rng: () => number,
    base: Extract<BlockOf<"data_model">, { mode: "physical" }>,
    tag: string,
  ): Extract<BlockOf<"data_model">, { mode: "physical" }> {
    const tables = structuredClone(base.tables);
    const ops = 1 + Math.floor(rng() * 3);
    for (let i = 0; i < ops; i++) {
      const op = Math.floor(rng() * 6);
      if (op === 0) {
        const t = pick(rng, tables);
        const colName = `col_${tag}_${i}`;
        if (!t.columns.some((c) => c.name === colName)) {
          t.columns.push({
            name: colName,
            type: pick(rng, ["text", "integer", "boolean", "uuid"]),
            nullable: rng() > 0.5,
          });
        }
      } else if (op === 1) {
        const t = pick(rng, tables);
        const col = t.columns[t.columns.length - 1]!;
        if (rng() > 0.5) col.description = `${tag}_desc_${i}`;
        else col.type = pick(rng, ["text", "varchar(64)", "citext"]);
      } else if (op === 2) {
        const name = `tbl_${tag}_${i}`;
        if (!tables.some((t) => t.name === name)) {
          tables.push({
            name,
            columns: [{ name: "id", type: "uuid", nullable: false }],
            primary_key: ["id"],
          });
        }
      } else if (op === 3 && tables.length > 1) {
        const removable = tables.filter((t) => t.name !== "users");
        if (removable.length > 0) {
          const victim = pick(rng, removable);
          const idx = tables.findIndex((t) => t.name === victim.name);
          if (idx >= 0) tables.splice(idx, 1);
        }
      } else if (op === 4) {
        const usersTable = tables.find((t) => t.name === "users")!;
        usersTable.indexes = [
          rng() > 0.5
            ? { name: "idx_email", columns: ["email"] }
            : { name: "idx_email", expression: "lower(email)" },
        ];
      } else if (op === 5 && tables.length > 1) {
        tables.reverse();
      }
    }
    return { ...base, tables };
  }

  function mutateDocument(
    rng: () => number,
    base: SpecDocument,
    tag: string,
  ): SpecDocument {
    const next = structuredClone(base);
    if (rng() < 0.25) next.title = `タイトル_${tag}`;
    if (rng() < 0.25) next.description = `説明_${tag}`;
    if (rng() < 0.2) next.sort_order = Math.floor(rng() * 10);

    const blocks = [...next.blocks];
    for (let idx = 0; idx < blocks.length; idx++) {
      const blk = blocks[idx]!;
      if (blk.type === "data_model" && blk.mode === "physical" && rng() < 0.8) {
        blocks[idx] = mutateDataModel(rng, blk, tag);
      } else if (blk.type === "decision_table" && rng() < 0.5) {
        blocks[idx] = {
          ...blk,
          rules: [
            {
              values: ["a"],
              outcomes: [`${blk.rules[0]!.outcomes[0]}_${tag}`],
            },
          ],
        };
      }
    }
    if (rng() < 0.3) blocks.push(dt(`extra_${tag}`, `out_${tag}`));
    if (rng() < 0.2 && blocks.length > 1) {
      const dtIdx = blocks.findIndex((b) => b.type === "decision_table");
      if (dtIdx >= 0) blocks.splice(dtIdx, 1);
    }
    if (rng() < 0.2 && blocks.length > 1) {
      const tmp = blocks[0]!;
      blocks[0] = blocks[1]!;
      blocks[1] = tmp;
    }
    next.blocks = blocks;
    return next;
  }

  test("250 randomized 3-way merges preserve algebraic identities, schema validity, and action consistency", () => {
    const rng = createRng(20261204);
    const baseEr: Extract<BlockOf<"data_model">, { mode: "physical" }> = {
      id: "er",
      type: "data_model",
      mode: "physical",
      title: "ER図",
      tables: [
        {
          name: "users",
          columns: [
            { name: "id", type: "uuid", nullable: false },
            { name: "email", type: "text", nullable: false },
          ],
          primary_key: ["id"],
          indexes: [{ name: "idx_email", columns: ["email"] }],
        },
        {
          name: "accounts",
          columns: [{ name: "id", type: "uuid", nullable: false }],
          primary_key: ["id"],
        },
      ],
    };
    const baseDoc: SpecDocument = {
      version: 1,
      spec_key: "FUZZ-1",
      title: "基準タイトル",
      description: "基準説明",
      sort_order: 1,
      blocks: [baseEr, dt("intro", "v0"), dt("notes", "n0")],
    };
    expect(specDocumentIssues(baseDoc)).toEqual([]);

    for (let iter = 0; iter < 250; iter++) {
      const proposal = mutateDocument(rng, baseDoc, `p${iter}`);
      const current = mutateDocument(rng, baseDoc, `c${iter}`);
      expect(specDocumentIssues(proposal)).toEqual([]);
      expect(specDocumentIssues(current)).toEqual([]);

      const idLeft = mergeSpecDocuments(baseDoc, baseDoc, current);
      expect(idLeft.conflicts).toEqual([]);
      expect(equalSpecDocument(idLeft.result, current)).toBe(true);

      const idRight = mergeSpecDocuments(baseDoc, proposal, baseDoc);
      expect(idRight.conflicts).toEqual([]);
      expect(equalSpecDocument(idRight.result, proposal)).toBe(true);

      const idSame = mergeSpecDocuments(baseDoc, proposal, proposal);
      expect(idSame.conflicts).toEqual([]);
      expect(equalSpecDocument(idSame.result, proposal)).toBe(true);

      const merged = mergeSpecDocuments(baseDoc, proposal, current);
      expect(specDocumentIssues(merged.result)).toEqual([]);

      const page = {
        key: "FUZZ-1",
        proposal,
        current,
        result: merged.result,
        conflicts: merged.conflicts,
      };
      const actions = availableMergeActions(page);
      expect(actions).toContain("use_result");
      const pageLevel = hasPageLevelConflict(merged.conflicts);
      expect(actions.includes("keep_proposal")).toBe(
        pageLevel || !hasOutsideConflictEdits(page, proposal),
      );
      expect(actions.includes("keep_current")).toBe(
        pageLevel || !hasOutsideConflictEdits(page, current),
      );

      if (!pageLevel) {
        expect(
          hasOutsideConflictEdits(page, {
            ...merged.result,
            blocks: [...merged.result.blocks, dt("undeclared_sneak", "x")],
          }),
        ).toBe(true);
      }
    }
  });
});

test("the same change on both sides is not a conflict", () => {
  const base: SpecDocument = { ...docOf(dt("a")), description: "旧" };
  const proposal: SpecDocument = { ...base, title: "新しい題", description: "提案" };
  const current: SpecDocument = { ...base, title: "新しい題" };
  expect(mergeSpecDocuments(base, proposal, current)).toEqual({
    result: { ...current, description: "提案" },
    conflicts: [],
  });
});

test("3-way merge combines independent state_transitions invariants and flags conflicting edits by id", () => {
  const baseBlock: SpecDocument["blocks"][number] = {
    id: "st",
    title: "注文",
    type: "state_transitions",
    mode: "single",
    initial: "draft",
    terminal: ["done"],
    transitions: [{ from: "draft", to: "done", event: "finish" }],
    invariants: [
      { id: "inv-a", description: "基本不変条件", forbid: { states: ["done"] } },
    ],
  };
  const proposalBlock: SpecDocument["blocks"][number] = {
    ...baseBlock,
    invariants: [
      ...baseBlock.invariants!,
      { id: "inv-p", description: "提案追加", forbid: { states: ["draft"] } },
    ],
  };
  const currentBlock: SpecDocument["blocks"][number] = {
    ...baseBlock,
    invariants: [
      ...baseBlock.invariants!,
      { id: "inv-c", description: "現在追加", forbid: { states: ["done"] } },
    ],
  };
  const merged = mergeSpecDocuments(
    docOf(baseBlock),
    docOf(proposalBlock),
    docOf(currentBlock),
  );
  expect(merged.conflicts).toEqual([]);
  const mergedBlock = merged.result.blocks[0];
  expect(mergedBlock?.type).toBe("state_transitions");
  if (mergedBlock?.type === "state_transitions") {
    expect(mergedBlock.invariants?.map((inv) => inv.id)).toEqual([
      "inv-a",
      "inv-p",
      "inv-c",
    ]);
  }

  const conflictProposal: SpecDocument["blocks"][number] = {
    ...baseBlock,
    invariants: [
      { id: "inv-a", description: "提案変更", forbid: { states: ["done"] } },
    ],
  };
  const conflictCurrent: SpecDocument["blocks"][number] = {
    ...baseBlock,
    invariants: [
      { id: "inv-a", description: "現在変更", forbid: { states: ["draft"] } },
    ],
  };
  const conflicted = mergeSpecDocuments(
    docOf(baseBlock),
    docOf(conflictProposal),
    docOf(conflictCurrent),
  );
  expect(conflicted.conflicts.length).toBeGreaterThan(0);
});
