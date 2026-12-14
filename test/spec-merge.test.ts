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

function docOf(...blocks: Block[]): SpecDocument {
  return { version: 1, spec_key: "SPEC-1", title: "テスト仕様", blocks };
}

function md(id: string, body = id): BlockOf<"markdown"> {
  return { id, type: "markdown", title: id, body };
}

describe("@jiku-lang/jiku/merge: all 24 structured block variants", () => {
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
    // 1. data_model (physical): groups, tables, columns, indexes, foreign_keys
    (() => {
      type B = Extract<BlockOf<"data_model">, { mode: "physical" }>;
      const users = {
        name: "users",
        columns: [
          { name: "id", type: "uuid", nullable: false },
          { name: "email", type: "text", nullable: false },
        ],
        primary_key: ["id"],
        indexes: [{ name: "idx_email", columns: ["email"] }],
        foreign_keys: [] as {
          columns: string[];
          table: string;
          references: string[];
          on_delete?: "CASCADE" | "RESTRICT" | "SET NULL";
        }[],
      };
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
            ...users,
            columns: [
              ...users.columns,
              { name: "org_id", type: "uuid", nullable: false },
            ],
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
      const conflictCurrent: B = {
        ...base,
        tables: [
          {
            ...base.tables[0]!,
            foreign_keys: [
              {
                columns: ["org_id"],
                table: "orgs",
                references: ["id"],
                on_delete: "RESTRICT",
              },
            ],
          },
          orgs,
        ],
      };
      return {
        name: "data_model (physical: groups + indexes + foreign_keys)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          const dm = m as B;
          expect(dm.groups?.map((g) => g.id)).toEqual([
            "core",
            "billing",
            "audit",
          ]);
          const t0 = dm.tables.find((t) => t.name === "users")!;
          expect(t0.columns.map((c) => c.name)).toContain("created_at");
          expect(t0.indexes?.map((i) => i.name)).toEqual([
            "idx_email",
            "idx_org",
          ]);
          expect(t0.foreign_keys?.[0]?.on_delete).toBe("CASCADE");
        },
        conflictProposal: proposal,
        conflictCurrent,
        expectedDetail: ["tables.users.foreign_keys.org_id->orgs.on_delete"],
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
        entities: [{ id: "user", title: "利用者", description: "初期" }],
        relations: [],
      };
      const proposal: B = {
        ...base,
        entities: [
          { id: "user", title: "会員", description: "初期" },
          { id: "order", title: "注文" },
        ],
      };
      const current: B = {
        ...base,
        entities: [
          { id: "user", title: "利用者", description: "正式説明" },
          { id: "invoice", title: "請求" },
        ],
      };
      return {
        name: "data_model (logical: entities)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          const dm = m as B;
          expect(dm.entities.map((e) => e.id)).toEqual([
            "user",
            "order",
            "invoice",
          ]);
          expect(dm.entities[0]).toEqual({
            id: "user",
            title: "会員",
            description: "正式説明",
          });
        },
      };
    })(),

    // 3. screen_flow (groups + screens + journeys)
    (() => {
      type B = BlockOf<"screen_flow">;
      const base: B = {
        id: "sf",
        type: "screen_flow",
        title: "画面遷移",
        groups: [{ id: "g1", title: "基本" }],
        screens: [
          { id: "home", title: "ホーム" },
          { id: "detail", title: "詳細" },
        ],
        transitions: [{ from: "home", to: "detail", condition: "選択" }],
        journeys: [{ id: "j1", title: "閲覧", steps: ["home", "detail"] }],
      };
      const proposal: B = {
        ...base,
        groups: [...(base.groups ?? []), { id: "g2", title: "設定" }],
        screens: [
          ...base.screens,
          { id: "settings", title: "設定", group: "g2" },
        ],
      };
      const current: B = {
        ...base,
        screens: [
          base.screens[0]!,
          { id: "detail", title: "詳細画面" },
          { id: "help", title: "ヘルプ" },
        ],
        journeys: [
          ...(base.journeys ?? []),
          { id: "j2", title: "ヘルプ確認", steps: ["home", "help"] },
        ],
      };
      return {
        name: "screen_flow (groups + screens + journeys)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          const sf = m as B;
          expect(sf.groups?.map((g) => g.id)).toEqual(["g1", "g2"]);
          expect(sf.screens.map((s) => s.id)).toEqual([
            "home",
            "detail",
            "settings",
            "help",
          ]);
          expect(sf.journeys?.map((j) => j.id)).toEqual(["j1", "j2"]);
        },
      };
    })(),

    // 4. api_operation (parameters + responses)
    (() => {
      type B = BlockOf<"api_operation">;
      const base: B = {
        id: "api1",
        type: "api_operation",
        title: "注文取得",
        method: "GET",
        path: "/orders/{id}",
        parameters: [
          { name: "id", in: "path", type: "string", required: true },
        ],
        responses: {
          "200": { description: "成功" },
        },
      };
      const proposal: B = {
        ...base,
        parameters: [
          ...(base.parameters ?? []),
          { name: "expand", in: "query", type: "string", required: false },
        ],
        responses: {
          ...base.responses,
          "404": { description: "未存在" },
        },
      };
      const current: B = {
        ...base,
        parameters: [
          ...(base.parameters ?? []),
          { name: "X-Trace", in: "header", type: "string", required: false },
        ],
        responses: {
          ...base.responses,
          "403": { description: "権限不足" },
        },
      };
      const conflictProposal: B = {
        ...base,
        parameters: [
          {
            name: "id",
            in: "path",
            type: "uuid",
            required: true,
          },
        ],
      };
      const conflictCurrent: B = {
        ...base,
        parameters: [
          {
            name: "id",
            in: "path",
            type: "integer",
            required: true,
          },
        ],
      };
      return {
        name: "api_operation (parameters + responses)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          const api = m as B;
          expect(api.parameters?.map((p) => `${p.in}:${p.name}`)).toEqual([
            "path:id",
            "query:expand",
            "header:X-Trace",
          ]);
          expect(Object.keys(api.responses).sort()).toEqual([
            "200",
            "403",
            "404",
          ]);
        },
        conflictProposal,
        conflictCurrent,
        expectedDetail: ["parameters.path:id.type"],
      };
    })(),

    // 5. job_flow (groups + jobs + nested steps + triggers)
    (() => {
      type B = BlockOf<"job_flow">;
      const step1 = {
        id: "s1",
        title: "抽出",
        inputs: "DB",
        outputs: "CSV",
        commit_unit: "1000件",
        restart_key: "id",
        exit_codes: ["0"],
      };
      const base: B = {
        id: "jf",
        type: "job_flow",
        title: "日次バッチ",
        groups: [{ id: "night", title: "夜間" }],
        jobs: [
          { id: "j1", title: "集計", group: "night", steps: [step1] },
          { id: "j2", title: "配信", group: "night" },
        ],
        triggers: [
          { target: "j2", match: "all", after: [{ job: "j1", exit: "0" }] },
        ],
      };
      const proposal: B = {
        ...base,
        jobs: [
          {
            ...base.jobs[0]!,
            steps: [step1, { ...step1, id: "s2", title: "変換" }],
          },
          base.jobs[1]!,
          { id: "j3", title: "通知", group: "night" },
        ],
        triggers: [
          ...(base.triggers ?? []),
          { target: "j3", match: "all", after: [{ job: "j2", exit: "0" }] },
        ],
      };
      const current: B = {
        ...base,
        jobs: [
          {
            ...base.jobs[0]!,
            steps: [step1, { ...step1, id: "s3", title: "検証" }],
          },
          base.jobs[1]!,
          { id: "j4", title: "アーカイブ", group: "night" },
        ],
      };
      return {
        name: "job_flow (groups + jobs + nested steps + triggers)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          const jf = m as B;
          expect(jf.jobs.map((j) => j.id)).toEqual(["j1", "j2", "j3", "j4"]);
          expect(jf.jobs[0]!.steps?.map((s) => s.id)).toEqual([
            "s1",
            "s2",
            "s3",
          ]);
          expect(jf.triggers?.map((t) => t.target)).toEqual(["j2", "j3"]);
        },
      };
    })(),

    // 6. field_definitions (id + fallbackKeyOf name)
    (() => {
      type B = BlockOf<"field_definitions">;
      const base: B = {
        id: "fd",
        type: "field_definitions",
        title: "入力項目",
        fields: [{ name: "email", type: "string", required: true }],
      };
      const proposal: B = {
        ...base,
        fields: [
          ...base.fields,
          { name: "phone", type: "string", required: false },
        ],
      };
      const current: B = {
        ...base,
        fields: [
          ...base.fields,
          { name: "postal", type: "string", required: false },
        ],
      };
      return {
        name: "field_definitions (fallbackKeyOf name)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          expect((m as B).fields.map((f) => f.name)).toEqual([
            "email",
            "phone",
            "postal",
          ]);
        },
      };
    })(),

    // 7. architecture (logical)
    (() => {
      type B = Extract<BlockOf<"architecture">, { mode: "logical" }>;
      const base: B = {
        id: "arch_log",
        type: "architecture",
        mode: "logical",
        title: "論理構成",
        nodes: [
          { id: "web", title: "Web" },
          { id: "api", title: "API" },
        ],
        connections: [{ from: "web", to: "api", title: "HTTPS" }],
      };
      const proposal: B = {
        ...base,
        nodes: [...base.nodes, { id: "cache", title: "Cache" }],
      };
      const current: B = {
        ...base,
        nodes: [...base.nodes, { id: "db", title: "DB" }],
      };
      return {
        name: "architecture (logical: nodes)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          expect((m as B).nodes.map((n) => n.id)).toEqual([
            "web",
            "api",
            "cache",
            "db",
          ]);
        },
      };
    })(),

    // 8. architecture (environments: environments + nested nodes)
    (() => {
      type B = Extract<BlockOf<"architecture">, { mode: "environments" }>;
      const base: B = {
        id: "arch_env",
        type: "architecture",
        mode: "environments",
        title: "環境別構成",
        environments: [
          {
            title: "本番",
            nodes: [{ id: "app", title: "App" }],
            connections: [],
          },
        ],
      };
      const proposal: B = {
        ...base,
        environments: [
          {
            ...base.environments[0]!,
            nodes: [
              ...base.environments[0]!.nodes,
              { id: "worker", title: "Worker" },
            ],
          },
          {
            title: "STG",
            nodes: [{ id: "stg_app", title: "STG App" }],
            connections: [],
          },
        ],
      };
      const current: B = {
        ...base,
        environments: [
          {
            ...base.environments[0]!,
            nodes: [
              ...base.environments[0]!.nodes,
              { id: "db", title: "Primary DB" },
            ],
          },
          {
            title: "DEV",
            nodes: [{ id: "dev_app", title: "DEV App" }],
            connections: [],
          },
        ],
      };
      return {
        name: "architecture (environments: environments + nested nodes)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          const arch = m as B;
          expect(arch.environments.map((e) => e.title)).toEqual([
            "本番",
            "STG",
            "DEV",
          ]);
          expect(arch.environments[0]!.nodes.map((n) => n.id)).toEqual([
            "app",
            "worker",
            "db",
          ]);
        },
      };
    })(),

    // 9. requirements
    (() => {
      type B = BlockOf<"requirements">;
      const base: B = {
        id: "req",
        type: "requirements",
        title: "要件一覧",
        items: [{ id: "R1", goal: "ログインできる" }],
      };
      const proposal: B = {
        ...base,
        items: [...base.items, { id: "R2", goal: "MFA対応" }],
      };
      const current: B = {
        ...base,
        items: [...base.items, { id: "R3", goal: "監査ログ出力" }],
      };
      return {
        name: "requirements (items)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          expect((m as B).items.map((i) => i.id)).toEqual(["R1", "R2", "R3"]);
        },
      };
    })(),

    // 10. runbook
    (() => {
      type B = BlockOf<"runbook">;
      const base: B = {
        id: "rb",
        type: "runbook",
        title: "障害手順",
        steps: [{ id: "s1", title: "検知", action: "アラート確認" }],
      };
      const proposal: B = {
        ...base,
        steps: [
          ...base.steps,
          { id: "s2", title: "切替", action: "フェイルオーバ" },
        ],
      };
      const current: B = {
        ...base,
        steps: [
          ...base.steps,
          { id: "s3", title: "報告", action: "ステータス更新" },
        ],
      };
      return {
        name: "runbook (steps)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          expect((m as B).steps.map((s) => s.id)).toEqual(["s1", "s2", "s3"]);
        },
      };
    })(),

    // 11. use_case (main_flow + extensions)
    (() => {
      type B = BlockOf<"use_case">;
      const base: B = {
        id: "uc",
        type: "use_case",
        title: "注文確定",
        actor: "購入者",
        main_flow: [{ id: "m1", actor: "確定ボタンを押す" }],
        extensions: [
          {
            id: "e1",
            at_step: "m1",
            condition: "在庫不足",
            outcome: "エラー表示",
          },
        ],
      };
      const proposal: B = {
        ...base,
        main_flow: [...base.main_flow, { id: "m2", system: "決済を実行する" }],
      };
      const current: B = {
        ...base,
        extensions: [
          ...(base.extensions ?? []),
          {
            id: "e2",
            at_step: "m1",
            condition: "決済失敗",
            outcome: "再試行案内",
          },
        ],
      };
      return {
        name: "use_case (main_flow + extensions)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          const uc = m as B;
          expect(uc.main_flow.map((s) => s.id)).toEqual(["m1", "m2"]);
          expect(uc.extensions?.map((e) => e.id)).toEqual(["e1", "e2"]);
        },
      };
    })(),

    // 12. crud_matrix (resources + functions + nested access)
    (() => {
      type B = BlockOf<"crud_matrix">;
      const base: B = {
        id: "crud",
        type: "crud_matrix",
        title: "CRUD",
        resources: [
          { id: "users", title: "会員" },
          { id: "orders", title: "注文" },
        ],
        functions: [
          {
            id: "f1",
            title: "会員登録",
            access: [{ resource: "users", operations: ["C", "R"] }],
          },
        ],
      };
      const proposal: B = {
        ...base,
        resources: [...base.resources, { id: "logs", title: "監査ログ" }],
        functions: [
          {
            ...base.functions[0]!,
            access: [
              ...base.functions[0]!.access,
              { resource: "logs", operations: ["C"] },
            ],
          },
        ],
      };
      const current: B = {
        ...base,
        functions: [
          {
            ...base.functions[0]!,
            access: [
              ...base.functions[0]!.access,
              { resource: "orders", operations: ["R"] },
            ],
          },
          {
            id: "f2",
            title: "注文一覧",
            access: [{ resource: "orders", operations: ["R"] }],
          },
        ],
      };
      return {
        name: "crud_matrix (resources + functions + nested access)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          const cm = m as B;
          expect(cm.resources.map((r) => r.id)).toEqual([
            "users",
            "orders",
            "logs",
          ]);
          expect(cm.functions.map((f) => f.id)).toEqual(["f1", "f2"]);
          expect(cm.functions[0]!.access.map((a) => a.resource)).toEqual([
            "users",
            "logs",
            "orders",
          ]);
        },
      };
    })(),

    // 13. permission_matrix (roles)
    (() => {
      type B = BlockOf<"permission_matrix">;
      const base: B = {
        id: "pm",
        type: "permission_matrix",
        title: "権限",
        roles: [
          { id: "admin", title: "管理者", description: "初期" },
          { id: "viewer", title: "閲覧者" },
        ],
        actions: [
          {
            action: "閲覧",
            permissions: { admin: "allow", viewer: "allow" },
          },
        ],
      };
      const proposal: B = {
        ...base,
        roles: [
          { id: "admin", title: "全権限管理者", description: "初期" },
          base.roles[1]!,
        ],
      };
      const current: B = {
        ...base,
        roles: [
          { id: "admin", title: "管理者", description: "正式説明" },
          { id: "viewer", title: "参照専用" },
        ],
      };
      return {
        name: "permission_matrix (roles field merge)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          const pm = m as B;
          expect(pm.roles[0]).toEqual({
            id: "admin",
            title: "全権限管理者",
            description: "正式説明",
          });
          expect(pm.roles[1]?.title).toBe("参照専用");
        },
      };
    })(),

    // 14. config_definitions (items by key)
    (() => {
      type B = BlockOf<"config_definitions">;
      const base: B = {
        id: "cfg",
        type: "config_definitions",
        title: "設定一覧",
        items: [
          { key: "APP_ENV", kind: "env", type: "string", required: true },
        ],
      };
      const proposal: B = {
        ...base,
        items: [
          ...base.items,
          { key: "LOG_LEVEL", kind: "env", type: "string", required: false },
        ],
      };
      const current: B = {
        ...base,
        items: [
          ...base.items,
          { key: "FEATURE_X", kind: "flag", type: "boolean", required: false },
        ],
      };
      return {
        name: "config_definitions (items by key)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          expect((m as B).items.map((i) => i.key)).toEqual([
            "APP_ENV",
            "LOG_LEVEL",
            "FEATURE_X",
          ]);
        },
      };
    })(),

    // 15. glossary_items (fallbackKeyOf term)
    (() => {
      type B = BlockOf<"glossary_items">;
      const base: B = {
        id: "gl",
        type: "glossary_items",
        title: "用語集",
        items: [{ term: "会員", definition: "登録済み利用者" }],
      };
      const proposal: B = {
        ...base,
        items: [...base.items, { term: "注文", definition: "購入申込単位" }],
      };
      const current: B = {
        ...base,
        items: [...base.items, { term: "請求", definition: "決済請求単位" }],
      };
      return {
        name: "glossary_items (fallbackKeyOf term)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          expect((m as B).items.map((i) => i.term)).toEqual([
            "会員",
            "注文",
            "請求",
          ]);
        },
      };
    })(),

    // 16. checklist (fallbackKeyOf title)
    (() => {
      type B = BlockOf<"checklist">;
      const base: B = {
        id: "chk",
        type: "checklist",
        title: "リリース確認",
        items: [{ title: "マイグレーション確認", done: false }],
      };
      const proposal: B = {
        ...base,
        items: [
          { title: "マイグレーション確認", done: true },
          { title: "ロールバック手順確認", done: false },
        ],
      };
      const current: B = {
        ...base,
        items: [...base.items, { title: "監視アラート確認", done: false }],
      };
      return {
        name: "checklist (fallbackKeyOf title)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          const chk = m as B;
          expect(chk.items.map((i) => i.title)).toEqual([
            "マイグレーション確認",
            "ロールバック手順確認",
            "監視アラート確認",
          ]);
          expect(chk.items[0]?.done).toBe(true);
        },
      };
    })(),

    // 17. state_transitions (single: flags + states)
    (() => {
      type B = Extract<BlockOf<"state_transitions">, { mode: "single" }>;
      const base: B = {
        id: "st_single",
        type: "state_transitions",
        mode: "single",
        title: "注文状態",
        initial: "draft",
        states: [
          { name: "draft", description: "下書き" },
          { name: "paid", description: "支払済" },
        ],
        transitions: [{ from: "draft", event: "pay", to: "paid" }],
        flags: [{ id: "f1", title: "本人確認済" }],
      };
      const proposal: B = {
        ...base,
        states: [{ name: "draft", description: "編集中" }, base.states![1]!],
        flags: [...(base.flags ?? []), { id: "f2", title: "審査済" }],
      };
      const current: B = {
        ...base,
        states: [base.states![0]!, { name: "paid", description: "決済完了" }],
        flags: [...(base.flags ?? []), { id: "f3", title: "在庫確保済" }],
      };
      return {
        name: "state_transitions (single: flags + states)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          const st = m as B;
          expect(st.flags?.map((f) => f.id)).toEqual(["f1", "f2", "f3"]);
          expect(st.states).toEqual([
            { name: "draft", description: "編集中" },
            { name: "paid", description: "決済完了" },
          ]);
        },
      };
    })(),

    // 18. state_transitions (multi: flags + axes + nested states)
    (() => {
      type B = Extract<BlockOf<"state_transitions">, { mode: "multi" }>;
      const base: B = {
        id: "st_multi",
        type: "state_transitions",
        mode: "multi",
        title: "複合状態",
        axes: [
          {
            id: "pay",
            title: "決済",
            initial: "unpaid",
            states: [
              { name: "unpaid", description: "未払" },
              { name: "paid", description: "支払済" },
            ],
            transitions: [{ from: "unpaid", event: "charge", to: "paid" }],
          },
          {
            id: "ship",
            title: "配送",
            initial: "pending",
            states: [
              { name: "pending", description: "未発送" },
              { name: "sent", description: "発送済" },
            ],
            transitions: [{ from: "pending", event: "dispatch", to: "sent" }],
          },
        ],
        flags: [{ id: "vip", title: "VIP" }],
      };
      const proposal: B = {
        ...base,
        axes: [
          {
            ...base.axes[0]!,
            states: [
              { name: "unpaid", description: "未決済" },
              base.axes[0]!.states![1]!,
            ],
          },
          base.axes[1]!,
        ],
      };
      const current: B = {
        ...base,
        axes: [
          base.axes[0]!,
          {
            ...base.axes[1]!,
            states: [
              base.axes[1]!.states![0]!,
              { name: "sent", description: "出荷完了" },
            ],
          },
        ],
        flags: [...(base.flags ?? []), { id: "gift", title: "ギフト" }],
      };
      return {
        name: "state_transitions (multi: flags + axes + nested states)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          const st = m as B;
          expect(st.flags?.map((f) => f.id)).toEqual(["vip", "gift"]);
          expect(st.axes[0]!.states?.[0]?.description).toBe("未決済");
          expect(st.axes[1]!.states?.[1]?.description).toBe("出荷完了");
        },
      };
    })(),

    // 19. swimlane (steps)
    (() => {
      type B = BlockOf<"swimlane">;
      const base: B = {
        id: "sw",
        type: "swimlane",
        title: "申請業務",
        steps: [
          { id: "s1", title: "申請", actor: "担当者" },
          { id: "s2", title: "承認", actor: "上長" },
        ],
        handoffs: [{ from: "s1", to: "s2", deliverable: "申請書" }],
      };
      const proposal: B = {
        ...base,
        steps: [...base.steps, { id: "s3", title: "経理確認", actor: "経理" }],
      };
      const current: B = {
        ...base,
        steps: [
          { id: "s1", title: "起票", actor: "担当者" },
          base.steps[1]!,
          { id: "s4", title: "保管", actor: "総務" },
        ],
      };
      return {
        name: "swimlane (steps)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          const sw = m as B;
          expect(sw.steps.map((s) => s.id)).toEqual(["s1", "s2", "s3", "s4"]);
          expect(sw.steps[0]?.title).toBe("起票");
        },
      };
    })(),

    // 20. data_flow (pipeline: stages)
    (() => {
      type B = Extract<BlockOf<"data_flow">, { mode: "pipeline" }>;
      const base: B = {
        id: "df_pipe",
        type: "data_flow",
        mode: "pipeline",
        title: "データ連携",
        stages: [
          { id: "in", title: "取込", kind: "input" },
          { id: "out", title: "出力", kind: "output" },
        ],
        flows: [{ from: "in", to: "out" }],
      };
      const proposal: B = {
        ...base,
        stages: [
          ...base.stages,
          { id: "clean", title: "クレンジング", kind: "transform" },
        ],
      };
      const current: B = {
        ...base,
        stages: [...base.stages, { id: "store", title: "保存", kind: "store" }],
      };
      return {
        name: "data_flow (pipeline: stages)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          expect((m as B).stages.map((s) => s.id)).toEqual([
            "in",
            "out",
            "clean",
            "store",
          ]);
        },
      };
    })(),

    // 21. record_layout (fixed: non-overlapping fields)
    (() => {
      type B = Extract<BlockOf<"record_layout">, { format: "fixed" }>;
      const base: B = {
        id: "rl_fix",
        type: "record_layout",
        format: "fixed",
        title: "固定長",
        encoding: "UTF-8",
        unit: "bytes",
        fields: [{ name: "header", type: "string", start: 1, length: 4 }],
      };
      const proposal: B = {
        ...base,
        fields: [
          ...base.fields,
          { name: "code_a", type: "string", start: 5, length: 4 },
        ],
      };
      const current: B = {
        ...base,
        fields: [
          ...base.fields,
          { name: "code_b", type: "string", start: 9, length: 4 },
        ],
      };
      return {
        name: "record_layout (fixed: non-overlapping fields)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          expect((m as B).fields.map((f) => f.name)).toEqual([
            "header",
            "code_a",
            "code_b",
          ]);
        },
      };
    })(),

    // 22. record_layout (delimited: fields)
    (() => {
      type B = Extract<BlockOf<"record_layout">, { format: "delimited" }>;
      const base: B = {
        id: "rl_csv",
        type: "record_layout",
        format: "delimited",
        title: "CSV",
        encoding: "UTF-8",
        delimiter: ",",
        fields: [{ name: "id", type: "string" }],
      };
      const proposal: B = {
        ...base,
        fields: [...base.fields, { name: "name", type: "string" }],
      };
      const current: B = {
        ...base,
        fields: [...base.fields, { name: "amount", type: "number" }],
      };
      return {
        name: "record_layout (delimited: fields)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          expect((m as B).fields.map((f) => f.name)).toEqual([
            "id",
            "name",
            "amount",
          ]);
        },
      };
    })(),

    // 23. code_tabs (tabs by title)
    (() => {
      type B = BlockOf<"code_tabs">;
      const base: B = {
        id: "ct",
        type: "code_tabs",
        title: "コード例",
        tabs: [{ title: "curl", language: "bash", code: "curl /v1" }],
      };
      const proposal: B = {
        ...base,
        tabs: [
          ...base.tabs,
          { title: "TypeScript", language: "ts", code: "fetch('/v1')" },
        ],
      };
      const current: B = {
        ...base,
        tabs: [
          ...base.tabs,
          { title: "Python", language: "python", code: "requests.get('/v1')" },
        ],
      };
      return {
        name: "code_tabs (tabs by title)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          expect((m as B).tabs.map((t) => t.title)).toEqual([
            "curl",
            "TypeScript",
            "Python",
          ]);
        },
      };
    })(),

    // 24. diagram (nodes record + edges record)
    (() => {
      type B = BlockOf<"diagram">;
      const base: B = {
        id: "dg",
        type: "diagram",
        title: "フロー",
        source: "flowchart LR\nA --> B",
        nodes: { A: { summary: "開始" } },
        edges: { "A->B": { summary: "送信" } },
      };
      const proposal: B = {
        ...base,
        nodes: { ...base.nodes, B: { summary: "終了" } },
      };
      const current: B = {
        ...base,
        edges: { ...base.edges, "B->C": { summary: "通知" } },
      };
      return {
        name: "diagram (nodes + edges records)",
        base,
        proposal,
        current,
        assertMerged: (m) => {
          const dg = m as B;
          expect(Object.keys(dg.nodes ?? {}).sort()).toEqual(["A", "B"]);
          expect(Object.keys(dg.edges ?? {}).sort()).toEqual(["A->B", "B->C"]);
        },
      };
    })(),
  ];

  for (const tc of cases) {
    test(`element-level 3-way merge succeeds for ${tc.name}`, () => {
      // Ensure every fixture itself is 100% schema-valid before merging
      expect(specBlockIssues(tc.base)).toEqual([]);
      expect(specBlockIssues(tc.proposal)).toEqual([]);
      expect(specBlockIssues(tc.current)).toEqual([]);

      const merged = mergeSpecDocuments(
        docOf(tc.base),
        docOf(tc.proposal),
        docOf(tc.current),
      );
      expect(merged.conflicts).toEqual([]);
      expect(specDocumentIssues(merged.result)).toEqual([]);
      tc.assertMerged(merged.result.blocks[0] as Block);

      if (tc.conflictProposal && tc.conflictCurrent && tc.expectedDetail) {
        const conflicted = mergeSpecDocuments(
          docOf(tc.base),
          docOf(tc.conflictProposal),
          docOf(tc.conflictCurrent),
        );
        expect(conflicted.conflicts).toEqual([
          {
            kind: "block",
            blockId: tc.base.id,
            detail: tc.expectedDetail,
          },
        ]);
        expect(specDocumentIssues(conflicted.result)).toEqual([]);
      }
    });
  }
});

