import { describe, expect, test } from "bun:test";
import type { BlockOf } from "@jiku-lang/jiku/document";
import {
  buildCrudPairInspectorItem,
  computeDeleteCascade,
  computeHopNeighborhood,
  generateSqlDdl,
  generateTypeScriptTypes,
} from "../../src/renderer/er-explorer";

const sampleModel: Extract<BlockOf<"data_model">, { mode: "physical" }> = {
  id: "db",
  title: "注文データモデル",
  type: "data_model",
  mode: "physical",
  tables: [
    {
      name: "users",
      description: "利用者",
      primary_key: ["id"],
      columns: [
        { name: "id", type: "uuid", nullable: false, description: "利用者ID" },
        {
          name: "role",
          type: "text",
          nullable: false,
          enum: ["admin", "member"],
          default: "'member'",
        },
      ],
    },
    {
      name: "orders",
      primary_key: ["id"],
      columns: [
        { name: "id", type: "uuid", nullable: false },
        { name: "user_id", type: "uuid", nullable: false },
        {
          name: "total_yen",
          type: "integer",
          nullable: false,
          check: "total_yen >= 0",
        },
        { name: "memo", type: "text", nullable: true },
      ],
      foreign_keys: [
        {
          columns: ["user_id"],
          table: "users",
          references: ["id"],
          on_delete: "CASCADE",
        },
      ],
      indexes: [
        { name: "idx_orders_user", columns: ["user_id"], unique: false },
        {
          name: "uq_orders_active",
          columns: ["user_id", "id"],
          unique: true,
          where: "total_yen > 0",
        },
      ],
    },
    {
      name: "order_items",
      primary_key: ["id"],
      columns: [
        { name: "id", type: "uuid", nullable: false },
        { name: "order_id", type: "uuid", nullable: false },
      ],
      foreign_keys: [
        {
          columns: ["order_id"],
          table: "orders",
          references: ["id"],
          on_delete: "CASCADE",
        },
      ],
    },
    {
      name: "invoices",
      primary_key: ["id"],
      columns: [
        { name: "id", type: "uuid", nullable: false },
        { name: "order_id", type: "uuid", nullable: false },
      ],
      foreign_keys: [
        {
          columns: ["order_id"],
          table: "orders",
          references: ["id"],
          on_delete: "RESTRICT",
        },
      ],
    },
    {
      name: "audit_logs",
      primary_key: ["id"],
      columns: [
        { name: "id", type: "bigint", nullable: false },
        { name: "actor_id", type: "uuid", nullable: true },
      ],
      foreign_keys: [
        {
          columns: ["actor_id"],
          table: "users",
          references: ["id"],
          on_delete: "SET NULL",
        },
      ],
    },
  ],
};

describe("er-explorer", () => {
  test("computeDeleteCascade traces multi-hop CASCADE, RESTRICT blockers, and SET NULL updates", () => {
    const res = computeDeleteCascade(sampleModel, "users");
    expect(res.origin).toBe("users");
    expect(res.cascadeCount).toBe(2); // orders + order_items
    expect(res.blockedBy).toEqual(["invoices"]);
    expect(res.setNullCount).toBe(1); // audit_logs
    expect(res.impacts.map((i) => `${i.table}:${i.action}:${i.depth}`)).toEqual(
      [
        "users:origin:0",
        "orders:cascade:1",
        "audit_logs:set_null:1",
        "order_items:cascade:2",
        "invoices:restrict:2",
      ],
    );
  });

  test("computeHopNeighborhood returns 1-hop undirected neighbors", () => {
    expect(computeHopNeighborhood(sampleModel, "orders", 1).sort()).toEqual([
      "invoices",
      "order_items",
      "orders",
      "users",
    ]);
    expect(computeHopNeighborhood(sampleModel, "invoices", 1).sort()).toEqual([
      "invoices",
      "orders",
    ]);
  });

  test("generateSqlDdl outputs CREATE TABLE, constraints, ON DELETE, and partial UNIQUE index", () => {
    const ddl = generateSqlDdl(sampleModel);
    expect(ddl).toContain("CREATE TABLE users");
    expect(ddl).toContain("CHECK (role IN ('admin', 'member'))");
    expect(ddl).toContain(
      "FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE",
    );
    expect(ddl).toContain(
      "CREATE UNIQUE INDEX uq_orders_active ON orders (user_id, id) WHERE total_yen > 0;",
    );
  });

  test("generateTypeScriptTypes outputs interfaces with enum unions and nullable fields", () => {
    const ts = generateTypeScriptTypes(sampleModel);
    expect(ts).toContain("export interface Users {");
    expect(ts).toContain('role: "admin" | "member";');
    expect(ts).toContain("total_yen: number;");
    expect(ts).toContain("memo: string | null;");
    expect(ts).toContain("export interface OrderItems {");
  });

  test("buildCrudPairInspectorItem combines function and resource refs and operations", () => {
    const crud: BlockOf<"crud_matrix"> = {
      id: "crud",
      title: "CRUD 表",
      type: "crud_matrix",
      resources: [{ id: "orders", title: "注文", ref: "spec://DB#db.orders" }],
      functions: [
        {
          id: "create-order",
          title: "注文登録",
          ref: "spec://API#create",
          access: [{ resource: "orders", operations: ["C", "R"] }],
        },
      ],
    };
    const item = buildCrudPairInspectorItem(
      crud,
      "create-order",
      "orders",
      (href) => href,
    );
    expect(item?.title).toBe("注文登録 × 注文");
    expect(item?.badge).toBe("C · R");
    expect(item?.links?.map((l) => l.specRef)).toEqual([
      "spec://API#create",
      "spec://DB#db.orders",
    ]);
  });
});
