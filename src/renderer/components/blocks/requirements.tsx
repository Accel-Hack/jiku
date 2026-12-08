// biome-ignore-all lint/suspicious/noArrayIndexKey: These read-only lists preserve Jiku order and allow repeated labels.
import type { BlockOf } from "@jiku-lang/jiku/document";
import { resolveStandaloneFieldNumbering } from "@jiku-lang/jiku/field-numbering";
import { Button } from "@jiku-lang/jiku/ui";
import { createElement } from "react";
import {
  type FieldValidationRule,
  parseFieldValidationRule,
} from "../../block-enhancements";
import { serializeJsonForScript } from "../../inspector-model";
import {
  ReferenceLink,
  type ResolveLink,
  SpecTargetLink,
} from "../reader-links";
import { CopyStatusRegion } from "./block-primitives";
import { DesignTable } from "./design-table";

export function AcceptanceCriteriaBlock({
  block,
  resolveLink,
}: {
  block: BlockOf<"acceptance_criteria">;
  resolveLink: ResolveLink;
}) {
  return createElement(
    "jiku-acceptance-qa",
    {
      className: "ac-qa-explorer",
      "data-qa-title": block.title,
    },
    <>
      <div
        className="interactive-toolbar ac-qa-toolbar"
        data-ac-qa-toolbar=""
        hidden
      >
        <Button
          type="button"
          className="filter-pill"
          data-ac-qa-toggle=""
          aria-pressed="false"
        >
          QA検証モード
        </Button>
        <div className="ac-qa-actions" data-ac-qa-actions="" hidden>
          <span
            className="progress-status"
            data-ac-qa-summary=""
            role="status"
            aria-live="polite"
          >
            Pass 0 / Fail 0 / Blocked 0 / 未確認 {block.scenarios.length}
          </span>
          <Button type="button" className="toolbar-button" data-ac-qa-export="">
            QAレポートをコピー
          </Button>
          <Button type="button" className="toolbar-button" data-ac-qa-reset="">
            リセット
          </Button>
        </div>
      </div>
      <CopyStatusRegion />
      <ol className="scenarios">
        {block.scenarios.map((scenario, i) => {
          const inner = (
            <>
              <div className="ac-scenario-head">
                <h3>{scenario.title}</h3>
                <fieldset
                  className="qa-status-pills"
                  data-ac-qa-pills=""
                  hidden
                >
                  <legend className="visually-hidden">
                    {scenario.title} の検証結果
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
                      aria-pressed="false"
                    >
                      {label}
                    </Button>
                  ))}
                </fieldset>
              </div>
              <dl>
                <dt>前提</dt>
                <dd>{scenario.given}</dd>
                <dt>操作</dt>
                <dd>{scenario.when}</dd>
                <dt>期待結果</dt>
                <dd>{scenario.then}</dd>
                {scenario.ref && (
                  <>
                    <dt>関連仕様</dt>
                    <dd>
                      <ReferenceLink
                        icon="specs"
                        href={scenario.ref}
                        resolveLink={resolveLink}
                        label="関連仕様を確認"
                      />
                    </dd>
                  </>
                )}
              </dl>
              {scenario.cases && (
                <>
                  <script
                    type="application/json"
                    data-ac-cases=""
                    // biome-ignore lint/security/noDangerouslySetInnerHtml: serializeJsonForScript escapes <, >, and line separators.
                    dangerouslySetInnerHTML={{
                      __html: serializeJsonForScript(
                        scenario.cases.map((c) => ({
                          id: c.id,
                          inputs: c.inputs,
                          expected: c.expected,
                        })),
                      ),
                    }}
                  />
                  <div
                    className="interactive-toolbar ac-cases-toolbar"
                    data-ac-toolbar=""
                    hidden
                  >
                    <fieldset className="filter-group">
                      <legend className="visually-hidden">
                        テストケースを切替
                      </legend>
                      <div className="filter-pills">
                        <Button
                          type="button"
                          className="filter-pill"
                          data-ac-case-btn=""
                          aria-pressed="true"
                        >
                          すべて
                        </Button>
                        {scenario.cases.map((c) => (
                          <Button
                            key={c.id}
                            type="button"
                            className="filter-pill"
                            data-ac-case-btn={c.id}
                            aria-pressed="false"
                          >
                            {c.id}
                          </Button>
                        ))}
                      </div>
                    </fieldset>
                  </div>
                  <div
                    className="ac-case-preview"
                    data-ac-preview=""
                    role="status"
                    aria-live="polite"
                    hidden
                  />
                  <DesignTable
                    title={`${scenario.title}のテストデータ`}
                    columns={["ケース ID", "入力値", "期待結果", "対象要件"]}
                    rowIds={scenario.cases.map((c) => `${block.id}.${c.id}`)}
                    rowDataAttrs={scenario.cases.map((c) => ({
                      "data-ac-case-row": c.id,
                    }))}
                    rows={scenario.cases.map((c) => [
                      c.id,
                      c.inputs
                        .map((f) => `${f.name} = ${JSON.stringify(f.value)}`)
                        .join(" / "),
                      c.expected,
                      c.requirement_ref && (
                        <SpecTargetLink
                          href={c.requirement_ref}
                          resolveLink={resolveLink}
                        />
                      ),
                    ])}
                  />
                </>
              )}
            </>
          );
          return (
            <li
              key={i}
              data-ac-scenario-id={`AC-${i + 1}`}
              data-ac-scenario-label={scenario.title}
              data-qa-status="untested"
            >
              {scenario.cases
                ? createElement(
                    "jiku-acceptance-cases",
                    { className: "ac-scenario-cases" },
                    inner,
                  )
                : inner}
            </li>
          );
        })}
      </ol>
    </>,
  );
}

