import { expect, test } from "bun:test";
import { parseSpecJiku } from "../src/specs/jiku";
import {
  importOpenApiToSpec,
  importSqlDdlToSpec,
} from "../src/specs/importers";

const sampleOpenApi = `
openapi: 3.1.0
info:
  title: 注文管理 API
  description: 注文の作成・参照を行う REST API
security:
  - bearerAuth: []
components:
  securitySchemes:
    bearerAuth:
      type: http
      scheme: bearer
      bearerFormat: JWT
    apiKeyAuth:
      type: apiKey
      in: header
      name: X-API-Key
    oauthAuth:
      type: oauth2
      flows: {}
    oidcAuth:
      type: openIdConnect
      openIdConnectUrl: https://auth.example.test/.well-known/openid-configuration
    basicAuth:
      type: http
      scheme: basic
  parameters:
    OrderId:
      name: orderId
      in: path
      required: false
      description: 注文 ID
      schema:
        type: string
        format: uuid
      example: ord_001
  headers:
    RateLimit:
      description: 残リクエスト数
      schema:
        type: integer
      example: 50
  schemas:
    Order:
      type: object
      required: [id, items]
      additionalProperties: false
      properties:
        id:
          type: string
        items:
          type: array
          items:
            $ref: "#/components/schemas/OrderItem"
        parent:
          $ref: "#/components/schemas/TreeNode"
    OrderItem:
      type: object
      properties:
        sku:
          type: string
        qty:
          type: integer
    TreeNode:
      type: object
      properties:
        label:
          type: string
        children:
          type: array
          items:
            $ref: "#/components/schemas/TreeNode"
    ErrorBody:
      type: object
      properties:
        code:
          type: string
  requestBodies:
    CreateOrderBody:
      description: 新規注文データ
      required: true
      content:
        application/json; charset=utf-8:
          schema:
            $ref: "#/components/schemas/Order"
          example:
            id: ord_001
            items:
              - sku: SKU-1
                qty: 2
        "*/*":
          schema:
            type: string
  responses:
    BadRequest:
      description: 入力不正
      content:
        application/json:
          schema:
            $ref: "#/components/schemas/ErrorBody"
paths:
  /api/orders:
    post:
      operationId: createOrder
      summary: 注文を作成する
      description: 決済前に注文レコードを登録する。
      tags: [注文]
      requestBody:
        $ref: "#/components/requestBodies/CreateOrderBody"
      responses:
        "201":
          description: 作成完了
          headers:
            X-RateLimit-Remaining:
              $ref: "#/components/headers/RateLimit"
          content:
            application/json:
              schema:
                $ref: "#/components/schemas/Order"
        "400":
          $ref: "#/components/responses/BadRequest"
        "2XX":
          description: 範囲コードは未対応
  /api/orders/{orderId}:
    parameters:
      - $ref: "#/components/parameters/OrderId"
      - name: X-Trace-Id
        in: header
        required: false
        schema:
          type: string
    get:
      summary: 注文詳細を取得する
      security:
        - apiKeyAuth: []
          basicAuth: []
        - oauthAuth: []
        - oidcAuth: []
      parameters:
        - name: x-trace-id
          in: header
          required: true
          description: トレース ID（操作側で上書き）
          schema:
            type: string
        - name: expand
          in: query
          required: false
          schema:
            type: array
            items:
              type: string
      responses:
        "200":
          description: 取得成功
          content:
            application/json:
              schema:
                $ref: "#/components/schemas/Order"
        default:
          description: 予期しないエラー
          content:
            application/json:
              schema:
                $ref: "#/components/schemas/ErrorBody"
  /api/health:
    get:
      summary: ヘルスチェック
      security: []
      responses: {}
`;

test("importOpenApiToSpec converts OpenAPI 3.x with local $ref, cycles, security schemes, and produces valid Jiku", () => {
  const result = importOpenApiToSpec(sampleOpenApi, {
    specKey: "API-ORDERS",
    groupKey: "detail_design",
    docStatus: "draft",
    sourceCommit: "9f57d85",
  });

  expect(result.document.spec_key).toBe("API-ORDERS");
  expect(result.document.type).toBe("api");
  expect(result.document.title).toBe("注文管理 API");
  expect(result.document.description).toBe("注文の作成・参照を行う REST API");
  expect(result.document.group_key).toBe("detail_design");
  expect(result.document.doc_status).toBe("draft");
  expect(result.document.source_commit).toBe("9f57d85");
  expect(result.document.blocks).toHaveLength(3);

  const postOp = result.document.blocks[0];
  expect(postOp?.type).toBe("api_operation");
  if (postOp?.type !== "api_operation") throw new Error("unreachable");
  expect(postOp.id).toBe("createOrder");
  expect(postOp.display?.menu_group).toBe("注文");
  expect(postOp.method).toBe("POST");
  expect(postOp.path).toBe("/api/orders");
  expect(postOp.authentication).toBe("Bearer (JWT)");
  expect(postOp.description).toBe("決済前に注文レコードを登録する。");
  expect(postOp.request_body?.required).toBe(true);
  expect(Object.keys(postOp.request_body?.content ?? {})).toEqual([
    "application/json",
  ]);
  expect(postOp.request_body?.content["application/json"]?.example).toEqual({
    id: "ord_001",
    items: [{ sku: "SKU-1", qty: 2 }],
  });
  expect(postOp.responses["201"]?.headers).toEqual([
    {
      name: "X-RateLimit-Remaining",
      type: "integer",
      description: "残リクエスト数",
      example: "50",
    },
  ]);
  expect(postOp.responses["400"]?.description).toBe("入力不正");
  expect(postOp.responses["2XX"]).toBeUndefined();

  const getOp = result.document.blocks[1];
  if (getOp?.type !== "api_operation") throw new Error("unreachable");
  expect(getOp.authentication).toBe(
    "API Key (header: X-API-Key) + HTTP basic / OAuth 2.0 (oauthAuth) / OpenID Connect (oidcAuth)",
  );
  // Path param forced to required: true and header deduplicated case-insensitively with operation override winning
  expect(getOp.parameters).toEqual([
    {
      name: "orderId",
      in: "path",
      type: "string (uuid)",
      required: true,
      description: "注文 ID",
      example: "ord_001",
    },
    {
      name: "x-trace-id",
      in: "header",
      type: "string",
      required: true,
      description: "トレース ID（操作側で上書き）",
    },
    {
      name: "expand",
      in: "query",
      type: "string[]",
      required: false,
    },
  ]);

  const healthOp = result.document.blocks[2];
  if (healthOp?.type !== "api_operation") throw new Error("unreachable");
  expect(healthOp.authentication).toBe("認証不要");
  expect(healthOp.responses["200"]?.description).toBe("成功（要確認）");

  // Warnings recorded for cycle, invalid media type, invalid status, path param auto-fix, missing responses
  expect(result.warnings.some((w) => w.includes("循環スキーマ参照"))).toBe(
    true,
  );
  expect(result.warnings.some((w) => w.includes("*/*"))).toBe(true);
  expect(result.warnings.some((w) => w.includes("2XX"))).toBe(true);
  expect(result.warnings.some((w) => w.includes("required: true"))).toBe(true);
  expect(result.warnings.some((w) => w.includes("既定の 200 応答"))).toBe(true);

  // Generated Jiku round-trips cleanly via parseSpecJiku
  expect(result.jiku).toContain("[spec API-ORDERS]");
  expect(parseSpecJiku(result.jiku)).toEqual(result.document);
});