describe("@jiku-lang/jiku/merge: edge cases, fallbacks, and security", () => {
  test("plain/non-eligible blocks and cross-variant block changes fall back cleanly to whole-block conflict", () => {
    const baseMd = md("m1", "v0");
    expect(
      tryMergeStructuredBlock(baseMd, md("m1", "p"), md("m1", "c")),
    ).toBeNull();

    const baseMapping: BlockOf<"data_flow"> = {
      id: "df",
      type: "data_flow",
      mode: "mapping",
      title: "移行",
      mappings: [{ sources: ["a"], target: "b", transform: "copy" }],
    };
    expect(
      tryMergeStructuredBlock(baseMapping, baseMapping, baseMapping),
    ).toBeNull();

    // Cross-variant change (fixed -> delimited on record_layout)
    const fixedRl: Extract<BlockOf<"record_layout">, { format: "fixed" }> = {
      id: "rl",
      type: "record_layout",
      format: "fixed",
      title: "レイアウト",
      encoding: "UTF-8",
      unit: "bytes",
      fields: [{ name: "a", type: "string", start: 1, length: 4 }],
    };
    const delimitedRl: Extract<
      BlockOf<"record_layout">,
      { format: "delimited" }
    > = {
      id: "rl",
      type: "record_layout",
      format: "delimited",
      title: "レイアウト",
      encoding: "UTF-8",
      delimiter: ",",
      fields: [{ name: "a", type: "string" }],
    };
    expect(tryMergeStructuredBlock(fixedRl, delimitedRl, fixedRl)).toBeNull();
    expect(tryMergeStructuredBlock(fixedRl, fixedRl, delimitedRl)).toBeNull();

    // Cross-mode change (physical -> logical on data_model)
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
    const omitted = docOf(md("a"));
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

  test("optional keyed-array / record creation, deletion, order conflict, concurrent same-key add, delete-vs-edit, and duplicate keys behave safely", () => {
    type B = BlockOf<"diagram">;
    const base: B = {
      id: "d1",
      type: "diagram",
      title: "図",
      source: "flowchart LR\nA-->B",
    };
    // Optional record created only on proposal vs only on current
    const withNodes: B = { ...base, nodes: { A: { summary: "A" } } };
    const withEdges: B = { ...base, edges: { "A->B": { summary: "E" } } };
    const created = tryMergeStructuredBlock(base, withNodes, withEdges);
    expect(created?.hasConflict).toBe(false);
    expect((created?.merged as B | undefined)?.nodes).toEqual({
      A: { summary: "A" },
    });
    expect((created?.merged as B | undefined)?.edges).toEqual({
      "A->B": { summary: "E" },
    });

    // Deleting the sole key in an optional record removes the optional record (undefined) rather than leaving {}
    const deletedAll = tryMergeStructuredBlock(
      {
        ...base,
        nodes: { A: { summary: "A" }, B: { summary: "B" } },
      },
      { ...base, nodes: { B: { summary: "B" } } },
      { ...base, nodes: { A: { summary: "A" } } },
    );
    expect(deletedAll?.hasConflict).toBe(false);
    expect((deletedAll?.merged as B | undefined)?.nodes).toBeUndefined();
    expect(specBlockIssues(deletedAll!.merged)).toEqual([]);

    // Optional keyed-array becoming empty after disjoint deletions removes optional field (undefined) rather than []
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

    // Concurrent delete vs edit inside keyed array reports pinpointed detail path
    type Req = BlockOf<"requirements">;
    const baseReq: Req = {
      id: "req",
      type: "requirements",
      title: "要件",
      items: [
        { id: "R1", goal: "v0" },
        { id: "R2", goal: "keep" },
        { id: "R3", goal: "third" },
      ],
    };
    const delR1: Req = {
      ...baseReq,
      items: [
        { id: "R2", goal: "keep" },
        { id: "R3", goal: "third" },
      ],
    };
    const editR1: Req = {
      ...baseReq,
      items: [
        { id: "R1", goal: "edited" },
        { id: "R2", goal: "keep" },
        { id: "R3", goal: "third" },
      ],
    };
    const delVsEdit = tryMergeStructuredBlock(baseReq, delR1, editR1);
    expect(delVsEdit?.hasConflict).toBe(true);
    expect(delVsEdit?.detail).toEqual(["items.R1"]);
    expect(specBlockIssues(delVsEdit!.merged)).toEqual([]);

    // Same edit vs delete in reverse direction (proposal edits, current deletes)
    const editVsDel = tryMergeStructuredBlock(baseReq, editR1, delR1);
    expect(editVsDel?.hasConflict).toBe(true);
    expect(editVsDel?.detail).toEqual(["items.R1"]);
    expect(specBlockIssues(editVsDel!.merged)).toEqual([]);

    // Concurrent same-key addition with different contents reports pinpointed conflict
    const addSameProp: Req = {
      ...baseReq,
      items: [...baseReq.items, { id: "R4", goal: "案A" }],
    };
    const addSameCurr: Req = {
      ...baseReq,
      items: [...baseReq.items, { id: "R4", goal: "案B" }],
    };
    const addSameRes = tryMergeStructuredBlock(
      baseReq,
      addSameProp,
      addSameCurr,
    );
    expect(addSameRes?.hasConflict).toBe(true);
    expect(addSameRes?.detail).toEqual(["items.R4"]);

    // Divergent reordering of keyed array reports items.order conflict
    const reorderProp: Req = {
      ...baseReq,
      items: [baseReq.items[1]!, baseReq.items[0]!, baseReq.items[2]!],
    };
    const reorderCurr: Req = {
      ...baseReq,
      items: [baseReq.items[2]!, baseReq.items[1]!, baseReq.items[0]!],
    };
    const reorderRes = tryMergeStructuredBlock(
      baseReq,
      reorderProp,
      reorderCurr,
    );
    expect(reorderRes?.hasConflict).toBe(true);
    expect(reorderRes?.detail).toEqual(["items.order"]);

    // Duplicate keys in an unvalidated array fall back cleanly without silently dropping items
    const dupBase = {
      id: "req",
      type: "requirements",
      title: "要件",
      items: [
        { id: "R1", goal: "a" },
        { id: "R1", goal: "b" },
      ],
    } as unknown as Block;
    const dupProp = {
      ...dupBase,
      items: [{ id: "R1", goal: "c" }],
    } as unknown as Block;
    const dupCurr = {
      ...dupBase,
      items: [{ id: "R1", goal: "d" }],
    } as unknown as Block;
    const dupRes = tryMergeStructuredBlock(dupBase, dupProp, dupCurr);
    expect(dupRes?.hasConflict).toBe(true);
    expect(dupRes?.detail).toEqual(["items"]);
  });

  test("reserved property names (__proto__, constructor, toString) do not pollute Object.prototype", () => {
    const beforeProto = ({} as Record<string, unknown>).polluted;
    const base = {
      id: "d1",
      type: "diagram",
      title: "図",
      source: "flowchart LR\nA-->B",
      nodes: { A: { summary: "A" } },
    } as unknown as Block;
    const propNodes: Record<string, unknown> = { A: { summary: "A" } };
    Object.defineProperty(propNodes, "__proto__", {
      value: { polluted: "yes" },
      enumerable: true,
      writable: true,
      configurable: true,
    });
    const prop = { ...base, nodes: propNodes } as unknown as Block;
    const curr = {
      ...base,
      nodes: {
        A: { summary: "A" },
        constructor: { summary: "ctor" },
        toString: { summary: "str" },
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
    expect(propJiku).not.toBe(baseJiku);
    expect(currJiku).not.toBe(baseJiku);
    const propDoc = parseSpecJiku(propJiku);
    const currDoc = parseSpecJiku(currJiku);
    const merged = mergeSpecDocuments(baseDoc, propDoc, currDoc);
    expect(merged.conflicts).toEqual([]);
    const formatted = formatSpecJiku(merged.result);
    const reparsed = parseSpecJiku(formatted);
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

    const next = docOf(md("a"));
    inheritPageMetadata(next, {
      ...docOf(md("a")),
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
  // Deterministic PRNG (Mulberry32) so failures are 100% reproducible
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
        // Add a column to an existing table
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
        // Edit description or type of an existing non-PK column
        const t = pick(rng, tables);
        const col = t.columns[t.columns.length - 1]!;
        if (rng() > 0.5) {
          col.description = `${tag}_desc_${i}`;
        } else {
          col.type = pick(rng, ["text", "varchar(64)", "citext"]);
        }
      } else if (op === 2) {
        // Add a new table
        const name = `tbl_${tag}_${i}`;
        if (!tables.some((t) => t.name === name)) {
          tables.push({
            name,
            columns: [{ name: "id", type: "uuid", nullable: false }],
            primary_key: ["id"],
          });
        }
      } else if (op === 3 && tables.length > 1) {
        // Remove a non-referenced extra table
        const removable = tables.filter((t) => t.name !== "users");
        if (removable.length > 0) {
          const victim = pick(rng, removable);
          const idx = tables.findIndex((t) => t.name === victim.name);
          if (idx >= 0) tables.splice(idx, 1);
        }
      } else if (op === 4) {
        // Toggle/edit an index (columns vs expression) on the users table (which always has email)
        const usersTable = tables.find((t) => t.name === "users")!;
        usersTable.indexes = [
          rng() > 0.5
            ? { name: "idx_email", columns: ["email"] }
            : { name: "idx_email", expression: `lower(email)` },
        ];
      } else if (op === 5 && tables.length > 1) {
        // Reorder tables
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
      } else if (blk.type === "markdown" && rng() < 0.5) {
        blocks[idx] = { ...blk, body: `${blk.body}_${tag}` };
      }
    }
    if (rng() < 0.3) {
      blocks.push(md(`extra_${tag}`, `body_${tag}`));
    }
    if (rng() < 0.2 && blocks.length > 1) {
      // Delete a markdown block
      const mdIdx = blocks.findIndex((b) => b.type === "markdown");
      if (mdIdx >= 0) blocks.splice(mdIdx, 1);
    }
    if (rng() < 0.2 && blocks.length > 1) {
      // Swap two blocks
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
      blocks: [baseEr, md("intro", "基準本文"), md("notes", "補足")],
    };
    expect(specDocumentIssues(baseDoc)).toEqual([]);

    for (let iter = 0; iter < 250; iter++) {
      const proposal = mutateDocument(rng, baseDoc, `p${iter}`);
      const current = mutateDocument(rng, baseDoc, `c${iter}`);
      expect(specDocumentIssues(proposal)).toEqual([]);
      expect(specDocumentIssues(current)).toEqual([]);

      // 1. Algebraic identity laws
      const idLeft = mergeSpecDocuments(baseDoc, baseDoc, current);
      expect(idLeft.conflicts).toEqual([]);
      expect(equalSpecDocument(idLeft.result, current)).toBe(true);

      const idRight = mergeSpecDocuments(baseDoc, proposal, baseDoc);
      expect(idRight.conflicts).toEqual([]);
      expect(equalSpecDocument(idRight.result, proposal)).toBe(true);

      const idSame = mergeSpecDocuments(baseDoc, proposal, proposal);
      expect(idSame.conflicts).toEqual([]);
      expect(equalSpecDocument(idSame.result, proposal)).toBe(true);

      // The generated documents always retain the ER block and have no split-view references.
      const merged = mergeSpecDocuments(baseDoc, proposal, current);
      const resultIssues = specDocumentIssues(merged.result);
      expect(resultIssues).toEqual([]);

      // 3. Action consistency invariant: availableMergeActions matches actual schema + hasOutsideConflictEdits rules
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
      const canProp = pageLevel || !hasOutsideConflictEdits(page, proposal);
      const canCurr = pageLevel || !hasOutsideConflictEdits(page, current);
      expect(actions.includes("keep_proposal")).toBe(canProp);
      expect(actions.includes("keep_current")).toBe(canCurr);

      // 4. Every non-conflicting block outside conflicts is protected against undeclared modification
      if (!pageLevel) {
        expect(
          hasOutsideConflictEdits(page, {
            ...merged.result,
            blocks: [...merged.result.blocks, md("undeclared_sneak", "x")],
          }),
        ).toBe(true);
      }
    }
  });
});

test("the same change on both sides is not a conflict", () => {
  const base: SpecDocument = { ...docOf(md("a")), description: "旧" };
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
