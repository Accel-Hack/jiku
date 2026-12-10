// biome-ignore-all lint/suspicious/noArrayIndexKey: Ordered read-only Jiku lists can contain repeated labels.
import type { BlockOf } from "@jiku-lang/jiku/document";
import { Button, Disclosure, Input, Link } from "@jiku-lang/jiku/ui";
import { createElement, useMemo } from "react";
import {
  extractRunbookVariables,
  parseSloErrorBudget,
} from "../../block-enhancements";
import {
  buildBatchTimelineSvg,
  buildEventTopologySvg,
} from "../../data-flow-model";
import { useDiagramStyle } from "../../diagram-style-context";
import { serializeJsonForScript } from "../../inspector-model";
import { ReferenceLink, type ResolveLink } from "../reader-links";
import {
  CopyCodeButton,
  CopyStatusRegion,
  KeyValueTable,
  scopedAnchorId,
  Undocumented,
} from "./block-primitives";
import { JsonPayload } from "./contracts";
import { DesignTable } from "./design-table";

const ASCII_LOWERCASE_A = 97;
const ALPHABET_SIZE = 26;

const deliveryLabels = {
  at_least_once: "少なくとも1回",
  at_most_once: "最大1回",
  exactly_once: "厳密に1回",
};
const orderingLabels = {
  ordered: "順序保証あり",
  unordered: "順序保証なし",
  per_key: "キー単位で順序保証",
};

export function EventContractBlock({
  block,
  resolveLink,
}: {
  block: BlockOf<"event_contract">;
  resolveLink: ResolveLink;
}) {
  const diagramStyle = useDiagramStyle();
  const rows: { label: string; value: React.ReactNode }[] = [
    {
      label: "発行元 → 消費先",
      value: `${block.producer} → ${block.consumer}`,
    },
    {
      label: "配送保証",
      value: block.delivery_guarantee ? (
        deliveryLabels[block.delivery_guarantee]
      ) : (
        <Undocumented />
      ),
    },
    {
      label: "順序保証",
      value: block.ordering ? orderingLabels[block.ordering] : <Undocumented />,
    },
    {
      label: "冪等キー",
      value: block.idempotency_key ? (
        <code>{block.idempotency_key}</code>
      ) : (
        <Undocumented />
      ),
    },
  ];
  if (block.deduplication)
    rows.push({ label: "重複判定", value: block.deduplication });
  if (block.out_of_order)
    rows.push({ label: "遅延・順序逆転", value: block.out_of_order });
  if (block.retry_policy)
    rows.push({ label: "再送方針", value: block.retry_policy });
  if (block.recovery_ref)
    rows.push({
      label: "復旧手順",
      value: (
        <ReferenceLink
          icon="specs"
          href={block.recovery_ref}
          resolveLink={resolveLink}
          label="復旧手順を確認"
        />
      ),
    });
  const topologySvg = useMemo(
    () => buildEventTopologySvg(block, diagramStyle),
    [block, diagramStyle],
  );
  return (
    <div className="event-contract">
      <div className="contract-path">
        <strong>EVENT</strong> <code>{block.event_name}</code>
        {block.delivery_guarantee && (
          <span className="spec-badge">
            {deliveryLabels[block.delivery_guarantee]}
          </span>
        )}
        {block.ordering && (
          <span className="spec-badge subtle">
            {orderingLabels[block.ordering]}
          </span>
        )}
      </div>
      <div
        className="event-topology-wrap"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: buildEventTopologySvg escapes all XML text.
        dangerouslySetInnerHTML={{ __html: topologySvg }}
      />
      <KeyValueTable title={block.title} valueHeader="契約" rows={rows} />
      {block.payload && (
        <div className="contract-table">
          <h3>ペイロード</h3>
          <JsonPayload media={block.payload} />
        </div>
      )}
    </div>
  );
}

