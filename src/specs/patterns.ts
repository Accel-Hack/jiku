import * as v from "valibot";
import {
  base,
  distinctIds,
  entries,
  extendedRef,
  id,
  text,
} from "./block-fields";

const maxPermissionRoles = 20;
const maxPermissionActions = 100;

const permissionLevel = v.picklist(["allow", "conditional", "deny"]);

export const permissionMatrix = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("permission_matrix"),
    roles: v.pipe(
      entries(
        v.strictObject({
          id,
          title: text,
          description: v.optional(text),
        }),
        maxPermissionRoles,
      ),
      v.description("権限を評価するロール一覧。"),
    ),
    actions: v.pipe(
      entries(
        v.pipe(
          v.strictObject({
            resource: v.optional(text),
            action: text,
            permissions: v.pipe(
              v.record(id, permissionLevel),
              v.minEntries(1, "ロールごとの権限を1件以上指定してください。"),
            ),
            condition: v.optional(text),
            role_conditions: v.optional(
              v.pipe(v.record(id, text), v.minEntries(1)),
            ),
            ref: v.optional(extendedRef),
          }),
          v.metadata({
            // Matches when at least one role entry in permissions has value "conditional".
            if: {
              properties: {
                permissions: {
                  not: {
                    additionalProperties: { not: { const: "conditional" } },
                  },
                },
              },
              required: ["permissions"],
            },
            // biome-ignore lint/suspicious/noThenProperty: JSON Schema conditional keyword.
            then: {
              anyOf: [
                { required: ["condition"] },
                { required: ["role_conditions"] },
              ],
            },
          }),
        ),
        maxPermissionActions,
      ),
      v.description(
        "操作ごとのロール別権限（allow / conditional / deny）と条件。",
      ),
    ),
  }),
  v.description(
    "ロール×操作の権限マトリクス（条件付き許可の条件記述に対応）。",
  ),
  v.check(({ roles }) => distinctIds(roles), "ロール ID が重複しています。"),
  v.check(({ roles, actions }) => {
    const roleIds = new Set(roles.map((role) => role.id));
    return actions.every((entry) => {
      const keys = Object.keys(entry.permissions);
      return keys.length === roleIds.size && keys.every((k) => roleIds.has(k));
    });
  }, "各操作の permissions には、このブロックで定義したすべてのロール ID を過不足なく指定してください。"),
  v.check(({ roles, actions }) => {
    const roleIds = new Set(roles.map((role) => role.id));
    return actions.every(
      (entry) =>
        !entry.role_conditions ||
        Object.keys(entry.role_conditions).every(
          (k) =>
            roleIds.has(k) &&
            Object.hasOwn(entry.permissions, k) &&
            entry.permissions[k] === "conditional",
        ),
    );
  }, "role_conditions のキーには permissions が conditional のロール ID のみを指定してください。"),
  v.check(
    ({ actions }) =>
      actions.every((entry) =>
        Object.entries(entry.permissions).every(
          ([roleId, level]) =>
            level !== "conditional" ||
            Boolean(entry.condition) ||
            Boolean(
              entry.role_conditions &&
                Object.hasOwn(entry.role_conditions, roleId),
            ),
        ),
      ),
    "権限に conditional を含む操作には condition または該当ロールの role_conditions を指定してください。",
  ),
);
