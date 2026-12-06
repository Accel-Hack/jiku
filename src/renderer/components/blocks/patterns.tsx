// biome-ignore-all lint/suspicious/noArrayIndexKey: Read-only ordered Jiku rows can contain repeated labels.
import type { BlockOf } from "@jiku-lang/jiku/document";
import { decisionRecordStatusLabels } from "@jiku-lang/jiku/presentation";
import { Button, Input } from "@jiku-lang/jiku/ui";
import { createElement } from "react";
import {
  buildAdrLifecycleSteps,
  buildConfigEnvMatrix,
  generateDotEnvSnippet,
} from "../../block-enhancements";
import { serializeJsonForScript } from "../../inspector-model";
import { ReferenceLink, type ResolveLink } from "../reader-links";
import {
  CopyCodeButton,
  CopyStatusRegion,
  scopedAnchorId,
  scopedBlockPrefix,
  Undocumented,
} from "./block-primitives";
import { type ResolveImage, RichText } from "./content";

const permissionMeta = {
  allow: { mark: "○", label: "許可" },
  conditional: { mark: "△", label: "条件付き" },
  deny: { mark: "×", label: "不可" },
};

function PermissionMatrixToolbar({
  roles,
  actionCount,
}: {
  roles: BlockOf<"permission_matrix">["roles"];
  actionCount: number;
}) {
  return (
    <div className="interactive-toolbar" data-matrix-toolbar="" hidden>
      <fieldset className="filter-group">
        <legend className="visually-hidden">ロールで強調表示</legend>
        <div className="filter-pills">
          <Button
            icon="overview"
            type="button"
            className="filter-pill"
            data-role-filter=""
            aria-pressed="true"
          >
            すべて
          </Button>
          {roles.map((role) => (
            <Button
              key={role.id}
              icon="user"
              type="button"
              className="filter-pill"
              data-role-filter={role.id}
              aria-pressed="false"
            >
              {role.title}
            </Button>
          ))}
        </div>
      </fieldset>
      <label className="filter-toggle">
        <Input type="checkbox" data-allowed-only="" />
        <span>許可・条件付きのみ表示</span>
      </label>
      {roles.length >= 2 && (
        <fieldset className="filter-group perm-compare-group">
          <legend className="visually-hidden">比較ロールで差分抽出</legend>
          <span className="filter-group-label" aria-hidden="true">
            比較:
          </span>
          <div className="filter-pills">
            <Button
              type="button"
              className="filter-pill"
              data-role-compare=""
              aria-pressed="true"
            >
              なし
            </Button>
            {roles.map((role) => (
              <Button
                key={role.id}
                type="button"
                className="filter-pill"
                data-role-compare={role.id}
                aria-pressed="false"
              >
                vs {role.title}
              </Button>
            ))}
          </div>
        </fieldset>
      )}
      {roles.length >= 2 && (
        <label className="filter-toggle" data-perm-diff-wrap="" hidden>
          <Input type="checkbox" data-perm-diff-only="" />
          <span>差分のみ表示</span>
        </label>
      )}
      <span className="progress-status" role="status" aria-live="polite">
        表示中 {actionCount} / {actionCount} 操作
      </span>
    </div>
  );
}