test("importOpenApiToSpec handles JSON input, defaultAuth, external/unresolved/cycle/array/prototype $ref, non-finite numbers, and rejects invalid inputs", () => {
  const jsonSpec = JSON.stringify({
    openapi: "3.0.3",
    info: { title: "JSON API" },
    components: {
      schemas: {
        "a/b~c": {
          type: "integer",
          format: "int64",
        },
        list: [{ type: "boolean" }],
      },
      parameters: {
        CycleA: { $ref: "#/components/parameters/CycleB" },
        CycleB: { $ref: "#/components/parameters/CycleA" },
        ExtParam: { $ref: "./ext.yaml#/Param" },
        MissingParam: { $ref: "#/components/parameters/DoesNotExist" },
      },
    },
    paths: {
      "no-leading-slash": {
        get: { responses: { "200": { description: "skip" } } },
      },
      "/items": {
        get: {
          operationId: "123-list",
          parameters: [
            {
              name: "kind",
              in: "query",
              schema: { $ref: "#/components/schemas/a~1b~0c" },
            },
            {
              name: "flag",
              in: "query",
              schema: { $ref: "#/components/schemas/list/0" },
            },
            {
              name: "badArrIdx",
              in: "query",
              schema: { $ref: "#/components/schemas/list/notanumber" },
            },
            {
              name: "badRef",
              in: "query",
              schema: { $ref: "#/constructor" },
            },
            { $ref: "#/components/parameters/CycleA" },
            { $ref: "#/components/parameters/ExtParam" },
            { $ref: "#/components/parameters/MissingParam" },
          ],
          responses: {
            "200": {
              description: "OK",
              content: {
                "application/json": {
                  schema: { $ref: "./external.yaml#/Item" },
                  example: { ok: true, count: 0, note: null, tag: "a" },
                },
              },
            },
          },
        },
        post: {
          operationId: "123-list",
          requestBody: {
            content: {
              "*/*": { schema: { type: "string" } },
            },
          },
          responses: {
            "204": { description: "No Content" },
          },
        },
      },
    },
  });

  const res = importOpenApiToSpec(jsonSpec, {
    specKey: "API-JSON",
    defaultAuth: "セッション Cookie",
  });
  expect(res.document.blocks).toHaveLength(2);
  expect(res.document.blocks[0]?.id).toBe("op_123-list");
  expect(res.document.blocks[1]?.id).toBe("op_123-list_2");
  if (res.document.blocks[0]?.type === "api_operation") {
    expect(res.document.blocks[0].authentication).toBe("セッション Cookie");
    expect(res.document.blocks[0].parameters?.[0]?.type).toBe(
      "integer (int64)",
    );
    expect(res.document.blocks[0].parameters?.[1]?.type).toBe("boolean");
    expect(
      res.document.blocks[0].responses["200"]?.content?.["application/json"]
        ?.example,
    ).toEqual({ ok: true, count: 0, note: null, tag: "a" });
  }
  expect(res.warnings.some((w) => w.includes("外部スキーマ参照"))).toBe(true);
  expect(
    res.warnings.some((w) => w.includes("外部参照（./ext.yaml#/Param）")),
  ).toBe(true);
  expect(res.warnings.some((w) => w.includes("循環または深すぎる参照"))).toBe(
    true,
  );
  expect(
    res.warnings.some((w) =>
      w.includes("参照先（#/components/parameters/DoesNotExist）"),
    ),
  ).toBe(true);
  expect(res.warnings.some((w) => w.includes("#/constructor"))).toBe(true);
  expect(res.warnings.some((w) => w.includes("no-leading-slash"))).toBe(true);
  expect(res.warnings.some((w) => w.includes("requestBody.content"))).toBe(
    true,
  );

  // YAML .inf non-finite number sanitized to null with warning
  const infRes = importOpenApiToSpec(
    `openapi: 3.0.0
info:
  title: Inf API
paths:
  /metrics:
    get:
      responses:
        "200":
          description: ok
          content:
            application/json:
              schema:
                type: object
              example:
                ratio: .inf
`,
    { specKey: "INF", defaultAuth: "不要" },
  );
  if (infRes.document.blocks[0]?.type === "api_operation") {
    expect(
      infRes.document.blocks[0].responses["200"]?.content?.["application/json"]
        ?.example,
    ).toEqual({ ratio: null });
  }
  expect(infRes.warnings.some((w) => w.includes("非有限数値"))).toBe(true);

  // Fallback authentication warning when neither security nor defaultAuth is provided
  const noAuth = importOpenApiToSpec(
    JSON.stringify({
      openapi: "3.0.0",
      info: { title: "No Auth" },
      paths: {
        "/ping": { get: { responses: { "200": { description: "ok" } } } },
      },
    }),
    { specKey: "PING" },
  );
  if (noAuth.document.blocks[0]?.type === "api_operation") {
    expect(noAuth.document.blocks[0].authentication).toBeUndefined();
  }
  expect(noAuth.warnings.some((w) => w.includes("未記載"))).toBe(true);

  // Rejection cases (YAML alias with line/col, broken syntax, non-object root, Swagger 2.0, empty paths, 0 ops, oversize)
  expect(() =>
    importOpenApiToSpec(
      "base: &b\n  type: string\nopenapi: 3.0.0\npaths:\n  /a:\n    get:\n      summary: *b\n      responses:\n        '200':\n          description: ok\n",
      { specKey: "ALIAS" },
    ),
  ).toThrow(/7行目16列目: YAML エイリアス/);
  expect(() =>
    importOpenApiToSpec("openapi: [unclosed", { specKey: "BAD-YAML" }),
  ).toThrow("入力の解析に失敗しました");
  expect(() =>
    importOpenApiToSpec("- just-an-array", { specKey: "ARR" }),
  ).toThrow("ルートはオブジェクト");
  expect(() =>
    importOpenApiToSpec(
      JSON.stringify({ swagger: "2.0", paths: { "/a": {} } }),
      { specKey: "SWAGGER" },
    ),
  ).toThrow("OpenAPI 3.x");
  expect(() =>
    importOpenApiToSpec(JSON.stringify({ openapi: "3.0.0", paths: {} }), {
      specKey: "EMPTY",
    }),
  ).toThrow("paths");
  expect(() =>
    importOpenApiToSpec(
      JSON.stringify({ openapi: "3.0.0", paths: { "/a": {} } }),
      { specKey: "NOOP" },
    ),
  ).toThrow("API 操作");
  expect(() =>
    importOpenApiToSpec("a".repeat(1_000_001), { specKey: "HUGE" }),
  ).toThrow("100 万文字");
});