const extraFieldColumns = [
  ["visible_when", "表示条件"],
  ["editable_when", "編集条件"],
  ["source", "取得元"],
  ["action", "操作時の処理"],
] as const;

export function FieldDefinitionsBlock({
  block,
  resolveLink,
  fieldNumbers,
}: {
  block: BlockOf<"field_definitions">;
  resolveLink: ResolveLink;
  fieldNumbers?: ReadonlyMap<string, string>;
}) {
  const numbers = fieldNumbers ?? resolveStandaloneFieldNumbering(block);
  const hasRef = block.fields.some((field) => field.ref);
  const visibleColumns = extraFieldColumns.filter(([key]) =>
    block.fields.some((f) => f[key]),
  );
  const rules: FieldValidationRule[] = block.fields.map((field, index) =>
    parseFieldValidationRule(field, index),
  );
  return createElement(
    "jiku-field-playground",
    { className: "field-definitions-explorer" },
    <>
      <script
        type="application/json"
        data-field-rules=""
        // biome-ignore lint/security/noDangerouslySetInnerHtml: serializeJsonForScript escapes <, >, and line separators.
        dangerouslySetInnerHTML={{
          __html: serializeJsonForScript(rules),
        }}
      />
      <div
        className="interactive-toolbar field-pg-toolbar"
        data-field-pg-toolbar=""
        hidden
      >
        <Button
          type="button"
          className="filter-pill"
          data-field-pg-toggle=""
          aria-expanded="false"
        >
          入力バリデーションを試す
        </Button>
        <div className="field-pg-actions" data-field-pg-actions="" hidden>
          <Button
            type="button"
            className="toolbar-button"
            data-field-pg-fill-examples=""
          >
            正常値例を入力
          </Button>
          <Button
            type="button"
            className="toolbar-button"
            data-field-pg-reset=""
          >
            クリア
          </Button>
        </div>
        <span
          className="progress-status"
          data-field-pg-summary=""
          role="status"
          aria-live="polite"
        />
      </div>
      <div className="field-pg-panel" data-field-pg-panel="" hidden />
      <DesignTable
        title={block.title}
        columns={[
          "項目名",
          "型",
          "入力",
          "制約",
          "エラー文言",
          ...visibleColumns.map(([, label]) => label),
          ...(hasRef ? ["関連仕様"] : []),
        ]}
        columnKeys={[
          "name",
          "type",
          "required",
          "constraint",
          "error",
          ...visibleColumns.map(([key]) => key),
          ...(hasRef ? ["ref"] : []),
        ]}
        rowIds={block.fields.map((f) =>
          f.id ? `${block.id}.${f.id}` : undefined,
        )}
        rowDataAttrs={block.fields.map((f, i) => {
          const num = f.id ? numbers.get(f.id) : undefined;
          return {
            "data-annot-num": num,
            "data-field-id": f.id,
            "data-field-idx": String(i),
            "data-visible-when": f.visible_when,
            "data-editable-when": f.editable_when,
          };
        })}
        rows={block.fields.map((f, i) => {
          const num = f.id ? numbers.get(f.id) : undefined;
          return [
            <span className="field-name-cell" key={f.id ?? i}>
              {num && (
                <span className="field-annot-badge" aria-hidden="true">
                  {num}
                </span>
              )}
              <span className="field-name-text">{f.name}</span>
              <span className="field-inline-meta">
                <code className="field-type-chip">{f.type}</code>
                <span
                  className={`field-req-chip ${f.required ? "is-required" : "is-optional"}`}
                >
                  {f.required ? "必須" : "任意"}
                </span>
              </span>
            </span>,
          <code className="field-type-chip" key="type">
            {f.type}
          </code>,
          <span
            className={`field-req-chip ${f.required ? "is-required" : "is-optional"}`}
            key="req"
          >
            {f.required ? "必須" : "任意"}
          </span>,
          f.constraint,
          f.error,
          ...visibleColumns.map(([key]) => f[key]),
          ...(hasRef
            ? [
                f.ref && (
                  <ReferenceLink
                    icon="specs"
                    href={f.ref}
                    resolveLink={resolveLink}
                    label="関連仕様を確認"
                  />
                ),
              ]
            : []),
          ];
        })}
      />
    </>,
  );
}