export function PermissionMatrixBlock({
  block,
  resolveLink,
  scope,
}: {
  block: BlockOf<"permission_matrix">;
  resolveLink: ResolveLink;
  scope?: string;
}) {
  const hasResource = block.actions.some((entry) => entry.resource);
  const hasCondition = block.actions.some(
    (entry) => entry.condition || entry.role_conditions || entry.ref,
  );
  const hasRoleDesc = block.roles.some((role) => role.description);
  return createElement(
    "adetx-permission-matrix",
    {
      key: JSON.stringify([scope, block]),
      className: "permission-matrix",
    },
    <>
      {hasRoleDesc && (
        <dl className="spec-summary-grid">
          {block.roles.map((role) => (
            <div key={role.id}>
              <dt>
                {role.title} <code>{role.id}</code>
              </dt>
              <dd>{role.description ?? "—"}</dd>
            </div>
          ))}
        </dl>
      )}
      {(block.roles.length > 1 || block.actions.length > 1) && (
        <PermissionMatrixToolbar
          roles={block.roles}
          actionCount={block.actions.length}
        />
      )}
      <div className="scroll">
        <table aria-label={block.title}>
          <thead>
            <tr>
              {hasResource && <th scope="col">対象</th>}
              <th scope="col">操作</th>
              {block.roles.map((role) => (
                <th key={role.id} scope="col" data-role-col={role.id}>
                  {role.title}
                </th>
              ))}
              {hasCondition && <th scope="col">条件・根拠</th>}
            </tr>
          </thead>
          <tbody>
            {block.actions.map((entry, index) => {
              const roleConditionsMap = entry.role_conditions;
              const roleConditions = roleConditionsMap
                ? block.roles.flatMap((role) => {
                    if (!Object.hasOwn(roleConditionsMap, role.id)) return [];
                    const text = roleConditionsMap[role.id];
                    return text === undefined
                      ? []
                      : [{ id: role.id, label: role.title, text }];
                  })
                : [];
              return (
                <tr key={index} data-action-row={String(index)}>
                  {hasResource && <td>{entry.resource ?? "—"}</td>}
                  <th scope="row" className="row-key">
                    {entry.action}
                  </th>
                  {block.roles.map((role) => {
                    const level = Object.hasOwn(entry.permissions, role.id)
                      ? (entry.permissions[role.id] ?? "deny")
                      : "deny";
                    const meta = permissionMeta[level];
                    return (
                      <td
                        key={role.id}
                        data-role-cell={role.id}
                        data-permission={level}
                      >
                        <span className={`perm-badge perm-${level}`}>
                          <span aria-hidden="true">{meta.mark}</span>{" "}
                          {meta.label}
                        </span>
                      </td>
                    );
                  })}
                  {hasCondition && (
                    <td>
                      {entry.condition ??
                        (roleConditions.length || entry.ref ? null : "—")}
                      {roleConditions.length > 0 && (
                        <ul className="compact-list perm-role-conditions">
                          {roleConditions.map((rc) => (
                            <li key={rc.id}>
                              <strong>{rc.label}</strong>: {rc.text}
                            </li>
                          ))}
                        </ul>
                      )}
                      {entry.ref && (
                        <div className="perm-ref">
                          <ReferenceLink
                            icon="specs"
                            href={entry.ref}
                            resolveLink={resolveLink}
                            label="根拠仕様を確認"
                          />
                        </div>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>,
  );
}

export function DecisionRecordBlock({
  block,
  resolveLink,
}: {
  block: BlockOf<"decision_record">;
  resolveLink: ResolveLink;
}) {
  const lifecycle = buildAdrLifecycleSteps(
    block.status,
    block.date,
    block.superseded_by,
  );
  return (
    <div className="decision-record">
      <div className="contract-path">
        <span className={`spec-badge adr-${block.status}`}>
          {decisionRecordStatusLabels[block.status]}
        </span>
        {block.date && <span className="adr-date">判断日　{block.date}</span>}
        {block.superseded_by && (
          <ReferenceLink
            icon="specs"
            href={block.superseded_by}
            resolveLink={resolveLink}
            label="後継の判断を確認"
          />
        )}
      </div>
      <ol className="adr-lifecycle" aria-label="設計判断のライフサイクル">
        {lifecycle.map((step) => (
          <li
            key={step.id}
            className={`adr-lifecycle-step is-${step.state}`}
            aria-current={
              step.state === "current" || step.state === "terminal"
                ? "step"
                : undefined
            }
          >
            <span className="adr-lifecycle-dot" aria-hidden="true" />
            <span className="adr-lifecycle-label">{step.label}</span>
            {step.meta && (
              <small className="adr-lifecycle-meta">{step.meta}</small>
            )}
          </li>
        ))}
      </ol>
      <dl className="adr-sections">
        <div>
          <dt>背景・課題</dt>
          <dd>{block.context ?? <Undocumented />}</dd>
        </div>
        <div>
          <dt>決定</dt>
          <dd className="adr-decision">{block.decision}</dd>
        </div>
        <div>
          <dt>影響・トレードオフ</dt>
          <dd>
            {block.consequences ? (
              <ul className="compact-list">
                {block.consequences.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            ) : (
              <Undocumented />
            )}
          </dd>
        </div>
      </dl>
      {block.alternatives?.length ? (
        <div className="adr-alternatives">
          <h3>検討した代替案</h3>
          <div className="scroll">
            <table aria-label={`${block.title}（代替案）`}>
              <thead>
                <tr>
                  <th scope="col">案</th>
                  <th scope="col">利点</th>
                  <th scope="col">欠点</th>
                  <th scope="col">見送り理由</th>
                </tr>
              </thead>
              <tbody>
                {block.alternatives.map((alt, i) => (
                  <tr key={i}>
                    <th scope="row" className="row-key">
                      {alt.option}
                    </th>
                    <td>{alt.pros ?? "—"}</td>
                    <td>{alt.cons ?? "—"}</td>
                    <td>{alt.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}

const configKinds = {
  env: "環境変数",
  flag: "機能フラグ",
  setting: "設定値",
};

export function ConfigDefinitionsBlock({
  block,
}: {
  block: BlockOf<"config_definitions">;
}) {
  const matrix = buildConfigEnvMatrix(block.items);
  const hasMultiEnv = matrix.environments.length >= 2;
  const dotenvByEnv: Record<string, string> = {
    "": generateDotEnvSnippet(block.items),
  };
  for (const env of matrix.environments) {
    dotenvByEnv[env] = generateDotEnvSnippet(block.items, env);
  }
  const diffCount = matrix.rows.filter((r) => r.differsAcrossEnvs).length;

  return createElement(
    "adetx-config-definitions",
    { className: "config-definitions-explorer" },
    <>
      <script
        type="application/json"
        data-config-dotenv=""
        // biome-ignore lint/security/noDangerouslySetInnerHtml: serializeJsonForScript escapes <, >, and line separators.
        dangerouslySetInnerHTML={{
          __html: serializeJsonForScript({
            environments: matrix.environments,
            dotenvByEnv,
          }),
        }}
      />
      <div
        className="interactive-toolbar config-toolbar"
        data-config-toolbar=""
        hidden
      >
        {hasMultiEnv && (
          <fieldset className="filter-group">
            <legend className="visually-hidden">設定一覧の表示形式</legend>
            <div className="filter-pills">
              <Button
                type="button"
                className="filter-pill"
                data-config-view-btn="list"
                aria-pressed="true"
              >
                一覧表
              </Button>
              <Button
                type="button"
                className="filter-pill"
                data-config-view-btn="matrix"
                aria-pressed="false"
              >
                環境比較マトリクス
              </Button>
            </div>
          </fieldset>
        )}
        {hasMultiEnv && diffCount > 0 && (
          <label className="filter-toggle" data-config-diff-wrap="" hidden>
            <Input type="checkbox" data-config-diff-only="" />
            <span>環境差分のみ表示（{diffCount}件）</span>
          </label>
        )}
        <Button
          type="button"
          className="filter-pill"
          data-config-dotenv-toggle=""
          aria-expanded="false"
        >
          .env テンプレート
        </Button>
      </div>
      <div className="config-dotenv-panel" data-config-dotenv-panel="" hidden>
        <div className="config-dotenv-head">
          {matrix.environments.length > 0 && (
            <div className="filter-pills" data-config-env-pills="">
              <Button
                type="button"
                className="filter-pill"
                data-config-dotenv-env=""
                aria-pressed="true"
              >
                既定値
              </Button>
              {matrix.environments.map((env) => (
                <Button
                  key={env}
                  type="button"
                  className="filter-pill"
                  data-config-dotenv-env={env}
                  aria-pressed="false"
                >
                  {env}
                </Button>
              ))}
            </div>
          )}
          <Button
            type="button"
            className="toolbar-button"
            data-config-dotenv-copy=""
          >
            .env をコピー
          </Button>
        </div>
        <pre className="config-dotenv-code">
          <code data-config-dotenv-code="">{dotenvByEnv[""]}</code>
        </pre>
      </div>
      <CopyStatusRegion />
      <div className="scroll config-definitions" data-config-panel="list">
        <table aria-label={block.title}>
          <thead>
            <tr>
              <th scope="col">キー・分類</th>
              <th scope="col">型</th>
              <th scope="col">要件・既定値</th>
              <th scope="col">説明・影響</th>
            </tr>
          </thead>
          <tbody>
            {block.items.map((item) => (
              <tr key={item.key}>
                <th scope="row">
                  <code>{item.key}</code>
                  <div className="config-flags">
                    <span className={`spec-badge config-kind-${item.kind}`}>
                      {configKinds[item.kind]}
                    </span>
                    {item.secret && (
                      <span className="spec-badge warning">秘匿</span>
                    )}
                    {item.restart_required && (
                      <span className="spec-badge subtle">再起動要</span>
                    )}
                  </div>
                </th>
                <td data-label="型">
                  <code>{item.type}</code>
                </td>
                <td data-label="要件・既定値">
                  <div>
                    <div>{item.required ? "必須" : "任意"}</div>
                    {item.default !== undefined && (
                      <small>
                        既定値　<code>{item.default}</code>
                      </small>
                    )}
                    {item.values && (
                      <ul className="compact-list">
                        {Object.entries(item.values).map(([env, val]) => (
                          <li key={env}>
                            <small>
                              {env}: <code>{val}</code>
                            </small>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </td>
                <td data-label="説明・影響">
                  <div>
                    <div>{item.description ?? <Undocumented />}</div>
                    {item.impact && <small>反映・影響　{item.impact}</small>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {hasMultiEnv && (
        <div
          className="scroll config-env-matrix"
          data-config-panel="matrix"
          hidden
        >
          <table aria-label={`${block.title}（環境比較マトリクス）`}>
            <thead>
              <tr>
                <th scope="col">キー</th>
                <th scope="col">既定値</th>
                {matrix.environments.map((env) => (
                  <th key={env} scope="col">
                    {env}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {matrix.rows.map((row) => (
                <tr
                  key={row.key}
                  className={
                    row.differsAcrossEnvs ? "is-config-diff-row" : undefined
                  }
                  data-config-diff={row.differsAcrossEnvs ? "true" : "false"}
                >
                  <th scope="row" className="row-key">
                    <code>{row.key}</code>
                    {row.secret && (
                      <span className="spec-badge warning">秘匿</span>
                    )}
                  </th>
                  <td>
                    {row.defaultValue !== undefined ? (
                      <code>{row.defaultValue}</code>
                    ) : (
                      "—"
                    )}
                  </td>
                  {matrix.environments.map((env) => (
                    <td key={env}>
                      {row.secret ? (
                        <span className="spec-badge subtle">秘匿</span>
                      ) : row.valuesByEnv[env] !== undefined ? (
                        <code>{row.valuesByEnv[env]}</code>
                      ) : (
                        "—"
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>,
  );
}

export function ChecklistBlock({
  block,
  resolveLink = (href) => href,
  scope,
}: {
  block: BlockOf<"checklist">;
  resolveLink?: ResolveLink;
  scope?: string;
}) {
  if (block.kind === "todo") {
    return (
      <ul className="todo-items">
        {block.items.map((item, index) => (
          <li key={item.id ?? index}>
            <span className={item.done ? "status resolved" : "status"}>
              {item.done ? "完了" : "未完了"}
            </span>
            <span>{item.title}</span>
            {item.ref && (
              <ReferenceLink
                icon="specs"
                href={item.ref}
                resolveLink={resolveLink}
                label="関連仕様"
              />
            )}
          </li>
        ))}
      </ul>
    );
  }
  const requiredCount = block.items.filter(
    (entry) => entry.required ?? true,
  ).length;
  const doneCount = block.items.filter((entry) => Boolean(entry.done)).length;
  const requiredDoneCount = block.items.filter(
    (entry) => (entry.required ?? true) && Boolean(entry.done),
  ).length;
  const authoredIds = new Set(
    block.items.flatMap((entry) => (entry.id ? [entry.id] : [])),
  );
  const usedIds = new Set(authoredIds);
  const itemIds = block.items.map((entry, index) => {
    if (entry.id) return entry.id;
    let candidate = `item-${index + 1}`;
    let suffix = 1;
    while (usedIds.has(candidate)) {
      candidate = `item-${index + 1}-${suffix++}`;
    }
    usedIds.add(candidate);
    return candidate;
  });
  return createElement(
    "adetx-checklist",
    {
      key: JSON.stringify([scope, block]),
      className: "checklist",
      "data-qa-title": block.title,
    },
    <>
      <div className="interactive-toolbar" data-checklist-toolbar="" hidden>
        <span className="progress-status" role="status" aria-live="polite">
          確認済み {doneCount} / {block.items.length} 件（必須{" "}
          {requiredDoneCount} / {requiredCount} 件）
        </span>
        <span
          className="spec-badge"
          data-required-done=""
          hidden={!(requiredCount > 0 && requiredDoneCount === requiredCount)}
        >
          必須項目をすべて確認済み
        </span>
        <Button
          type="button"
          className="toolbar-button"
          data-checklist-export-md=""
        >
          QAレポートをコピー
        </Button>
        <Button
          icon="reload"
          type="button"
          className="toolbar-button"
          data-checklist-reset=""
        >
          すべて解除
        </Button>
      </div>
      <CopyStatusRegion />
      <ul className="checklist-items">
        {block.items.map((entry, index) => {
          const itemId = itemIds[index]!;
          const required = entry.required ?? true;
          const initialStatus = entry.done ? "pass" : "untested";
          return (
            <li
              key={itemId}
              id={scopedAnchorId("check", block.id, itemId, scope)}
              className="checklist-item"
              data-check-id={itemId}
              data-check-label={entry.title}
              data-required={String(required)}
              data-done={entry.done ? "true" : "false"}
              data-qa-status={initialStatus}
            >
              <div className="checklist-badges">
                <label className="step-check" data-checklist-check="" hidden>
                  <Input
                    type="checkbox"
                    defaultChecked={entry.done}
                    aria-label={entry.title}
                  />
                  <span>確認</span>
                </label>
                <fieldset className="qa-status-pills" data-qa-pills="" hidden>
                  <legend className="visually-hidden">
                    {entry.title} の検証状態
                  </legend>
                  {(
                    [
                      ["pass", "Pass"],
                      ["fail", "Fail"],
                      ["blocked", "Blocked"],
                    ] as const
                  ).map(([st, label]) => (
                    <Button
                      key={st}
                      type="button"
                      className={`qa-pill qa-pill-${st}`}
                      data-qa-set={st}
                      aria-pressed={initialStatus === st ? "true" : "false"}
                    >
                      {label}
                    </Button>
                  ))}
                </fieldset>
                <span className={required ? "spec-badge" : "spec-badge subtle"}>
                  {required ? "必須" : "任意"}
                </span>
                {entry.category && (
                  <span className="spec-badge subtle">{entry.category}</span>
                )}
                {entry.id && <code className="step-id">{entry.id}</code>}
              </div>
              <p className="checklist-text">{entry.title}</p>
              {entry.evidence && <small>確認証跡　{entry.evidence}</small>}
              {entry.ref && (
                <div className="checklist-ref">
                  <ReferenceLink
                    icon="specs"
                    href={entry.ref}
                    resolveLink={resolveLink}
                    label="関連仕様を確認"
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </>,
  );
}

const compareModes = {
  before_after: { left: "変更前", right: "変更後" },
  do_dont: { left: "推奨", right: "非推奨" },
  side_by_side: { left: "案 A", right: "案 B" },
};

function ComparePane({
  side,
  badge,
  pane,
  resolveLink,
  resolveImage,
}: {
  side: "left" | "right";
  badge: string;
  pane: BlockOf<"compare">["left"];
  resolveLink: ResolveLink;
  resolveImage?: ResolveImage;
}) {
  return (
    <div className={`compare-pane compare-${side}`} data-compare-pane={side}>
      <div className="compare-header">
        <span className={`spec-badge compare-${side}-badge`}>{badge}</span>
        <h3>{pane.title}</h3>
      </div>
      <div className="compare-body">
        <RichText
          body={pane.body}
          resolveLink={resolveLink}
          resolveImage={resolveImage}
        />
      </div>
    </div>
  );
}

export function CompareBlock({
  block,
  resolveLink,
  resolveImage,
}: {
  block: BlockOf<"compare">;
  resolveLink: ResolveLink;
  resolveImage?: ResolveImage;
}) {
  const mode = compareModes[block.mode];
  const supportsScorecard = block.mode === "side_by_side";
  return createElement(
    "adetx-compare",
    {
      className: "compare-container",
      "data-compare-mode": block.mode,
      "data-left-label": block.left.title,
      "data-right-label": block.right.title,
    },
    <>
      {supportsScorecard && (
        <div
          className="interactive-toolbar compare-toolbar"
          data-compare-toolbar=""
          hidden
        >
          <Button
            type="button"
            className="filter-pill"
            data-compare-score-toggle=""
            aria-expanded="false"
          >
            重み付き評価シートを開く
          </Button>
          <span
            className="progress-status"
            data-compare-score-summary=""
            role="status"
            aria-live="polite"
          />
        </div>
      )}
      <div className={`compare-grid compare-${block.mode}`}>
        <ComparePane
          side="left"
          badge={mode.left}
          pane={block.left}
          resolveLink={resolveLink}
          resolveImage={resolveImage}
        />
        <ComparePane
          side="right"
          badge={mode.right}
          pane={block.right}
          resolveLink={resolveLink}
          resolveImage={resolveImage}
        />
      </div>
      {supportsScorecard && (
        <div className="compare-scorecard" data-compare-scorecard="" hidden />
      )}
    </>,
  );
}

export function CodeTabsBlock({
  block,
  scope,
}: {
  block: BlockOf<"code_tabs">;
  scope?: string;
}) {
  const hasMultipleTabs = block.tabs.length > 1;
  const prefix = scopedBlockPrefix(block.id, scope);
  return createElement(
    "adetx-code-tabs",
    {
      key: JSON.stringify([scope, block]),
      className: "code-tabs",
    },
    <>
      {hasMultipleTabs && (
        <div
          className="code-tab-list"
          role="tablist"
          aria-label={block.title}
          data-tablist=""
          hidden
        >
          {block.tabs.map((tab, index) => (
            <Button
              key={tab.title}
              icon="code"
              type="button"
              role="tab"
              id={`tab:${prefix}:${index}`}
              aria-controls={`panel:${prefix}:${index}`}
              aria-selected={index === 0 ? "true" : "false"}
              tabIndex={index === 0 ? 0 : -1}
              className="code-tab-button"
              data-tab-trigger={String(index)}
            >
              {tab.title}
            </Button>
          ))}
        </div>
      )}
      <CopyStatusRegion />
      {block.tabs.map((tab, index) => (
        <div
          key={tab.title}
          id={`panel:${prefix}:${index}`}
          className="code-tab-panel"
          data-tab-index={String(index)}
          data-tab-label={tab.title}
        >
          <div className="code-tab-header">
            <h3>{tab.title}</h3>
            {tab.language && (
              <span className="spec-badge subtle">{tab.language}</span>
            )}
            <CopyCodeButton ariaLabel={`${tab.title} のコードをコピー`} />
          </div>
          <pre className="code-tab-pre">
            <code data-language={tab.language}>{tab.code}</code>
          </pre>
          {tab.caption && <p className="code-tab-caption">{tab.caption}</p>}
        </div>
      ))}
    </>,
  );
}