test("importSqlDdlToSpec parses PostgreSQL/SQLite/MySQL DDL including PKs, FKs, CHECK enums, partial/expression indexes, and ALTER TABLE", () => {
  const ddl = `
    -- ユーザーと注文のスキーマ定義
    CREATE TABLE IF NOT EXISTS "public"."users" (
      "id" text PRIMARY KEY NOT NULL COMMENT '利用者 ID',
      \`email\` varchar(255) NOT NULL UNIQUE,
      status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
      note text DEFAULT '-- not a comment',
      created_at integer NOT NULL DEFAULT (unixepoch())
    );
    /* 注文テーブル */
    CREATE TABLE orders (
      id text NOT NULL,
      user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE ON UPDATE RESTRICT,
      external_org_id text REFERENCES external_orgs(id),
      amount numeric(10, 2) NOT NULL DEFAULT 0,
      status text NOT NULL,
      PRIMARY KEY (id),
      CONSTRAINT orders_user_amount_uq UNIQUE (user_id, amount),
      CHECK (status IN ('draft', 'paid', 'cancelled'))
    );
    CREATE TABLE order_items (
      order_id text NOT NULL,
      line_no integer NOT NULL,
      sku text NOT NULL,
      PRIMARY KEY (order_id, line_no),
      CONSTRAINT fk_item_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE ON UPDATE NO ACTION
    );
    ALTER TABLE users ADD COLUMN deleted_at integer;
    CREATE UNIQUE INDEX users_active_email_idx ON public.users (email ASC) WHERE deleted_at IS NULL;
    CREATE INDEX users_lower_email_idx ON users USING btree (lower(email));
    CREATE INDEX orphan_idx ON missing_table (col1);
  `;

  const result = importSqlDdlToSpec(ddl, {
    specKey: "DB-CORE",
    title: "コア DB モデル",
    docStatus: "active",
    sourceCommit: "abc1234",
    blockId: "core_schema",
    blockTitle: "コアテーブル定義",
  });

  expect(result.document.spec_key).toBe("DB-CORE");
  expect(result.document.type).toBe("table");
  expect(result.document.title).toBe("コア DB モデル");
  expect(result.document.doc_status).toBe("active");
  expect(result.document.source_commit).toBe("abc1234");

  const block = result.document.blocks[0];
  expect(block?.type).toBe("data_model");
  if (block?.type !== "data_model" || block.mode !== "physical")
    throw new Error("unreachable");
  expect(block.id).toBe("core_schema");
  expect(block.title).toBe("コアテーブル定義");
  expect(block.tables.map((t) => t.name)).toEqual([
    "users",
    "orders",
    "order_items",
  ]);

  const users = block.tables[0]!;
  expect(users.primary_key).toEqual(["id"]);
  expect(users.columns.find((c) => c.name === "id")).toEqual({
    name: "id",
    type: "text",
    nullable: false,
    description: "利用者 ID",
  });
  expect(users.columns.find((c) => c.name === "status")).toMatchObject({
    name: "status",
    type: "text",
    nullable: false,
    default: "'active'",
    check: "status IN ('active', 'suspended')",
    enum: ["active", "suspended"],
  });
  expect(users.columns.find((c) => c.name === "note")?.default).toBe(
    "'-- not a comment'",
  );
  expect(users.columns.find((c) => c.name === "created_at")?.default).toBe(
    "(unixepoch())",
  );
  expect(users.columns.find((c) => c.name === "deleted_at")).toEqual({
    name: "deleted_at",
    type: "integer",
    nullable: true,
  });
  expect(users.indexes).toEqual([
    { name: "users_email_uq", columns: ["email"], unique: true },
    {
      name: "users_active_email_idx",
      columns: ["email"],
      where: "deleted_at IS NULL",
      unique: true,
    },
    { name: "users_lower_email_idx", expression: "lower(email)" },
  ]);

  const orders = block.tables[1]!;
  expect(orders.columns.find((c) => c.name === "amount")?.type).toBe(
    "numeric(10, 2)",
  );
  expect(orders.columns.find((c) => c.name === "status")?.enum).toEqual([
    "draft",
    "paid",
    "cancelled",
  ]);
  expect(orders.foreign_keys).toEqual([
    {
      columns: ["user_id"],
      table: "users",
      references: ["id"],
      on_delete: "CASCADE",
      on_update: "RESTRICT",
    },
  ]);

  const items = block.tables[2]!;
  expect(items.primary_key).toEqual(["order_id", "line_no"]);
  expect(items.indexes).toBeUndefined();
  expect(items.foreign_keys).toEqual([
    {
      columns: ["order_id"],
      table: "orders",
      references: ["id"],
      on_delete: "CASCADE",
      on_update: "NO ACTION",
    },
  ]);

  expect(result.warnings.some((w) => w.includes("external_orgs"))).toBe(true);
  expect(result.warnings.some((w) => w.includes("missing_table"))).toBe(true);
  expect(parseSpecJiku(result.jiku)).toEqual(result.document);
});

test("importSqlDdlToSpec handles missing PK fallback, unique-index vs partial-index FKs, duplicate/invalid FKs/tables/indexes, and error boundaries", () => {
  const ddl = `
    CREATE TABLE "audit-log" (
      actor text NOT NULL,
      entry_id text,
      UNIQUE (entry_id)
    );
    CREATE TABLE "audit-log" (
      dup_id text PRIMARY KEY
    );
    CREATE TABLE no_cols (
      CHECK (1 = 1)
    );
    CREATE TABLE accounts (
      id text PRIMARY KEY,
      code text NOT NULL,
      partial_code text,
      non_unique_code text,
      tier integer CHECK (tier IN (1, 2, 3))
    );
    CREATE UNIQUE INDEX accounts_code_uq ON accounts (code COLLATE NOCASE DESC NULLS LAST);
    CREATE UNIQUE INDEX accounts_code_uq ON accounts (code);
    CREATE UNIQUE INDEX accounts_partial_uq ON accounts (partial_code) WHERE partial_code IS NOT NULL;
    CREATE INDEX accounts_non_uq ON accounts (non_unique_code);
    CREATE TABLE events (
      seq integer,
      payload text
    );
    CREATE TABLE refs (
      id text PRIMARY KEY,
      event_seq integer REFERENCES events ON DELETE SET NULL ON UPDATE SET DEFAULT,
      acct_code text REFERENCES accounts(code),
      partial_ref text REFERENCES accounts(partial_code),
      non_uq_ref text REFERENCES accounts(non_unique_code),
      bad_fk text REFERENCES events(payload),
      FOREIGN KEY (acct_code) REFERENCES accounts(code),
      FOREIGN KEY (acct_code, event_seq) REFERENCES accounts(code),
      FOREIGN KEY (ghost_col) REFERENCES accounts(id)
    );
  `;
  const res = importSqlDdlToSpec(ddl, { specKey: "DB-EDGE" });
  const block = res.document.blocks[0];
  if (block?.type !== "data_model" || block.mode !== "physical")
    throw new Error("unreachable");
  expect(block.tables.map((t) => t.name)).toEqual([
    "audit_log",
    "accounts",
    "events",
    "refs",
  ]);
  // entry_id is the 2nd column, proving unique-index fallback beat first-column fallback
  expect(block.tables[0]?.primary_key).toEqual(["entry_id"]);
  expect(block.tables[0]?.columns[1]?.nullable).toBe(false);
  expect(block.tables[0]?.foreign_keys).toBeUndefined();

  const accounts = block.tables[1]!;
  expect(accounts.columns.find((c) => c.name === "tier")).toEqual({
    name: "tier",
    type: "integer",
    nullable: true,
    check: "tier IN (1, 2, 3)",
  });
  expect(accounts.indexes).toEqual([
    { name: "accounts_code_uq", columns: ["code"], unique: true },
    {
      name: "accounts_partial_uq",
      columns: ["partial_code"],
      where: "partial_code IS NOT NULL",
      unique: true,
    },
    { name: "accounts_non_uq", columns: ["non_unique_code"] },
  ]);

  expect(block.tables[2]?.primary_key).toEqual(["seq"]);
  expect(block.tables[2]?.columns[0]?.nullable).toBe(false);
  expect(block.tables[2]?.indexes).toBeUndefined();
  expect(block.tables[2]?.foreign_keys).toBeUndefined();

  expect(block.tables[3]?.foreign_keys).toEqual([
    {
      columns: ["event_seq"],
      table: "events",
      references: ["seq"],
      on_delete: "SET NULL",
      on_update: "SET DEFAULT",
    },
    {
      columns: ["acct_code"],
      table: "accounts",
      references: ["code"],
    },
  ]);

  expect(res.warnings.some((w) => w.includes("audit-log"))).toBe(true);
  expect(res.warnings.some((w) => w.includes("重複する CREATE TABLE"))).toBe(
    true,
  );
  expect(res.warnings.some((w) => w.includes("有効なカラム定義がない"))).toBe(
    true,
  );
  expect(
    res.warnings.some((w) => w.includes("重複索引 accounts_code_uq")),
  ).toBe(true);
  expect(res.warnings.some((w) => w.includes("PRIMARY KEY がない"))).toBe(true);
  expect(res.warnings.some((w) => w.includes("カラム対応が不正"))).toBe(true);
  expect(res.warnings.some((w) => w.includes("accounts(partial_code)"))).toBe(
    true,
  );
  expect(
    res.warnings.some((w) => w.includes("accounts(non_unique_code)")),
  ).toBe(true);
  expect(res.warnings.some((w) => w.includes("events(payload)"))).toBe(true);
  expect(parseSpecJiku(res.jiku)).toEqual(res.document);

  expect(() =>
    importSqlDdlToSpec("-- comments only\nSELECT 1;", { specKey: "EMPTY" }),
  ).toThrow("CREATE TABLE");
  expect(() =>
    importSqlDdlToSpec("a".repeat(1_000_001), { specKey: "HUGE" }),
  ).toThrow("100 万文字");
});

