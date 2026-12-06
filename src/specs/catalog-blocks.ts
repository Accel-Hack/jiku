import * as v from "valibot";
import {
  base,
  baseWithDisplay,
  distinctIds,
  entries,
  extendedRef,
  id,
  nonemptyStrings,
  text,
} from "./block-fields";
import { media } from "./contracts";

const maxCatalogSteps = 50;

export const eventContract = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("event_contract"),
    event_name: v.pipe(text, v.description("イベント名・トピック名。")),
    producer: v.pipe(text, v.description("発行元サービス・コンポーネント。")),
    consumer: v.pipe(text, v.description("購読先サービス・コンポーネント。")),
    delivery_guarantee: v.optional(
      v.pipe(
        v.picklist(["at_least_once", "at_most_once", "exactly_once"]),
        v.description(
          "配送保証（at_least_once / at_most_once / exactly_once）。",
        ),
      ),
    ),
    ordering: v.optional(
      v.pipe(
        v.picklist(["ordered", "unordered", "per_key"]),
        v.description("順序保証（ordered / unordered / per_key）。"),
      ),
    ),
    idempotency_key: v.optional(
      v.pipe(text, v.description("重複排除・冪等判定に使うキー。")),
    ),
    deduplication: v.optional(
      v.pipe(text, v.description("重複受信時の制御方法。")),
    ),
    out_of_order: v.optional(
      v.pipe(text, v.description("順不同受信時の扱い。")),
    ),
    retry_policy: v.optional(
      v.pipe(text, v.description("リトライ・DLQ 方針。")),
    ),
    recovery_ref: v.optional(extendedRef),
    payload: v.optional(media),
  }),
  v.description(
    "非同期イベント契約（発行元・購読先・配送/順序保証・ペイロード）。",
  ),
);

export const runbook = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("runbook"),
    trigger: v.optional(
      v.pipe(text, v.description("この手順書を実行するきっかけ・検知条件。")),
    ),
    prerequisites: v.optional(
      v.pipe(
        nonemptyStrings,
        v.description("実行前に満たすべき前提条件・権限。"),
      ),
    ),
    steps: v.pipe(
      entries(
        v.strictObject({
          id,
          title: text,
          action: text,
          command: v.optional(text),
          output: v.optional(text),
          verify: v.optional(text),
          caution: v.optional(text),
          rollback: v.optional(text),
          on_fail_step: v.optional(id),
          on_fail_ref: v.optional(extendedRef),
        }),
        maxCatalogSteps,
      ),
      v.description("順番に実施する運用手順ステップ一覧。"),
    ),
  }),
  v.description(
    "障害対応・運用手順書（コマンド・確認方法・ロールバック・失敗時分岐）。",
  ),
  v.check(({ steps }) => distinctIds(steps), "手順 ID が重複しています。"),
  v.check(({ steps }) => {
    const ids = new Set(steps.map((step) => step.id));
    return steps.every(
      (step) =>
        !step.on_fail_step ||
        (step.on_fail_step !== step.id && ids.has(step.on_fail_step)),
    );
  }, "失敗時の遷移先には同じブロック内の別の手順 ID を指定してください。"),
);

export const useCase = v.pipe(
  v.strictObject({
    ...baseWithDisplay({
      view: v.optional(
        v.pipe(
          v.picklist(["timeline", "table"]),
          v.description("初期表示モード（timeline / table）。"),
        ),
      ),
    }),
    type: v.literal("use_case"),
    actor: v.pipe(text, v.description("主アクター（利用者・ロール等）。")),
    preconditions: v.optional(
      v.pipe(nonemptyStrings, v.description("開始前の事前条件。")),
    ),
    postconditions: v.optional(
      v.pipe(nonemptyStrings, v.description("正常終了後の事後条件。")),
    ),
    main_flow: v.pipe(
      entries(
        v.pipe(
          v.strictObject({
            id,
            actor: v.optional(text),
            system: v.optional(text),
          }),
          v.check(
            (step) => Boolean(step.actor || step.system),
            "基本手順には利用者の操作またはシステムの応答を指定してください。",
          ),
          v.metadata({
            anyOf: [{ required: ["actor"] }, { required: ["system"] }],
          }),
        ),
        maxCatalogSteps,
      ),
      v.description("正常系の基本フロー手順一覧。"),
    ),
    extensions: v.optional(
      v.pipe(
        entries(
          v.strictObject({
            id,
            at_step: id,
            condition: text,
            outcome: text,
            error_ref: v.optional(extendedRef),
          }),
          maxCatalogSteps,
        ),
        v.description("基本手順の特定ステップから分岐する代替・例外フロー。"),
      ),
    ),
  }),
  v.description(
    "ユースケース仕様（アクター・事前/事後条件・基本手順・代替/例外分岐）。",
  ),
  v.check(
    ({ main_flow, extensions }) =>
      distinctIds([...main_flow, ...(extensions ?? [])]),
    "基本手順と代替・例外手順の ID が重複しています。",
  ),
  v.check(({ main_flow, extensions }) => {
    const ids = new Set(main_flow.map((step) => step.id));
    return (extensions ?? []).every((ext) => ids.has(ext.at_step));
  }, "代替・例外手順の at_step には同じブロック内の基本手順 ID を指定してください。"),
);

export const sloTargets = v.pipe(
  v.strictObject({
    ...base,
    type: v.literal("slo_targets"),
    targets: v.pipe(
      v.array(
        v.strictObject({
          category: v.picklist([
            "performance",
            "availability",
            "reliability",
            "security",
            "audit",
            "operability",
          ]),
          title: text,
          objective: text,
          measurement: v.optional(text),
          alerts: v.optional(
            entries(
              v.strictObject({
                metric: text,
                threshold: text,
                duration: text,
                severity: text,
                notify: text,
                runbook_ref: v.optional(extendedRef),
              }),
            ),
          ),
          monitoring: v.optional(text),
          runbook_ref: v.optional(extendedRef),
        }),
      ),
      v.minLength(1),
      v.description("非機能目標（SLO / SLI・監視・アラート条件）の一覧。"),
    ),
  }),
  v.description(
    "非機能要件・SLO 目標一覧（性能・可用性・信頼性・セキュリティ・監査・運用性）。",
  ),
);