export function JobDetailCard({
  job,
  resolveLink,
}: {
  job: BlockOf<"job_flow">["jobs"][number];
  resolveLink: ResolveLink;
}) {
  const diagramStyle = useDiagramStyle();
  const timelineSvg = useMemo(
    () =>
      buildBatchTimelineSvg(
        {
          title: job.title,
          schedule: job.schedule ?? job.start_time ?? job.cron,
          timezone: job.timezone,
        },
        diagramStyle,
      ),
    [
      job.title,
      job.schedule,
      job.start_time,
      job.cron,
      job.timezone,
      diagramStyle,
    ],
  );
  const rows: { label: string; value: React.ReactNode }[] = [];
  if (job.inputs) rows.push({ label: "入力", value: job.inputs });
  if (job.target) rows.push({ label: "抽出条件", value: job.target });
  if (job.outputs) rows.push({ label: "出力", value: job.outputs });
  if (job.dependencies?.length)
    rows.push({
      label: "依存関係",
      value: (
        <ul className="compact-list">
          {job.dependencies.map((dep, i) => (
            <li key={i}>{dep}</li>
          ))}
        </ul>
      ),
    });
  const isBatchSpec = job.target !== undefined || job.steps !== undefined;
  if (job.idempotency || isBatchSpec) {
    rows.push({
      label: "再実行・冪等性",
      value: job.idempotency ?? <Undocumented />,
    });
  }
  if (job.monitoring?.length)
    rows.push({
      label: "運用時の確認",
      value: (
        <ul className="compact-list">
          {job.monitoring.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>
      ),
    });
  if (job.error_ref)
    rows.push({
      label: "失敗時のエラー",
      value: (
        <ReferenceLink
          icon="file"
          href={job.error_ref}
          resolveLink={resolveLink}
          label="エラー定義を確認"
        />
      ),
    });
  if (job.runbook_ref)
    rows.push({
      label: "復旧手順",
      value: (
        <ReferenceLink
          icon="file"
          href={job.runbook_ref}
          resolveLink={resolveLink}
          label="復旧手順を開く"
        />
      ),
    });
  if (job.ref)
    rows.push({
      label: "詳細仕様",
      value: (
        <ReferenceLink
          icon="specs"
          href={job.ref}
          resolveLink={resolveLink}
          label="関連仕様を確認"
        />
      ),
    });
  return (
    <div className="batch-job">
      <dl className="spec-summary-grid">
        <div>
          <dt>スケジュール</dt>
          <dd>
            {job.schedule ?? job.start_time ?? job.cron ?? <Undocumented />}
          </dd>
        </div>
        {(job.timezone || isBatchSpec) && (
          <div>
            <dt>タイムゾーン</dt>
            <dd>
              {job.timezone ? <code>{job.timezone}</code> : <Undocumented />}
            </dd>
          </div>
        )}
        {job.sla && (
          <div>
            <dt>完了目標（SLA）</dt>
            <dd>{job.sla}</dd>
          </div>
        )}
        {job.run_key && (
          <div>
            <dt>実行識別子</dt>
            <dd>
              <code>{job.run_key}</code>
            </dd>
          </div>
        )}
      </dl>
      {timelineSvg && (
        <div
          className="batch-timeline-wrap"
          // biome-ignore lint/security/noDangerouslySetInnerHtml: buildBatchTimelineSvg escapes all XML text.
          dangerouslySetInnerHTML={{ __html: timelineSvg }}
        />
      )}
      {rows.length > 0 && (
        <KeyValueTable title={job.title} valueHeader="定義" rows={rows} />
      )}
      {job.steps && (
        <DesignTable
          title="バッチステップ"
          columns={[
            "ステップ",
            "入力",
            "出力",
            "コミット単位",
            "再開キー",
            "終了コード",
          ]}
          rows={job.steps.map((s) => [
            `${s.id} · ${s.title}`,
            s.inputs,
            s.outputs,
            s.commit_unit,
            s.restart_key,
            s.exit_codes.join(" / "),
          ])}
        />
      )}
    </div>
  );
}

type RunbookStep = BlockOf<"runbook">["steps"][number];

function RunbookStepCard({
  step,
  index,
  stepAnchor,
  stepTitles,
  resolveLink,
}: {
  step: RunbookStep;
  index: number;
  stepAnchor: (stepId: string) => string;
  stepTitles: ReadonlyMap<string, string>;
  resolveLink: ResolveLink;
}) {
  return (
    <li
      id={stepAnchor(step.id)}
      className="runbook-step"
      data-runbook-step={step.id}
      tabIndex={-1}
    >
      <div className="runbook-step-header">
        <label className="step-check" data-runbook-check="" hidden>
          <Input
            type="checkbox"
            aria-label={`手順 ${index + 1} ${step.title} を完了`}
          />
          <span>完了</span>
        </label>
        <h3>
          <span className="step-badge">手順 {index + 1}</span> {step.title}
        </h3>
        <code className="step-id">{step.id}</code>
      </div>
      <p>{step.action}</p>
      {step.command && (
        <div className="code-box">
          <pre className="runbook-command">
            <code>{step.command}</code>
          </pre>
          <CopyCodeButton ariaLabel={`手順 ${index + 1} のコマンドをコピー`} />
        </div>
      )}
      {step.output && (
        <div className="runbook-output">
          <strong>期待する出力</strong>
          <pre className="runbook-command">
            <code>{step.output}</code>
          </pre>
        </div>
      )}
      {step.verify && (
        <p className="runbook-verify">
          <strong>正常確認</strong>　{step.verify}
        </p>
      )}
      {step.caution && (
        <p className="runbook-caution">
          <strong>注意</strong>　{step.caution}
        </p>
      )}
      {step.rollback && (
        <p className="runbook-rollback">
          <strong>ロールバック</strong>　{step.rollback}
        </p>
      )}
      {(step.on_fail_step || step.on_fail_ref) && (
        <div className="runbook-branches">
          {step.on_fail_step && (
            <Link
              icon="next"
              href={resolveLink(`#${stepAnchor(step.on_fail_step)}`)}
              data-jump-step={stepAnchor(step.on_fail_step)}
            >
              失敗時の手順へ:{" "}
              {stepTitles.get(step.on_fail_step) ?? step.on_fail_step}
            </Link>
          )}
          {step.on_fail_ref && (
            <ReferenceLink
              icon="specs"
              href={step.on_fail_ref}
              resolveLink={resolveLink}
              label="関連仕様・対処を確認"
            />
          )}
        </div>
      )}
    </li>
  );
}

export function RunbookBlock({
  block,
  resolveLink,
  scope,
}: {
  block: BlockOf<"runbook">;
  resolveLink: ResolveLink;
  scope?: string;
}) {
  const stepTitles = new Map(block.steps.map((s) => [s.id, s.title]));
  const stepAnchor = (stepId: string) =>
    scopedAnchorId("runbook", block.id, stepId, scope);
  const variables = extractRunbookVariables(block.steps);
  return createElement(
    "jiku-runbook",
    {
      key: JSON.stringify([scope, block]),
      className: "runbook",
    },
    <>
      <p className="contract-path">
        <strong>トリガー</strong>{" "}
        <span>{block.trigger ?? <Undocumented />}</span>
      </p>
      {block.prerequisites?.length ? (
        <div className="runbook-prereqs">
          <h3>事前確認</h3>
          <ul>
            {block.prerequisites.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="interactive-toolbar" data-runbook-toolbar="" hidden>
        <span className="progress-status" role="status" aria-live="polite">
          完了 0 / {block.steps.length} 手順
        </span>
        <div className="runbook-timer-group">
          <output
            className="runbook-timer-readout"
            data-runbook-timer=""
            aria-label="経過時間"
          >
            00:00
          </output>
          <Button
            type="button"
            className="toolbar-button"
            data-runbook-timer-toggle=""
          >
            計測開始
          </Button>
        </div>
        <Button
          icon="reload"
          type="button"
          className="toolbar-button"
          data-runbook-reset=""
        >
          チェックをリセット
        </Button>
      </div>
      {variables.length > 0 && (
        <div className="runbook-vars-bar" data-runbook-vars="" hidden>
          <span className="runbook-vars-title">コマンド変数の一括差し込み</span>
          <div className="runbook-vars-grid">
            {variables.map((v) => (
              <label key={v.name} className="runbook-var-field">
                <code>{v.token}</code>
                <Input
                  type="text"
                  placeholder={v.name}
                  aria-label={`変数 ${v.name}`}
                  data-runbook-var={v.name}
                />
              </label>
            ))}
          </div>
        </div>
      )}
      <CopyStatusRegion />
      <ol className="runbook-steps">
        {block.steps.map((step, index) => (
          <RunbookStepCard
            key={step.id}
            step={step}
            index={index}
            stepAnchor={stepAnchor}
            stepTitles={stepTitles}
            resolveLink={resolveLink}
          />
        ))}
      </ol>
    </>,
  );
}

function extensionCode(stepNumber: number, index: number) {
  const letter = String.fromCharCode(
    ASCII_LOWERCASE_A + (index % ALPHABET_SIZE),
  );
  const suffix =
    index >= ALPHABET_SIZE ? String(Math.floor(index / ALPHABET_SIZE)) : "";
  return `${stepNumber}${letter}${suffix}`;
}

type NumberedUseCaseExtension = {
  code: string;
  ext: NonNullable<BlockOf<"use_case">["extensions"]>[number];
};

function groupUseCaseExtensions(block: BlockOf<"use_case">) {
  const stepIndexById = new Map(
    block.main_flow.map((step, i) => [step.id, i + 1]),
  );
  const byStep = new Map<string, NumberedUseCaseExtension[]>();
  for (const ext of block.extensions ?? []) {
    const list = byStep.get(ext.at_step) ?? [];
    const stepNo = stepIndexById.get(ext.at_step) ?? 1;
    list.push({ code: extensionCode(stepNo, list.length), ext });
    byStep.set(ext.at_step, list);
  }
  const ordered = block.main_flow.flatMap((step) => byStep.get(step.id) ?? []);
  return { stepIndexById, byStep, ordered };
}

function UseCaseExtensions({
  extensions,
  stepIndexById,
  anchor,
  resolveLink,
}: {
  extensions: readonly NumberedUseCaseExtension[];
  stepIndexById: ReadonlyMap<string, number>;
  anchor: (itemId: string) => string;
  resolveLink: ResolveLink;
}) {
  if (extensions.length === 0) return null;
  return (
    <div className="uc-extensions">
      <h3>代替・例外手順</h3>
      <ol className="scenarios">
        {extensions.map(({ code, ext }) => (
          <li key={ext.id} id={anchor(ext.id)}>
            <div className="uc-extension-header">
              <span className="spec-badge warning">分岐 {code}</span>
              <Link icon="back" href={resolveLink(`#${anchor(ext.at_step)}`)}>
                基本手順 {stepIndexById.get(ext.at_step)} に戻る
              </Link>
            </div>
            <dl>
              <dt>条件</dt>
              <dd>{ext.condition}</dd>
              <dt>結果</dt>
              <dd>{ext.outcome}</dd>
              {ext.error_ref && (
                <>
                  <dt>エラー定義</dt>
                  <dd>
                    <ReferenceLink
                      icon="file"
                      href={ext.error_ref}
                      resolveLink={resolveLink}
                      label="エラーの定義・対処手順"
                    />
                  </dd>
                </>
              )}
            </dl>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function UseCaseBlock({
  block,
  resolveLink,
  scope,
}: {
  block: BlockOf<"use_case">;
  resolveLink: ResolveLink;
  scope?: string;
}) {
  const { stepIndexById, byStep, ordered } = groupUseCaseExtensions(block);
  const anchor = (itemId: string) =>
    scopedAnchorId("uc", block.id, itemId, scope);
  const defaultView = block.display?.view ?? "timeline";
  return createElement(
    "jiku-use-case",
    {
      className: "use-case",
      "data-default-view": defaultView,
    },
    <>
      <dl className="spec-summary-grid">
        <div>
          <dt>主アクター</dt>
          <dd>{block.actor}</dd>
        </div>
        <div>
          <dt>事前条件</dt>
          <dd>
            {block.preconditions ? (
              <ul className="compact-list">
                {block.preconditions.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            ) : (
              <Undocumented />
            )}
          </dd>
        </div>
        <div>
          <dt>成功時の結果</dt>
          <dd>
            {block.postconditions ? (
              <ul className="compact-list">
                {block.postconditions.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            ) : (
              <Undocumented />
            )}
          </dd>
        </div>
      </dl>
      <div className="interactive-toolbar uc-toolbar" data-uc-toolbar="" hidden>
        <fieldset className="filter-group">
          <legend className="visually-hidden">ユースケースの表示形式</legend>
          <div className="filter-pills">
            <Button
              type="button"
              className="filter-pill"
              data-uc-view-btn="timeline"
              aria-pressed={defaultView === "timeline" ? "true" : "false"}
            >
              時系列タイムライン
            </Button>
            <Button
              type="button"
              className="filter-pill"
              data-uc-view-btn="table"
              aria-pressed={defaultView === "table" ? "true" : "false"}
            >
              基本手順（表）
            </Button>
          </div>
        </fieldset>
        {block.main_flow.length > 1 && (
          <div
            className="uc-step-controls"
            data-uc-step-controls=""
            hidden={defaultView !== "timeline"}
          >
            <Button type="button" className="filter-pill" data-uc-prev="">
              ◀ 前へ
            </Button>
            <Button type="button" className="filter-pill" data-uc-next="">
              次へ ▶
            </Button>
            <Button
              type="button"
              className="filter-pill"
              data-uc-clear=""
              hidden
            >
              全手順表示
            </Button>
            <span
              className="progress-status"
              data-uc-step-status=""
              role="status"
              aria-live="polite"
            />
          </div>
        )}
      </div>
      <div data-uc-panel="table" hidden={defaultView === "timeline"}>
        <h3>基本手順</h3>
        <div className="scroll">
          <table aria-label={`${block.title}（基本手順）`}>
            <thead>
              <tr>
                <th scope="col">手順</th>
                <th scope="col">利用者の操作</th>
                <th scope="col">システムの応答</th>
              </tr>
            </thead>
            <tbody>
              {block.main_flow.map((step, index) => {
                const branches = byStep.get(step.id) ?? [];
                return (
                  <tr key={step.id} id={anchor(step.id)}>
                    <th scope="row" className="row-key">
                      <div className="step-cell">
                        <span>{index + 1}</span>
                        {branches.map(({ code, ext }) => (
                          <Link
                            icon="flow"
                            key={ext.id}
                            className="step-branch-link"
                            href={resolveLink(`#${anchor(ext.id)}`)}
                          >
                            分岐 {code}
                          </Link>
                        ))}
                      </div>
                    </th>
                    <td>{step.actor ?? "—"}</td>
                    <td>{step.system ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <UseCaseExtensions
          extensions={ordered}
          stepIndexById={stepIndexById}
          anchor={anchor}
          resolveLink={resolveLink}
        />
      </div>
      <div
        className="uc-timeline"
        data-uc-panel="timeline"
        hidden={defaultView !== "timeline"}
      >
        <div className="uc-tl-header" aria-hidden="true">
          <span>アクター（{block.actor}）</span>
          <span>手順</span>
          <span>システムの応答</span>
        </div>
        <ol className="uc-tl-list">
          {block.main_flow.map((step, index) => {
            const branches = byStep.get(step.id) ?? [];
            return (
              <li
                key={step.id}
                className="uc-tl-step"
                data-uc-step-idx={String(index)}
              >
                <div className="uc-tl-row">
                  <div
                    className={
                      step.actor
                        ? "uc-tl-card uc-tl-actor"
                        : "uc-tl-card uc-tl-empty"
                    }
                  >
                    <span className="uc-tl-role-label">{block.actor}</span>
                    <p>{step.actor ?? "—"}</p>
                  </div>
                  <div className="uc-tl-spine">
                    <span className="uc-tl-num">{index + 1}</span>
                  </div>
                  <div
                    className={
                      step.system
                        ? "uc-tl-card uc-tl-system"
                        : "uc-tl-card uc-tl-empty"
                    }
                  >
                    <span className="uc-tl-role-label">システム</span>
                    <p>{step.system ?? "—"}</p>
                  </div>
                </div>
                {branches.length > 0 && (
                  <div className="uc-tl-branches">
                    {branches.map(({ code, ext }) => (
                      <Disclosure
                        key={ext.id}
                        className="uc-tl-branch"
                        summary={
                          <>
                            <span className="spec-badge warning">
                              分岐 {code}
                            </span>{" "}
                            <span>{ext.condition}</span>
                          </>
                        }
                      >
                        <div className="uc-tl-branch-body">
                          <p>
                            <strong>結果:</strong> {ext.outcome}
                          </p>
                          {ext.error_ref && (
                            <ReferenceLink
                              icon="file"
                              href={ext.error_ref}
                              resolveLink={resolveLink}
                              label="エラーの定義・対処手順"
                            />
                          )}
                        </div>
                      </Disclosure>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </>,
  );
}

const sloCategories = {
  performance: "性能",
  availability: "可用性",
  reliability: "信頼性",
  security: "セキュリティ",
  audit: "監査",
  operability: "運用性",
};

export function SloTargetsBlock({
  block,
  resolveLink,
}: {
  block: BlockOf<"slo_targets">;
  resolveLink: ResolveLink;
}) {
  const budgets = block.targets.map((t) =>
    parseSloErrorBudget(t.objective, t.measurement),
  );
  return createElement(
    "jiku-slo-targets",
    { className: "slo-explorer" },
    <>
      <script
        type="application/json"
        data-slo-budgets=""
        // biome-ignore lint/security/noDangerouslySetInnerHtml: serializeJsonForScript escapes <, >, and line separators.
        dangerouslySetInnerHTML={{
          __html: serializeJsonForScript(budgets),
        }}
      />
      <ul className="slo-list">
        {block.targets.map((target, i) => {
          const budget = budgets[i];
          return (
            <li key={i} className="slo-card" data-slo-idx={String(i)}>
              <div className="slo-header">
                <span className={`spec-badge slo-${target.category}`}>
                  {sloCategories[target.category]}
                </span>
                <h3>{target.title}</h3>
              </div>
              <p className="slo-objective">{target.objective}</p>
              {budget && (
                <div className="slo-budget-strip" data-slo-budget-strip="">
                  <span className="slo-budget-badge">{budget.budgetLabel}</span>
                  <Button
                    type="button"
                    className="filter-pill slo-sim-toggle"
                    data-slo-sim-toggle={String(i)}
                    aria-expanded="false"
                    hidden
                  >
                    エラーバジェット試算
                  </Button>
                </div>
              )}
              {budget && (
                <div
                  className="slo-sim-panel"
                  data-slo-sim-panel={String(i)}
                  hidden
                />
              )}
              {target.alerts && (
                <DesignTable
                  title="発報条件"
                  columns={[
                    "指標",
                    "しきい値",
                    "継続時間",
                    "重大度",
                    "通知先",
                    "対応手順",
                  ]}
                  rows={target.alerts.map((a) => [
                    a.metric,
                    a.threshold,
                    a.duration,
                    a.severity,
                    a.notify,
                    a.runbook_ref && (
                      <ReferenceLink
                        icon="file"
                        href={a.runbook_ref}
                        resolveLink={resolveLink}
                        label="手順を開く"
                        compactLabel
                      />
                    ),
                  ])}
                />
              )}
              <dl className="slo-details">
                <dt>測定条件</dt>
                <dd>{target.measurement ?? <Undocumented />}</dd>
                {target.monitoring && (
                  <>
                    <dt>監視方法</dt>
                    <dd>{target.monitoring}</dd>
                  </>
                )}
                {target.runbook_ref && (
                  <>
                    <dt>違反時の対応</dt>
                    <dd>
                      <ReferenceLink
                        icon="file"
                        href={target.runbook_ref}
                        resolveLink={resolveLink}
                        label="対応手順を開く"
                      />
                    </dd>
                  </>
                )}
              </dl>
            </li>
          );
        })}
      </ul>
    </>,
  );
}