test("importOpenApiToSpec guards __proto__ keys, $ref sibling cycles, DAG expansion bombs, RFC 6901 decoding, empty types/security, and merge aliases", () => {
  // 1. Literal __proto__ keys, OpenAPI 3.1 $ref siblings + cyclic sibling items, RFC 6901 ~01 & %20, empty type/security
  const hardenedSpec = `{
    "openapi": "3.1.0",
    "info": { "title": "Hardened API" },
    "components": {
      "schemas": {
        "~1": { "type": "integer", "format": "int32" },
        "My Schema": { "type": "string", "format": "email" },
        "BaseObj": {
          "type": "object",
          "properties": { "base": { "type": "string" } }
        },
        "ChildObj": { "type": "boolean" },
        "ExtendedObj": {
          "$ref": "#/components/schemas/BaseObj",
          "description": "extended",
          "properties": {
            "child": { "$ref": "#/components/schemas/ChildObj" },
            "__proto__": { "type": "string" }
          }
        },
        "ArrBase": { "type": "array" },
        "CyclicSibling": {
          "$ref": "#/components/schemas/ArrBase",
          "items": { "$ref": "#/components/schemas/CyclicSibling" }
        }
      }
    },
    "paths": {
      "/hardened": {
        "post": {
          "security": [{ "": [] }, { "   ": [] }],
          "parameters": [
            { "name": "tilde", "in": "query", "schema": { "$ref": "#/components/schemas/~01" } },
            { "name": "encoded", "in": "query", "schema": { "$ref": "#/components/schemas/My%20Schema" } },
            { "name": "emptyType", "in": "query", "schema": { "type": "" } },
            { "name": "blankArrType", "in": "query", "schema": { "type": ["   "] } },
            { "name": "cyclicParam", "in": "query", "schema": { "$ref": "#/components/schemas/CyclicSibling" } }
          ],
          "responses": {
            "200": {
              "description": "OK",
              "content": {
                "application/json": {
                  "schema": { "$ref": "#/components/schemas/ExtendedObj" },
                  "example": { "__proto__": { "polluted": true }, "ok": 1 }
                }
              }
            }
          }
        }
      }
    }
  }`;

  const res = importOpenApiToSpec(hardenedSpec, {
    specKey: "API-HARDENED",
    defaultAuth: "社内認証",
  });
  expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  const op = res.document.blocks[0];
  if (op?.type !== "api_operation") throw new Error("unreachable");
  expect(op.authentication).toBe("社内認証");
  expect(op.parameters?.map((p) => [p.name, p.type])).toEqual([
    ["tilde", "integer (int32)"],
    ["encoded", "string (email)"],
    ["emptyType", "string"],
    ["blankArrType", "string"],
    ["cyclicParam", "string[]"],
  ]);
  const media = op.responses["200"]?.content?.["application/json"];
  const props = (media?.schema as Record<string, unknown>)
    ?.properties as Record<string, unknown>;
  expect(props?.base).toEqual({ type: "string" });
  expect(props?.child).toEqual({ type: "boolean" });
  expect(Object.hasOwn(props, "__proto__")).toBe(true);
  expect(
    Object.hasOwn(media?.example as Record<string, unknown>, "__proto__"),
  ).toBe(true);
  expect(res.warnings.some((w) => w.includes("循環スキーマ参照"))).toBe(true);
  expect(parseSpecJiku(res.jiku)).toEqual(res.document);

  // 1b. Deep nesting (>16), boolean $ref schema, union/enum/bare-array/multi-type formatting, and placeholder descriptions
  let deepSchema: Record<string, unknown> = { type: "string" };
  for (let d = 0; d < 18; d += 1) {
    deepSchema = { type: "object", properties: { next: deepSchema } };
  }
  const extraTypesRes = importOpenApiToSpec(
    JSON.stringify({
      openapi: "3.1.0",
      info: { title: "Extra Types" },
      components: {
        schemas: {
          AlwaysTrue: true,
          AlwaysFalse: false,
        },
      },
      paths: {
        "/types": {
          get: {
            parameters: [
              {
                name: "bTrue",
                in: "query",
                schema: { $ref: "#/components/schemas/AlwaysTrue" },
              },
              {
                name: "bFalse",
                in: "query",
                schema: { $ref: "#/components/schemas/AlwaysFalse" },
              },
              {
                name: "multi",
                in: "query",
                schema: { type: ["string", "null"] },
              },
              {
                name: "bareArr",
                in: "query",
                schema: { type: "array" },
              },
              {
                name: "enumP",
                in: "query",
                schema: { enum: ["a", "b"] },
              },
              {
                name: "unionP",
                in: "query",
                schema: { oneOf: [{ type: "string" }, { type: "integer" }] },
              },
              {
                name: "missingRef",
                in: "query",
                schema: { $ref: "#/components/schemas/Nope" },
              },
            ],
            responses: {
              "200": {
                description: "OK",
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      properties: {
                        deep: deepSchema,
                        ext: { $ref: "./ext.yaml#/X" },
                        missing: { $ref: "#/components/schemas/Nope" },
                        boolRef: { $ref: "#/components/schemas/AlwaysFalse" },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    }),
    { specKey: "API-TYPES", defaultAuth: "認証不要" },
  );
  const typeOp = extraTypesRes.document.blocks[0];
  if (typeOp?.type !== "api_operation") throw new Error("unreachable");
  expect(typeOp.parameters?.map((p) => [p.name, p.type])).toEqual([
    ["bTrue", "any"],
    ["bFalse", "never"],
    ["multi", "string | null"],
    ["bareArr", "array"],
    ["enumP", "enum(a | b)"],
    ["unionP", "union"],
    ["missingRef", "string"],
  ]);
  const typeProps = (
    typeOp.responses["200"]?.content?.["application/json"]?.schema as Record<
      string,
      unknown
    >
  )?.properties as Record<string, unknown>;
  expect(typeProps?.ext).toEqual({ description: "外部参照: ./ext.yaml#/X" });
  expect(typeProps?.missing).toEqual({
    description: "未解決参照: #/components/schemas/Nope",
  });
  expect(typeProps?.boolRef).toBe(false);
  expect(
    extraTypesRes.warnings.some((w) => w.includes("スキーマのネストが深い")),
  ).toBe(true);
  expect(parseSpecJiku(extraTypesRes.jiku)).toEqual(extraTypesRes.document);

  // 2. YAML merge-key alias `<<: *base` rejected
  expect(() =>
    importOpenApiToSpec(
      `base: &base
  description: ok
openapi: 3.0.0
paths:
  /merge:
    get:
      responses:
        "200":
          <<: *base
`,
      { specKey: "MERGE" },
    ),
  ).toThrow(/YAML エイリアス/);
});

test("importOpenApiDagLimit bounds exponential $ref DAG expansion at maxSchemaNodes", () => {
  const schemas: Record<string, unknown> = {
    L6: { type: "string" },
  };
  for (let level = 5; level >= 0; level -= 1) {
    const propsLevel: Record<string, unknown> = {};
    for (let k = 0; k < 6; k += 1) {
      propsLevel[`p${k}`] = { $ref: `#/components/schemas/L${level + 1}` };
    }
    schemas[`L${level}`] = { type: "object", properties: propsLevel };
  }
  const dagRes = importOpenApiToSpec(
    JSON.stringify({
      openapi: "3.0.3",
      info: { title: "DAG Bomb" },
      components: { schemas },
      paths: {
        "/dag": {
          get: {
            responses: {
              "200": {
                description: "OK",
                content: {
                  "application/json": {
                    schema: { $ref: "#/components/schemas/L0" },
                  },
                },
              },
            },
          },
        },
      },
    }),
    { specKey: "API-DAG", defaultAuth: "認証不要" },
  );
  expect(
    dagRes.warnings.filter((w) => w.includes("スキーマ展開ノード数の上限")),
  ).toHaveLength(1);
  expect(dagRes.jiku).toContain("展開ノード数上限により省略");
  expect(parseSpecJiku(dagRes.jiku)).toEqual(dagRes.document);
});

test("importSqlDdlToSpec handles invalid unique indexes, key/index/unique columns, pg_dump ALTER ONLY, GENERATED IDENTITY, mixed FK quoting, ANSI backslash, INCLUDE WHERE, and bracket idents", () => {
  const ddl = `
    CREATE TABLE kv (
      key text PRIMARY KEY,
      value text NOT NULL
    );
    CREATE TABLE settings (
      id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
      key varchar(64) NOT NULL,
      unique boolean NOT NULL DEFAULT false,
      index integer NOT NULL,
      backslash_default text DEFAULT '\\',
      pg_escape_default text DEFAULT E'it\\'s ok',
      full_label text GENERATED ALWAYS AS (key || ':' || index) STORED,
      [col,with;punct] text,
      KEY idx_settings_key (key)
    );
    CREATE TABLE enum_cols (
      id text PRIMARY KEY,
      key enum('a', 'b'),
      unique enum('x', 'y')
    );
    CREATE TABLE parent_bad_idx (
      id text NOT NULL,
      email varchar(255) NOT NULL,
      UNIQUE (email(100)),
      UNIQUE (id, ghost_col)
    );
    CREATE TABLE pk_fallback_filter (
      first_col text,
      non_uq_col text,
      partial_col text,
      expr_col text,
      real_uq_a text,
      real_uq_b text
    );
    CREATE INDEX pf_non_uq ON pk_fallback_filter (non_uq_col);
    CREATE UNIQUE INDEX pf_partial ON pk_fallback_filter (partial_col) WHERE partial_col IS NOT NULL;
    CREATE UNIQUE INDEX pf_expr ON pk_fallback_filter (lower(expr_col));
    CREATE UNIQUE INDEX pf_real ON pk_fallback_filter (real_uq_a, real_uq_b);
    CREATE TABLE child_refs (
      id text PRIMARY KEY,
      kv_key text REFERENCES public."kv"(key) MATCH SIMPLE ON DELETE CASCADE,
      setting_id bigint REFERENCES public.\`settings\`(id) ON UPDATE NO ACTION,
      bad_parent_ref text REFERENCES parent_bad_idx(ghost_col),
      bad_composite_local text,
      FOREIGN KEY (bad_composite_local, ghost_local) REFERENCES pk_fallback_filter(real_uq_a, real_uq_b),
      FOREIGN KEY (bad_composite_local) REFERENCES pk_fallback_filter(real_uq_a)
    );
    ALTER TABLE ONLY public.parent_bad_idx ADD CONSTRAINT parent_bad_idx_pkey PRIMARY KEY (id);
    ALTER TABLE settings ADD COLUMN IF NOT EXISTS deleted_at integer;
    CREATE UNIQUE INDEX settings_key_inc_idx ON settings (key) INCLUDE (id) WHERE deleted_at IS NULL;
  `;

  const res = importSqlDdlToSpec(ddl, { specKey: "DB-HARDENED" });
  const block = res.document.blocks[0];
  if (block?.type !== "data_model" || block.mode !== "physical")
    throw new Error("unreachable");

  const kv = block.tables.find((t) => t.name === "kv")!;
  expect(kv.columns.map((c) => c.name)).toEqual(["key", "value"]);
  expect(kv.primary_key).toEqual(["key"]);

  const settings = block.tables.find((t) => t.name === "settings")!;
  expect(settings.primary_key).toEqual(["id"]);
  expect(
    settings.columns.find((c) => c.name === "id")?.default,
  ).toBeUndefined();
  expect(
    settings.columns.find((c) => c.name === "full_label")?.default,
  ).toBeUndefined();
  expect(settings.columns.map((c) => c.name)).toEqual([
    "id",
    "key",
    "unique",
    "index",
    "backslash_default",
    "pg_escape_default",
    "full_label",
    "col_with_punct",
    "deleted_at",
  ]);
  expect(
    settings.columns.find((c) => c.name === "backslash_default")?.default,
  ).toBe("'\\'");
  expect(
    settings.columns.find((c) => c.name === "pg_escape_default")?.default,
  ).toBe("E'it\\'s ok'");
  expect(settings.indexes).toEqual([
    { name: "idx_settings_key", columns: ["key"] },
    {
      name: "settings_key_inc_idx",
      columns: ["key"],
      where: "deleted_at IS NULL",
      unique: true,
    },
  ]);

  const enumCols = block.tables.find((t) => t.name === "enum_cols")!;
  expect(enumCols.columns.map((c) => [c.name, c.type])).toEqual([
    ["id", "text"],
    ["key", "enum('a', 'b')"],
    ["unique", "enum('x', 'y')"],
  ]);

  const parentBadIdx = block.tables.find((t) => t.name === "parent_bad_idx")!;
  expect(parentBadIdx.primary_key).toEqual(["id"]);
  expect(parentBadIdx.indexes).toBeUndefined();

  const pf = block.tables.find((t) => t.name === "pk_fallback_filter")!;
  // Skips non-unique, partial unique, and expression unique indexes; picks full unique index pf_real
  expect(pf.primary_key).toEqual(["real_uq_a", "real_uq_b"]);

  const childRefs = block.tables.find((t) => t.name === "child_refs")!;
  expect(childRefs.foreign_keys).toEqual([
    {
      columns: ["kv_key"],
      table: "kv",
      references: ["key"],
      on_delete: "CASCADE",
    },
    {
      columns: ["setting_id"],
      table: "settings",
      references: ["id"],
      on_update: "NO ACTION",
    },
  ]);

  expect(res.warnings.some((w) => w.includes("未定義カラム"))).toBe(true);
  expect(
    res.warnings.some((w) => w.includes("parent_bad_idx(ghost_col)")),
  ).toBe(true);
  expect(
    res.warnings.some((w) => w.includes("pk_fallback_filter(real_uq_a)")),
  ).toBe(true);
  expect(parseSpecJiku(res.jiku)).toEqual(res.document);
});

test("importOpenApiToSpec handles shared metadata options, blank fallbacks, 3-way ID collisions, and exact max length", () => {
  const sharedSchema = {
    type: "object",
    properties: {
      note: { type: "string", description: "word ".repeat(30).trim() },
    },
  };
  const res = importOpenApiToSpec(
    JSON.stringify({
      openapi: "3.0.3",
      info: { title: "既定タイトル", description: "既定の説明" },
      components: { schemas: { Shared: sharedSchema } },
      paths: {
        "/a": {
          get: {
            operationId: "  __foo:::__bar__  ",
            responses: {
              "200": {
                description: "ok",
                content: {
                  "application/json": {
                    schema: { $ref: "#/components/schemas/Shared" },
                  },
                },
              },
            },
          },
          post: {
            operationId: "foo_bar",
            responses: { "201": { description: "created" } },
          },
          put: {
            operationId: "foo_bar",
            responses: { "200": { description: "updated" } },
          },
          delete: {
            operationId: "___",
            responses: {
              "200": {
                description: "ok",
                content: {
                  "application/json": {
                    schema: { $ref: "#/components/schemas/Shared" },
                  },
                },
              },
            },
          },
        },
      },
    }),
    {
      specKey: "API-SHARED",
      title: "   ",
      description: "   ",
      type: "   ",
      parentKey: "PARENT-01",
      sortOrder: 7,
      defaultAuth: "不要",
    },
  );
  expect(res.document.title).toBe("既定タイトル");
  expect(res.document.description).toBe("既定の説明");
  expect(res.document.type).toBe("api");
  expect(res.document.parent_key).toBe("PARENT-01");
  expect(res.document.sort_order).toBe(7);
  expect(res.document.blocks.map((b) => b.id)).toEqual([
    "foo_bar",
    "foo_bar_2",
    "foo_bar_3",
    "op",
  ]);
  // Long space-separated description stays unwrapped in Jiku output
  expect(res.jiku).toContain("word ".repeat(30).trim());
  expect(parseSpecJiku(res.jiku)).toEqual(res.document);
});

test("importSpecLengthLimit accepts exact 1,000,000-char source and rejects 1,000,001 chars", () => {
  const baseDdl = "CREATE TABLE tiny (id int PRIMARY KEY);";
  const exact1M = `${baseDdl}-- ${"a".repeat(1_000_000 - baseDdl.length - 3)}`;
  expect(exact1M.length).toBe(1_000_000);
  expect(
    importSqlDdlToSpec(exact1M, { specKey: "DB-1M" }).document.blocks,
  ).toHaveLength(1);
  expect(() =>
    importSqlDdlToSpec(`${exact1M}x`, { specKey: "DB-OVER" }),
  ).toThrow(/100 万文字/);
});

test("importSqlDdlToSpec handles scanner edge cases (comments between tokens, doubled quotes, nested parens, trailing WHERE, no semicolon, and punctuation)", async () => {
  const {
    extractBalancedParen,
    extractTrailingWhere,
    splitTopLevelComma,
    stripSqlCommentsAndSplitStatements,
    tokenizeSqlClause,
    unquoteSqlIdent,
  } = await import("../src/specs/importers/sql-scanner");

  // Doubled quotes, comments separating tokens, */ inside block comments, arithmetic - and /,
  // lowercase e'...' escape string, quoted parens, nested parens, bracket qualified ref,
  // trailing WHERE after parens/quoted 'WHERE', and final statement without semicolon
  const edgeDdl = [
    "CREATE/* a * b / c */TABLE-- inline\nedge_parent (id int PRIMARY KEY);",
    "CREATE TABLE edge_tbl (",
    "  id int PRIMARY KEY,",
    "  quote_col text DEFAULT 'it''s;ok,here',",
    "  lower_esc text DEFAULT e'a\\'b',",
    "  neg_col int DEFAULT -1 CHECK ((neg_col - 1) / 2 < 10 AND quote_col <> ')'),",
    "  cast_col text DEFAULT ('x'::text),",
    "  ref_id int REFERENCES public.[edge_parent](id)",
    ");",
    "CREATE INDEX edge_idx ON edge_tbl (quote_col) INCLUDE (id) WITH (note = 'WHERE fake', where_flag = 1) WHERE quote_col IS NOT NULL;",
    "CREATE TABLE tail_no_semi (id int PRIMARY KEY)",
  ].join("\n");

  const res = importSqlDdlToSpec(edgeDdl, { specKey: "DB-SCAN" });
  const dm = res.document.blocks[0];
  if (dm?.type !== "data_model" || dm.mode !== "physical")
    throw new Error("unreachable");
  expect(dm.tables.map((t) => t.name)).toEqual([
    "edge_parent",
    "edge_tbl",
    "tail_no_semi",
  ]);
  const edgeTbl = dm.tables[1];
  if (!edgeTbl) throw new Error("expected edge_tbl");
  expect(edgeTbl.columns.find((c) => c.name === "quote_col")?.default).toBe(
    "'it''s;ok,here'",
  );
  expect(edgeTbl.columns.find((c) => c.name === "lower_esc")?.default).toBe(
    "e'a\\'b'",
  );
  expect(edgeTbl.columns.find((c) => c.name === "neg_col")?.default).toBe("-1");
  expect(edgeTbl.foreign_keys).toEqual([
    { columns: ["ref_id"], table: "edge_parent", references: ["id"] },
  ]);
  expect(edgeTbl.indexes).toEqual([
    {
      name: "edge_idx",
      columns: ["quote_col"],
      where: "quote_col IS NOT NULL",
    },
  ]);

  // Direct scanner edge cases: unterminated comments, trailing parens, doubled quotes in idents, punct tokens
  expect(
    stripSqlCommentsAndSplitStatements("SELECT 1; -- trailing no newline"),
  ).toEqual(["SELECT 1"]);
  expect(
    stripSqlCommentsAndSplitStatements("SELECT 1; /* unterminated"),
  ).toEqual(["SELECT 1"]);
  expect(
    stripSqlCommentsAndSplitStatements("CREATE TABLE t (x text DEFAULT ';');"),
  ).toEqual(["CREATE TABLE t (x text DEFAULT ';')"]);
  expect(
    stripSqlCommentsAndSplitStatements("CREATE TABLE t (x int CHECK (a;b));"),
  ).toEqual(["CREATE TABLE t (x int CHECK (a;b))"]);
  expect(splitTopLevelComma("a, (b, c), 'd,e', ")).toEqual([
    "a",
    "(b, c)",
    "'d,e'",
  ]);
  expect(extractBalancedParen("abc", 0)).toBeNull();
  expect(extractBalancedParen("(a ')' b)", 0)).toEqual({
    inner: "a ')' b",
    endIndex: 8,
  });
  expect(extractBalancedParen("(unterminated", 0)).toBeNull();
  expect(extractTrailingWhere("WHERE active = 1")).toBe("active = 1");
  expect(extractTrailingWhere(")WHERE active = 1")).toBe("active = 1");
  expect(extractTrailingWhere("NOWHERE active = 1")).toBeUndefined();
  expect(
    extractTrailingWhere(
      "WITH ('WHERE ignored') (WHERE nested) WHERE real = 1",
    ),
  ).toBe("real = 1");
  expect(extractTrailingWhere("WHERE   ")).toBeUndefined();

  expect(unquoteSqlIdent('  "public"."a""b"  ')).toBe('a"b');
  expect(unquoteSqlIdent("`public`.`x``y`")).toBe("x`y");
  expect(unquoteSqlIdent("public.[col name]")).toBe("col name");
  expect(unquoteSqlIdent("  plain_ident  ")).toBe("plain_ident");

  const toks = tokenizeSqlClause("a::text (unclosed");
  expect(toks).toEqual([
    { kind: "word", raw: "a", upper: "A" },
    { kind: "punct", raw: ":", upper: ":" },
    { kind: "punct", raw: ":", upper: ":" },
    { kind: "word", raw: "text", upper: "TEXT" },
    { kind: "paren", raw: "(unclosed", upper: "(UNCLOSED" },
  ]);
});

test("importSqlDdlToSpec covers generated clauses, default expressions, FK actions, CHECK enums, table constraints, expression indexes, and composite FK validation", () => {
  const ddl = `
    CREATE TABLE parent_fk (
      id int PRIMARY KEY,
      p1 text NOT NULL,
      p2 text NOT NULL,
      p3 text NOT NULL,
      CONSTRAINT uq_p1_p3 UNIQUE (p1, p3)
    );
    CREATE TABLE parent_fk (
      id int PRIMARY KEY
    );
    CREATE TABLE empty_body ();
    CREATE TABLE no_paren_invalid;

    CREATE TABLE rich_cols (
      id bigint GENERATED ALWAYS AS IDENTITY (START WITH 1) NOT NULL PRIMARY KEY,
      gen_virt text GENERATED ALWAYS AS (p_code || '_v') VIRTUAL NOT NULL,
      gen_by_def int GENERATED BY DEFAULT AS IDENTITY NOT NULL,
      explicit_null text NOT NULL NULL,
      not_null_col text CONSTRAINT col_chk NOT NULL,
      def_fn timestamptz DEFAULT now() NOT NULL,
      def_str text DEFAULT 'hello' NOT NULL,
      def_paren int DEFAULT (1 + 2) NOT NULL,
      def_word int DEFAULT 42 NOT NULL,
      "123col" text UNIQUE UNIQUE COMMENT 'it''s noted',
      "!!!" text COMMENT '   ',
      enum_col text CHECK (enum_col IN ('a''b', 'a''b', 'c')),
      non_enum_num int CHECK (non_enum_num IN (1, 2)),
      non_enum_blank text CHECK (non_enum_blank IN ('   ')),
      other_col_chk text CHECK (enum_col IN ('x')),
      tbl_enum text,
      fk_full int REFERENCES parent_fk(id) MATCH FULL ON DELETE SET NULL ON UPDATE SET DEFAULT,
      fk_partial int REFERENCES parent_fk(id) MATCH PARTIAL ON DELETE RESTRICT ON UPDATE NO ACTION,
      fk_omitted int,
      fk_bad_a text,
      fk_bad_b text,
      p_code text,
      UNIQUE KEY uq_named_key (p_code),
      UNIQUE INDEX (p_code, tbl_enum),
      UNIQUE uq_short (tbl_enum),
      INDEX (p_code, tbl_enum),
      INDEX (p_code, tbl_enum),
      FOREIGN KEY (fk_omitted) REFERENCES parent_fk ON DELETE CASCADE ON UPDATE RESTRICT,
      FOREIGN KEY (fk_bad_a, fk_bad_b) REFERENCES parent_fk (p1, p2),
      CHECK (tbl_enum IN ('open', 'closed'))
    );
    CREATE INDEX expr_space_idx ON rich_cols (def_word + 1);
    CREATE UNIQUE INDEX expr_uq_where_idx ON rich_cols (lower(p_code)) WHERE p_code IS NOT NULL;
    CREATE INDEX dup_col_idx ON rich_cols (p_code, p_code);
    ALTER TABLE nonexistent_table ADD COLUMN ghost text;
    CREATE TABLE pk_bad_fallback (
      first_c text,
      PRIMARY KEY (ghost_pk)
    );
  `;

  const res = importSqlDdlToSpec(ddl, { specKey: "DB-RICH" });
  const dm = res.document.blocks[0];
  if (dm?.type !== "data_model" || dm.mode !== "physical")
    throw new Error("unreachable");

  // Duplicate parent_fk, empty_body, and no_paren_invalid are skipped
  expect(dm.tables.map((t) => t.name)).toEqual([
    "parent_fk",
    "rich_cols",
    "pk_bad_fallback",
  ]);
  expect(
    res.warnings.some((w) => w.includes("重複する CREATE TABLE parent_fk")),
  ).toBe(true);
  expect(
    res.warnings.some((w) =>
      w.includes("テーブル empty_body に有効なカラム定義がないためスキップ"),
    ),
  ).toBe(true);

  const rich = dm.tables.find((t) => t.name === "rich_cols");
  if (!rich) throw new Error("expected rich_cols");
  const col = (name: string) => {
    const found = rich.columns.find((c) => c.name === name);
    if (!found) throw new Error(`expected column ${name}`);
    return found;
  };

  expect(col("id").nullable).toBe(false);
  expect(col("gen_virt").nullable).toBe(false);
  expect(col("gen_by_def").nullable).toBe(false);
  expect(col("explicit_null").nullable).toBe(true);
  expect(col("not_null_col").nullable).toBe(false);
  expect(col("def_fn")).toMatchObject({ default: "now()", nullable: false });
  expect(col("def_str")).toMatchObject({ default: "'hello'", nullable: false });
  expect(col("def_paren")).toMatchObject({
    default: "(1 + 2)",
    nullable: false,
  });
  expect(col("def_word")).toMatchObject({ default: "42", nullable: false });
  expect(col("col_123col").description).toBe("it's noted");
  expect(col("col_item").description).toBeUndefined();
  expect(col("enum_col").enum).toEqual(["a'b", "c"]);
  expect(col("non_enum_num").enum).toBeUndefined();
  expect(col("non_enum_blank").enum).toBeUndefined();
  expect(col("other_col_chk").enum).toBeUndefined();
  expect(col("tbl_enum").enum).toEqual(["open", "closed"]);
  expect(col("tbl_enum").check).toBe("tbl_enum IN ('open', 'closed')");

  // FK actions & composite FK rejection (p1, p2) not matching unique (p1, p3)
  expect(rich.foreign_keys).toEqual([
    {
      columns: ["fk_full"],
      table: "parent_fk",
      references: ["id"],
      on_delete: "SET NULL",
      on_update: "SET DEFAULT",
    },
    {
      columns: ["fk_partial"],
      table: "parent_fk",
      references: ["id"],
      on_delete: "RESTRICT",
      on_update: "NO ACTION",
    },
    {
      columns: ["fk_omitted"],
      table: "parent_fk",
      references: ["id"],
      on_delete: "CASCADE",
      on_update: "RESTRICT",
    },
  ]);
  expect(res.warnings.some((w) => w.includes("parent_fk(p1,p2)"))).toBe(true);

  // Deduplicated unique/inline indexes + expression indexes (space expr, unique+where, dup col)
  expect(rich.indexes).toEqual([
    { name: "rich_cols_col_123col_uq", columns: ["col_123col"], unique: true },
    { name: "uq_named_key", columns: ["p_code"], unique: true },
    {
      name: "rich_cols_p_code_tbl_enum_uq",
      columns: ["p_code", "tbl_enum"],
      unique: true,
    },
    { name: "uq_short", columns: ["tbl_enum"], unique: true },
    { name: "rich_cols_p_code_tbl_enum_idx", columns: ["p_code", "tbl_enum"] },
    { name: "expr_space_idx", expression: "def_word + 1" },
    {
      name: "expr_uq_where_idx",
      expression: "lower(p_code)",
      where: "p_code IS NOT NULL",
      unique: true,
    },
    { name: "dup_col_idx", expression: "p_code, p_code" },
  ]);

  const pkFallback = dm.tables.find((t) => t.name === "pk_bad_fallback");
  if (!pkFallback) throw new Error("expected pk_bad_fallback");
  expect(pkFallback.primary_key).toEqual(["first_c"]);
});

test("importOpenApiToSpec covers combinator/keyword $ref expansion, plural examples, security/title/response fallbacks, and version checks", () => {
  // Invalid version strings including substring "3.0" not at start ("13.0.0") must be rejected
  expect(() =>
    importOpenApiToSpec(
      JSON.stringify({ openapi: "13.0.0", paths: { "/x": { get: {} } } }),
      { specKey: "API-V13" },
    ),
  ).toThrow(/OpenAPI 3\.x/);
  expect(() =>
    importOpenApiToSpec(JSON.stringify({ paths: { "/x": { get: {} } } }), {
      specKey: "API-NOV",
    }),
  ).toThrow(/OpenAPI 3\.x/);

  const res = importOpenApiToSpec(
    JSON.stringify({
      openapi: "3.1.0",
      components: {
        securitySchemes: {
          bareHttp: { type: "http" },
          bareApiKey: { type: "apiKey" },
          mtls: { type: "mutualTLS" },
        },
        schemas: {
          Tag: { type: "string" },
          Loop: {
            type: "object",
            properties: { self: { $ref: "#/components/schemas/Loop" } },
          },
        },
      },
      paths: {
        "/bad-item": "ignored-string",
        "/combinators": {
          post: {
            summary: "Same Text",
            description: "Same Text",
            security: [
              {},
              { bareHttp: [], bareApiKey: [], mtls: [], ghostAuth: [] },
            ],
            parameters: [
              {
                name: "emptyEnum",
                in: "query",
                schema: { enum: [] },
              },
              {
                name: "pluralEx",
                in: "query",
                schema: { type: "string" },
                examples: {
                  empty: "not-object",
                  first: { value: "sample-val" },
                },
              },
            ],
            requestBody: {
              description: "作成ペイロード",
              required: false,
              content: {
                "application/json ; charset=utf-8": {
                  schema: {
                    type: "object",
                    additionalProperties: { $ref: "#/components/schemas/Tag" },
                    not: { $ref: "#/components/schemas/Tag" },
                    contains: { $ref: "#/components/schemas/Tag" },
                    allOf: [{ $ref: "#/components/schemas/Tag" }],
                    anyOf: [{ $ref: "#/components/schemas/Tag" }],
                    oneOf: [{ $ref: "#/components/schemas/Tag" }],
                    prefixItems: [{ $ref: "#/components/schemas/Tag" }],
                    properties: {
                      loop: { $ref: "#/components/schemas/Loop" },
                    },
                  },
                  examples: {
                    first: { value: { ok: true } },
                  },
                },
              },
            },
            responses: {
              "200": {
                headers: {
                  "   ": { schema: { type: "string" } },
                  "X-Bad": "not-an-object",
                },
              },
              default: {},
            },
          },
        },
        "/plain": {
          get: {
            responses: { "204": { description: "No Content" } },
          },
        },
      },
    }),
    { specKey: "API-COMB" },
  );

  // Missing info falls back to `${specKey} API 仕様` with no description
  expect(res.document.title).toBe("API-COMB API 仕様");
  expect(res.document.description).toBeUndefined();
  expect(res.document.blocks).toHaveLength(2);

  const op = res.document.blocks[0];
  if (op?.type !== "api_operation") throw new Error("unreachable");
  expect(op.id).toBe("post_combinators");
  expect(op.title).toBe("Same Text");
  // Duplicate description equal to title is omitted
  expect(op.description).toBeUndefined();
  expect(op.authentication).toBe(
    "認証不要 / bareHttp + API Key (bareApiKey) + mtls + ghostAuth",
  );
  expect(op.parameters).toEqual([
    { name: "emptyEnum", in: "query", required: false, type: "string" },
    {
      name: "pluralEx",
      in: "query",
      required: false,
      type: "string",
      example: "sample-val",
    },
  ]);
  expect(op.request_body?.description).toBe("作成ペイロード");
  expect(op.request_body?.required).toBe(false);
  const media = op.request_body?.content["application/json"];
  expect(media?.example).toEqual({ ok: true });
  expect(media?.schema).toMatchObject({
    additionalProperties: { type: "string" },
    not: { type: "string" },
    contains: { type: "string" },
    allOf: [{ type: "string" }],
    anyOf: [{ type: "string" }],
    oneOf: [{ type: "string" }],
    prefixItems: [{ type: "string" }],
    properties: {
      loop: {
        type: "object",
        properties: {
          self: { description: "循環参照: #/components/schemas/Loop" },
        },
      },
    },
  });
  expect(op.responses["200"]).toEqual({ description: "HTTP 200 応答" });
  expect(op.responses["200"]?.headers).toBeUndefined();
  expect(op.responses.default).toEqual({ description: "既定の応答" });

  const plainOp = res.document.blocks[1];
  if (plainOp?.type !== "api_operation") throw new Error("unreachable");
  expect(plainOp.id).toBe("get_plain");
  expect(plainOp.title).toBe("GET /plain");
});
