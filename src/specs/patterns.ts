import * as v from "valibot";
import {
  base,
  distinctIds,
  entries,
  extendedRef,
  id,
  markdownBody,
  nonemptyStrings,
  specRef,
  text,
  unique,
} from "./block-fields";

const maxPermissionRoles = 20;
const maxPermissionActions = 100;
const maxDecisionAlternatives = 20;
const maxConfigItems = 100;
const maxChecklistItems = 100;
const maxCodeTabs = 10;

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

export const decisionRecord = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("decision_record"),
    status: v.pipe(
      v.picklist(["proposed", "accepted", "deprecated", "superseded"]),
      v.description(
        "決定ステータス（proposed / accepted / deprecated / superseded）。",
      ),
    ),
    date: v.optional(v.pipe(text, v.description("決定日または更新日。"))),
    context: v.optional(
      v.pipe(text, v.description("判断が必要になった背景・前提。")),
    ),
    decision: v.pipe(text, v.description("採用した決定内容。")),
    alternatives: v.optional(
      v.pipe(
        entries(
          v.strictObject({
            option: text,
            pros: v.optional(text),
            cons: v.optional(text),
            reason: text,
          }),
          maxDecisionAlternatives,
        ),
        v.description("比較検討した代替案と不採用理由。"),
      ),
    ),
    consequences: v.optional(
      v.pipe(
        nonemptyStrings,
        v.description("決定による影響・トレードオフ一覧。"),
      ),
    ),
    superseded_by: v.optional(
      v.pipe(
        specRef,
        v.description(
          "置換後の decision_record 参照（status: superseded 時は必須）。",
        ),
      ),
    ),
  }),
  v.description("設計判断記録（ADR: 背景・決定・代替案・影響）。"),
  v.check(
    (block) => block.status !== "superseded" || Boolean(block.superseded_by),
    "status が superseded の場合は superseded_by を指定してください。",
  ),
  v.metadata({
    if: {
      properties: { status: { const: "superseded" } },
      required: ["status"],
    },
    // biome-ignore lint/suspicious/noThenProperty: JSON Schema conditional keyword.
    then: { required: ["superseded_by"] },
  }),
);

export const configDefinitions = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("config_definitions"),
    items: v.pipe(
      entries(
        v.pipe(
          v.strictObject({
            key: text,
            kind: v.picklist(["env", "flag", "setting"]),
            type: text,
            required: v.boolean(),
            default: v.optional(text),
            values: v.optional(v.pipe(v.record(text, text), v.minEntries(1))),
            secret: v.optional(v.boolean()),
            restart_required: v.optional(v.boolean()),
            description: v.optional(text),
            impact: v.optional(text),
          }),
          v.check(
            (item) =>
              !(
                item.secret &&
                (item.default !== undefined || item.values !== undefined)
              ),
            "secret が true の設定項目には default や values を指定できません。",
          ),
          v.metadata({
            if: {
              properties: { secret: { const: true } },
              required: ["secret"],
            },
            // biome-ignore lint/suspicious/noThenProperty: JSON Schema conditional keyword.
            then: {
              not: {
                anyOf: [{ required: ["default"] }, { required: ["values"] }],
              },
            },
          }),
        ),
        maxConfigItems,
      ),
      v.description("環境変数・機能フラグ・設定項目の一覧。"),
    ),
  }),
  v.description(
    "環境変数・機能フラグ・設定値定義表（秘匿値の既定値誤記を防止）。",
  ),
  v.check(
    ({ items }) => unique(items.map((item) => item.key)),
    "設定キーが重複しています。",
  ),
);

export const checklistKinds = ["verify", "todo"] as const;
export type ChecklistKind = (typeof checklistKinds)[number];

export const checklist = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("checklist"),
    kind: v.optional(
      v.pipe(
        v.picklist(checklistKinds),
        v.description(
          "用途（verify: QA/確認チェックリスト［既定］ / todo: 作業 TODO 一覧）。",
        ),
      ),
    ),
    items: v.pipe(
      entries(
        v.strictObject({
          id: v.optional(id),
          title: text,
          done: v.optional(v.boolean()),
          category: v.optional(text),
          required: v.optional(v.boolean()),
          evidence: v.optional(text),
          ref: v.optional(extendedRef),
        }),
        maxChecklistItems,
      ),
      v.description("確認項目またはタスクの一覧。"),
    ),
  }),
  v.description(
    "チェックリスト／TODO 一覧（確認チェックと作業タスクを kind で切り替え）。",
  ),
  v.check(
    ({ items }) => unique(items.flatMap((item) => (item.id ? [item.id] : []))),
    "チェック項目の ID が重複しています。",
  ),
);

const compareSide = v.strictObject({
  title: text,
  body: markdownBody,
});

export const compare = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("compare"),
    mode: v.pipe(
      v.picklist(["before_after", "do_dont", "side_by_side"]),
      v.description("比較形式（before_after / do_dont / side_by_side）。"),
    ),
    left: v.pipe(compareSide, v.description("左ペイン（変更前・推奨・案A）。")),
    right: v.pipe(
      compareSide,
      v.description("右ペイン（変更後・非推奨・案B）。"),
    ),
  }),
  v.description("2案比較ブロック（Before/After・Do/Don't・並列比較）。"),
);

const codeLanguage = v.pipe(
  text,
  v.regex(
    /^[A-Za-z0-9_+#.-]+$/,
    "言語名は英数字と _ + # . - で指定してください。",
  ),
);

export const codeTabs = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("code_tabs"),
    tabs: v.pipe(
      entries(
        v.strictObject({
          title: text,
          language: v.optional(codeLanguage),
          code: text,
          caption: v.optional(text),
        }),
        maxCodeTabs,
      ),
      v.description("言語・形式別に切り替えるコードタブ一覧。"),
    ),
  }),
  v.description("複数言語・CLI 例をタブ切り替えで並べるコードブロック。"),
  v.check(
    ({ tabs }) => unique(tabs.map((tab) => tab.title)),
    "コードタブのタイトルが重複しています。",
  ),
);
