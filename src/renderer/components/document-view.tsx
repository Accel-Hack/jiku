import {
  specBlockStructuralIssues,
  type Block,
  type ExtensionBlock,
  type SpecBlock,
  type SpecDocument,
} from "@jiku-lang/jiku/document";
import { isExtensionBlock } from "@jiku-lang/jiku/protocol";
import { docStatusLabels } from "@jiku-lang/jiku/spec-metadata";
import {
  type DocumentFieldNumbering,
  type FieldNumberingPlan,
  resolveDocumentFieldNumbering,
  resolveSplitPairFieldNumbering,
} from "@jiku-lang/jiku/field-numbering";
import {
  defaultDiagramStyle,
  type DiagramStyle,
} from "@jiku-lang/jiku/diagram-style";
import { memo, useMemo } from "react";
import { Disclosure } from "@jiku-lang/jiku/ui";
import {
  InlineRichText,
  MarkdownBlock,
  TableBlock,
  CalloutBlock,
  LinksBlock,
  QuestionsBlock,
  GlossaryBlock,
} from "./blocks/content";
import {
  AcceptanceCriteriaBlock,
  FieldDefinitionsBlock,
} from "./blocks/requirements";
import { EmbeddedDiagram } from "./embedded";
import { DiagramBlock, HtmlBlock, ImageBlock } from "./blocks/media";

import {
  DecisionTable,
  StateTransitions,
  DisclosureBlock,
} from "./blocks/reading";
import {
  ApiOperationBlock,
  DataModelBlock,
  ErrorDefinitionBlock,
} from "./blocks/contracts";
import {
  EventContractBlock,
  RunbookBlock,
  SloTargetsBlock,
  UseCaseBlock,
} from "./blocks/catalog-blocks";
import {
  ChecklistBlock,
  CodeTabsBlock,
  CompareBlock,
  ConfigDefinitionsBlock,
  DecisionRecordBlock,
  PermissionMatrixBlock,
} from "./blocks/patterns";
import { DataFlowBlock } from "./blocks/data-flow";
import { DesignDiagramBlock } from "./blocks/design-diagrams";
import { DesignRecordBlock } from "./blocks/design-records";
import { ScreenFlowBlock } from "./blocks/screen-flow";
import { ScreenLayoutBlock } from "./blocks/screen-layout";
import type { GlossaryEntry } from "@jiku-lang/jiku/presentation";
import { scopedItemBlockId } from "./blocks/block-primitives";
import { DocumentMenu } from "./document-menu";
import {
  GlossaryContext,
  DocumentReaderContext,
  LinkLabelsContext,
} from "./reader-links";
import { DiagramStyleContext } from "../diagram-style-context";
import type { DocumentOverlayExternalMetrics } from "../document-lenses-model";
import {
  buildDocumentPeekIndex,
  serializeJsonForScript,
} from "../inspector-model";
import { DocumentLensBar } from "./document-lens-bar";

export interface DocumentResources {
  logoSource?: string;
  brandName?: string;
  diagramTonePrefix?: string;
  imageSource: (asset: string) => string;
  linkTarget: (href: string) => string;
}

function LegacyBlockFallback({
  block,
  issues,
}: {
  block: unknown;
  issues: readonly { path: string; message: string }[];
}) {
  const record =
    block && typeof block === "object"
      ? (block as Record<string, unknown>)
      : null;
  const blockType =
    typeof record?.type === "string" && record.type.trim()
      ? record.type
      : "unknown";
  let rawJson = "";
  try {
    rawJson = JSON.stringify(block, null, 2);
  } catch {
    rawJson = String(block);
  }
  return (
    <div
      className="legacy-block-fallback"
      role="note"
      data-legacy-block-type={blockType}
    >
      <p className="legacy-block-fallback-title">
        旧スキーマまたは未対応形式のブロック（<code>{blockType}</code>）
      </p>
      <p className="legacy-block-fallback-body">
        現行の仕様書スキーマ（version:
        1）に一致しないため、安全にプレースホルダー表示しています。
        <code>@jiku-lang/jiku/patch</code>{" "}
        または対応ツールで現行ブロック形式へ更新してください。
      </p>
      {issues.length > 0 && (
        <ul className="legacy-block-fallback-issues">
          {issues.slice(0, 3).map((issue, idx) => {
            const unknownType = issue.message.match(
              /^Invalid type: Expected \("markdown" \| .+\) but received "([^"]+)"$/,
            );
            const displayMessage = unknownType
              ? `未対応のブロック種別 "${unknownType[1]}"（現行スキーマのブロック種別へ移行してください）`
              : issue.message;
            return (
              <li key={`${idx}:${issue.path}`}>
                <code>{issue.path}</code>: {displayMessage}
              </li>
            );
          })}
        </ul>
      )}
      <Disclosure
        className="legacy-block-fallback-source"
        summary="保存されている元データを確認"
      >
        <pre>
          <code>{rawJson}</code>
        </pre>
      </Disclosure>
    </div>
  );
}

export type ExtensionBlockRenderer = (
  block: ExtensionBlock,
  resources: DocumentResources,
) => React.ReactNode;

function ExtensionBlockView({ block }: { block: ExtensionBlock }) {
  const json = (value: unknown) => JSON.stringify(value, null, 2);
  return (
    <div className="extension-block" data-extension-type={block.type}>
      <p className="extension-note" role="note">
        拡張ブロック <code>{block.type}</code>{" "}
        はこのレンダラーに専用の表示がないため、内容をそのまま表示しています。
      </p>
      {block.properties && Object.keys(block.properties).length > 0 ? (
        <pre>
          <code>{json(block.properties)}</code>
        </pre>
      ) : null}
      {(block.sections ?? []).map((section, index) => (
        <section
          key={`${section.kind}:${section.id ?? section.key ?? index}`}
          className="extension-section"
        >
          <h3>
            <code>{section.kind}</code>
            {section.title ? ` ${section.title}` : ""}
          </h3>
          {section.properties ? (
            <pre>
              <code>{json(section.properties)}</code>
            </pre>
          ) : null}
        </section>
      ))}
    </div>
  );
}

function renderExtensionBlock(
  block: ExtensionBlock,
  resources: DocumentResources,
  extensionRenderers?: Readonly<Record<string, ExtensionBlockRenderer>>,
): React.ReactNode {
  const custom = extensionRenderers?.[block.type];
  if (custom) {
    try {
      const rendered = custom(block, resources);
      if (rendered !== null && rendered !== undefined) {
        return (
          <div
            className="extension-block extension-block-custom"
            data-extension-type={block.type}
          >
            {rendered}
          </div>
        );
      }
    } catch {
      // R-2: a failing extension renderer must safely fall back to the built-in view.
    }
  }
  return <ExtensionBlockView block={block} />;
}

function withScopedBlockId<T extends { id: string }>(
  block: T,
  itemBlockId: string,
): T {
  return itemBlockId === block.id ? block : { ...block, id: itemBlockId };
}

export function BlockContent({
  block: specBlock,
  resources,
  scope,
  allBlocks,
  structuralIssues,
  documentFieldNumbering,
  fieldNumberingOverride,
  fieldsTargetBlockId,
  extensionRenderers,
}: {
  block: SpecBlock;
  resources: DocumentResources;
  scope?: string;
  allBlocks?: readonly SpecBlock[];
  structuralIssues?: readonly { path: string; message: string }[];
  documentFieldNumbering?: DocumentFieldNumbering;
  fieldNumberingOverride?: FieldNumberingPlan | null;
  fieldsTargetBlockId?: string;
  extensionRenderers?: Readonly<Record<string, ExtensionBlockRenderer>>;
}) {
  const blockIssues =
    structuralIssues ??
    (validatedBlocksCache.has(specBlock)
      ? EMPTY_STRUCTURAL_ISSUES
      : specBlockStructuralIssues(specBlock));
  if (blockIssues.length > 0) {
    return <LegacyBlockFallback block={specBlock as Block} issues={blockIssues} />;
  }
  if (isExtensionBlock(specBlock)) {
    return renderExtensionBlock(specBlock, resources, extensionRenderers);
  }
  const block = specBlock;
  const itemBlockId = scopedItemBlockId(block.id, scope);
  const resolvedNumbering =
    documentFieldNumbering ??
    (allBlocks &&
    (block.type === "html" ||
      block.type === "screen_layout" ||
      block.type === "field_definitions" ||
      block.type === "split_view")
      ? resolveDocumentFieldNumbering(allBlocks)
      : undefined);
  switch (block.type) {
    case "embedded_diagram":
      return <EmbeddedDiagram block={block} />;
    case "architecture":
    case "swimlane":
    case "job_flow":
      return (
        <DesignDiagramBlock
          block={withScopedBlockId(block, itemBlockId)}
          resolveLink={resources.linkTarget}
          resolveImage={resources.imageSource}
        />
      );
    case "data_flow":
      return block.mode === "pipeline" ? (
        <DataFlowBlock
          block={withScopedBlockId(block, itemBlockId)}
          resolveLink={resources.linkTarget}
        />
      ) : (
        <DesignRecordBlock
          block={withScopedBlockId(block, itemBlockId)}
          resolveLink={resources.linkTarget}
        />
      );
    case "requirements":
    case "impact_analysis":
    case "crud_matrix":
    case "record_layout":
    case "report_layout":
      return (
        <DesignRecordBlock
          block={withScopedBlockId(block, itemBlockId)}
          resolveLink={resources.linkTarget}
        />
      );
    case "data_model":
      return block.mode === "physical" ? (
        <DataModelBlock
          block={withScopedBlockId(block, itemBlockId)}
          resolveLink={resources.linkTarget}
        />
      ) : (
        <DesignDiagramBlock
          block={withScopedBlockId(block, itemBlockId)}
          resolveLink={resources.linkTarget}
          resolveImage={resources.imageSource}
        />
      );
    case "api_operation":
      return (
        <ApiOperationBlock block={block} resolveLink={resources.linkTarget} />
      );
    case "error_definition":
      return <ErrorDefinitionBlock block={block} />;
    case "event_contract":
      return (
        <EventContractBlock block={block} resolveLink={resources.linkTarget} />
      );
    case "runbook":
      return (
        <RunbookBlock
          block={block}
          resolveLink={resources.linkTarget}
          scope={scope}
        />
      );
    case "use_case":
      return (
        <UseCaseBlock
          block={block}
          resolveLink={resources.linkTarget}
          scope={scope}
        />
      );
    case "slo_targets":
      return (
        <SloTargetsBlock block={block} resolveLink={resources.linkTarget} />
      );
    case "permission_matrix":
      return (
        <PermissionMatrixBlock
          block={block}
          resolveLink={resources.linkTarget}
          scope={scope}
        />
      );
    case "decision_record":
      return (
        <DecisionRecordBlock block={block} resolveLink={resources.linkTarget} />
      );
    case "config_definitions":
      return <ConfigDefinitionsBlock block={block} />;
    case "checklist":
      return (
        <ChecklistBlock
          block={block}
          resolveLink={resources.linkTarget}
          scope={scope}
        />
      );
    case "compare":
      return (
        <CompareBlock
          block={block}
          resolveLink={resources.linkTarget}
          resolveImage={resources.imageSource}
        />
      );
    case "code_tabs":
      return <CodeTabsBlock block={block} scope={scope} />;
    case "decision_table":
      return <DecisionTable block={block} />;
    case "screen_flow":
      return (
        <ScreenFlowBlock
          block={block}
          resolveLink={resources.linkTarget}
          resolveImage={resources.imageSource}
          scope={scope}
        />
      );
    case "screen_layout": {
      const plan =
        fieldNumberingOverride === null
          ? undefined
          : (fieldNumberingOverride ?? resolvedNumbering?.byBinderId.get(block.id));
      const targetFieldsId = plan?.fieldsBlockId ?? block.fields;
      const candidateFields = targetFieldsId
        ? allBlocks?.find((b) => b.id === targetFieldsId)
        : undefined;
      const fieldsBlock =
        candidateFields && candidateFields.type === "field_definitions"
          ? candidateFields
          : undefined;
      return (
        <ScreenLayoutBlock
          block={withScopedBlockId(block, itemBlockId)}
          fieldsBlock={fieldsBlock}
          fieldNumbering={plan}
          fieldsTargetBlockId={fieldsTargetBlockId}
          resolveLink={resources.linkTarget}
        />
      );
    }
    case "split_view": {
      const leftBlock = allBlocks?.find(
        (b) =>
          b.id === block.left && b.id !== block.id && b.type !== "split_view",
      );
      const rightBlock = allBlocks?.find(
        (b) =>
          b.id === block.right && b.id !== block.id && b.type !== "split_view",
      );
      const leftScope = scope ? `${scope}:${block.id}:L` : `${block.id}:L`;
      const rightScope = scope ? `${scope}:${block.id}:R` : `${block.id}:R`;
      const pairNumbering = resolveSplitPairFieldNumbering(
        leftBlock,
        rightBlock,
        block.display?.link_by,
      );
      const paneFieldOverride = (
        pane: SpecBlock,
        other: SpecBlock | undefined,
      ): FieldNumberingPlan | null | undefined => {
        if (pairNumbering) return pairNumbering;
        if (
          pane.type === "field_definitions" &&
          (other?.type === "image" ||
            other?.type === "html" ||
            other?.type === "screen_layout" ||
            block.display?.link_by === "annotation_number" ||
            block.display?.link_by === "none")
        ) {
          return null;
        }
        return undefined;
      };
      return (
        <div
          className={`split-view-block split-ratio-${block.display?.ratio ?? "equal"}`}
          data-split-view=""
          data-link-by={block.display?.link_by ?? "annotation_number"}
          data-left-block={block.left}
          data-right-block={block.right}
        >
          {block.description && (
            <p className="split-view-description">{block.description}</p>
          )}
          <div className="split-view-panes">
            <div className="split-view-pane" data-split-pane="left">
              {leftBlock ? (
                <>
                  <h3 className="split-view-pane-title">{leftBlock.title}</h3>
                  <BlockContent
                    block={leftBlock}
                    resources={resources}
                    scope={leftScope}
                    allBlocks={allBlocks}
                    structuralIssues={
                      validatedBlocksCache.has(leftBlock)
                        ? EMPTY_STRUCTURAL_ISSUES
                        : undefined
                    }
                    documentFieldNumbering={resolvedNumbering}
                    fieldNumberingOverride={paneFieldOverride(
                      leftBlock,
                      rightBlock,
                    )}
                    fieldsTargetBlockId={
                      pairNumbering &&
                      leftBlock.id === pairNumbering.binderBlockId
                        ? scopedItemBlockId(
                            pairNumbering.fieldsBlockId,
                            rightScope,
                          )
                        : undefined
                    }
                  />
                </>
              ) : (
                <p>
                  参照ブロック: <code>{block.left}</code>
                </p>
              )}
            </div>
            <div className="split-view-pane" data-split-pane="right">
              {rightBlock ? (
                <>
                  <h3 className="split-view-pane-title">{rightBlock.title}</h3>
                  <BlockContent
                    block={rightBlock}
                    resources={resources}
                    scope={rightScope}
                    allBlocks={allBlocks}
                    structuralIssues={
                      validatedBlocksCache.has(rightBlock)
                        ? EMPTY_STRUCTURAL_ISSUES
                        : undefined
                    }
                    documentFieldNumbering={resolvedNumbering}
                    fieldNumberingOverride={paneFieldOverride(
                      rightBlock,
                      leftBlock,
                    )}
                    fieldsTargetBlockId={
                      pairNumbering &&
                      rightBlock.id === pairNumbering.binderBlockId
                        ? scopedItemBlockId(
                            pairNumbering.fieldsBlockId,
                            leftScope,
                          )
                        : undefined
                    }
                  />
                </>
              ) : (
                <p>
                  参照ブロック: <code>{block.right}</code>
                </p>
              )}
            </div>
          </div>
        </div>
      );
    }
    case "state_transitions":
      return (
        <StateTransitions
          block={withScopedBlockId(block, itemBlockId)}
          resolveLink={resources.linkTarget}
        />
      );
    case "disclosure":
      return (
        <DisclosureBlock
          block={block}
          resolveLink={resources.linkTarget}
          resolveImage={resources.imageSource}
          scope={scope}
        />
      );
    case "acceptance_criteria":
      return (
        <AcceptanceCriteriaBlock
          block={withScopedBlockId(block, itemBlockId)}
          resolveLink={resources.linkTarget}
        />
      );
    case "field_definitions": {
      const plan =
        fieldNumberingOverride === null
          ? undefined
          : (fieldNumberingOverride ?? resolvedNumbering?.byFieldsId.get(block.id));
      return (
        <FieldDefinitionsBlock
          block={withScopedBlockId(block, itemBlockId)}
          resolveLink={resources.linkTarget}
          fieldNumbers={plan?.labels}
        />
      );
    }
    case "markdown":
      return (
        <MarkdownBlock
          block={block}
          resolveLink={resources.linkTarget}
          resolveImage={resources.imageSource}
        />
      );
    case "table":
      return <TableBlock block={block} resolveLink={resources.linkTarget} />;
    case "callout":
      return (
        <CalloutBlock
          block={block}
          resolveLink={resources.linkTarget}
          resolveImage={resources.imageSource}
        />
      );
    case "links":
      return <LinksBlock block={block} resolveLink={resources.linkTarget} />;
    case "open_questions":
      return <QuestionsBlock block={block} />;
    case "glossary_items":
      return <GlossaryBlock block={block} scope={scope} />;
    case "diagram":
      return (
        <DiagramBlock
          block={block}
          resolveLink={resources.linkTarget}
          tonePrefix={resources.diagramTonePrefix}
        />
      );
    case "image":
      return (
        <ImageBlock
          block={block}
          resolveLink={resources.linkTarget}
          src={resources.imageSource(block.asset)}
        />
      );
    case "html": {
      const plan =
        fieldNumberingOverride === null
          ? undefined
          : (fieldNumberingOverride ?? resolvedNumbering?.byBinderId.get(block.id));
      return (
        <HtmlBlock
          block={block}
          resolveLink={resources.linkTarget}
          fieldNumbering={plan}
          fieldsTargetBlockId={fieldsTargetBlockId}
        />
      );
    }
    default: {
      const _exhaustive: never = block;
      void _exhaustive;
      return <LegacyBlockFallback block={block} issues={[]} />;
    }
  }
}
export function DocumentCover({
  spec,
  chapter,
  metadata,
  actions,
  logoSource,
  brandName,
  resolveLink,
}: {
  spec: SpecDocument;
  chapter?: string;
  metadata?: React.ReactNode;
  actions?: React.ReactNode;
  logoSource?: string;
  brandName?: string;
  resolveLink?: (href: string) => string;
}) {
  return (
    <header className="document-cover">
      <div className="cover-content">
        <div className="cover-meta">
          {logoSource && (
            <span className="brand">
              <img src={logoSource} width="28" height="28" alt="" />
              {brandName}
            </span>
          )}
          <span className="key">{spec.spec_key}</span>
          {spec.doc_status && spec.doc_status in docStatusLabels && (
            <span className={`spec-doc-status ${spec.doc_status}`}>
              {docStatusLabels[spec.doc_status]}
            </span>
          )}
          {spec.source_commit && (
            <code className="spec-source-commit" title="基準コミット">
              <span className="visually-hidden">基準コミット: </span>
              {spec.source_commit}
            </code>
          )}
          {metadata}
        </div>
        <h1 data-jiku-annotation="title">
          {chapter && `${chapter}　`}
          <InlineRichText body={spec.title} allowLinks={false} />
        </h1>
        {spec.description && (
          <p className="lead" data-jiku-annotation="description">
            <InlineRichText
              body={spec.description}
              resolveLink={resolveLink}
              allowLinks={Boolean(resolveLink)}
            />
          </p>
        )}
        {actions && <div className="cover-actions">{actions}</div>}
      </div>
      <div className="cover-art" aria-hidden="true">
        <span className="cover-page" />
      </div>
    </header>
  );
}

type PartitionedSpecBlocks = {
  allBlocks: readonly SpecBlock[];
  issuesByIndex: readonly (readonly { path: string; message: string }[])[];
  validBlocks: readonly SpecBlock[];
  validSpec: SpecDocument;
};

const validatedBlocksCache = new WeakSet<object>();

const specPartitionCache = new WeakMap<
  SpecDocument,
  { blocksRef: unknown; result: PartitionedSpecBlocks }
>();

function partitionSpecBlocks(spec: SpecDocument): PartitionedSpecBlocks {
  const cached = specPartitionCache.get(spec);
  if (cached && cached.blocksRef === spec.blocks) {
    return cached.result;
  }
  const allBlocks = Array.isArray(spec.blocks) ? spec.blocks : [];
  const issuesByIndex = allBlocks.map((block) =>
    block && typeof block === "object" && validatedBlocksCache.has(block)
      ? EMPTY_STRUCTURAL_ISSUES
      : specBlockStructuralIssues(block),
  );
  const validBlocks = allBlocks.filter((block, index) => {
    const valid = (issuesByIndex[index]?.length ?? 0) === 0;
    if (valid && block && typeof block === "object") {
      validatedBlocksCache.add(block);
    }
    return valid;
  });
  const validSpec: SpecDocument =
    Array.isArray(spec.blocks) && validBlocks.length === allBlocks.length
      ? spec
      : { ...spec, blocks: validBlocks };
  const result: PartitionedSpecBlocks = {
    allBlocks,
    issuesByIndex,
    validBlocks,
    validSpec,
  };
  specPartitionCache.set(spec, { blocksRef: spec.blocks, result });
  return result;
}

const fieldNumberingCache = new WeakMap<
  readonly SpecBlock[],
  DocumentFieldNumbering
>();

function cachedDocumentFieldNumbering(
  validBlocks: readonly SpecBlock[],
): DocumentFieldNumbering {
  const cached = fieldNumberingCache.get(validBlocks);
  if (cached) return cached;
  const computed = resolveDocumentFieldNumbering(validBlocks);
  fieldNumberingCache.set(validBlocks, computed);
  return computed;
}

export const DocumentView = memo(function DocumentView({
  coverActions,
  spec,
  resources,
  blockSource,
  diagramStyle = defaultDiagramStyle,
  renderBlockFooter,
  extensionRenderers,
}: {
  coverActions?: React.ReactNode;
  spec: SpecDocument;
  resources: DocumentResources;
  blockSource?: (block: SpecBlock) => string;
  diagramStyle?: DiagramStyle;
  renderBlockFooter?: (block: SpecBlock) => React.ReactNode;
  extensionRenderers?: Readonly<Record<string, ExtensionBlockRenderer>>;
}) {
  const { validSpec } = partitionSpecBlocks(spec);
  return (
    <div
      className={blockSource ? "spec-document source-catalog" : "spec-document"}
      lang={spec.lang}
    >
      <DocumentReaderContext spec={validSpec}>
        <DocumentCover
          actions={coverActions}
          spec={spec}
          logoSource={resources.logoSource}
          brandName={resources.brandName}
          resolveLink={resources.linkTarget}
        />
      </DocumentReaderContext>
      <div className="layout">
        <DocumentMenu spec={spec} />
        <main>
          <DocumentSections
            spec={spec}
            resources={resources}
            blockSource={blockSource}
            diagramStyle={diagramStyle}
            renderBlockFooter={renderBlockFooter}
            extensionRenderers={extensionRenderers}
          />
        </main>
      </div>
    </div>
  );
});

const emptyLabels: Readonly<Record<string, string>> = {};
const emptyGlossary: readonly GlossaryEntry[] = [];

const EMPTY_STRUCTURAL_ISSUES: readonly { path: string; message: string }[] = [];

const DocumentSectionItem = memo(function DocumentSectionItem({
  block,
  index,
  resources,
  validBlocks,
  documentFieldNumbering,
  structuralIssues,
  blockSource,
  renderBlockFooter,
  extensionRenderers,
}: {
  block: SpecBlock;
  index: number;
  resources: DocumentResources;
  validBlocks: readonly SpecBlock[];
  documentFieldNumbering: DocumentFieldNumbering;
  structuralIssues: readonly { path: string; message: string }[];
  blockSource?: (block: SpecBlock) => string;
  renderBlockFooter?: (block: SpecBlock) => React.ReactNode;
  extensionRenderers?: Readonly<Record<string, ExtensionBlockRenderer>>;
}) {
  const rawRecord =
    block && typeof block === "object"
      ? (block as Record<string, unknown>)
      : null;
  const blockId =
    typeof rawRecord?.id === "string" && rawRecord.id.trim()
      ? rawRecord.id
      : `legacy-block-${index}`;
  const blockType =
    typeof rawRecord?.type === "string" && rawRecord.type.trim()
      ? rawRecord.type
      : "unknown";
  const blockTitle =
    typeof rawRecord?.title === "string" && rawRecord.title.trim()
      ? rawRecord.title
      : "（タイトル未設定）";
  return (
    <section id={blockId} data-block-type={blockType}>
      <h2 className="section-heading" data-jiku-annotation="heading">
        <span aria-hidden="true" className="section-number">
          {String(index + 1).padStart(2, "0")}
        </span>
        {blockTitle}
      </h2>
      {blockSource ? (
        <div className="comparison">
          <div className="example-input">
            <h3>入力 Jiku</h3>
            <pre>
              <code>{blockSource(block)}</code>
            </pre>
          </div>
          <div className="example-output">
            <h3>HTML 表示</h3>
            <BlockContent
              block={block}
              resources={resources}
              allBlocks={validBlocks}
              documentFieldNumbering={documentFieldNumbering}
              structuralIssues={structuralIssues}
              extensionRenderers={extensionRenderers}
            />
          </div>
        </div>
      ) : (
        <BlockContent
          block={block}
          resources={resources}
          allBlocks={validBlocks}
          documentFieldNumbering={documentFieldNumbering}
          structuralIssues={structuralIssues}
          extensionRenderers={extensionRenderers}
        />
      )}
      {renderBlockFooter?.(block)}
    </section>
  );
});

export const DocumentSections = memo(function DocumentSections({
  spec,
  resources,
  blockSource,
  diagramStyle = defaultDiagramStyle,
  linkLabels = emptyLabels,
  glossary = emptyGlossary,
  overlayMetrics,
  renderBlockFooter,
  extensionRenderers,
}: {
  spec: SpecDocument;
  resources: DocumentResources;
  blockSource?: (block: SpecBlock) => string;
  diagramStyle?: DiagramStyle;
  linkLabels?: Readonly<Record<string, string>>;
  glossary?: readonly GlossaryEntry[];
  overlayMetrics?: DocumentOverlayExternalMetrics;
  renderBlockFooter?: (block: SpecBlock) => React.ReactNode;
  extensionRenderers?: Readonly<Record<string, ExtensionBlockRenderer>>;
}) {
  const { allBlocks, issuesByIndex, validBlocks, validSpec } = useMemo(
    () => partitionSpecBlocks(spec),
    [spec],
  );
  const documentFieldNumbering = useMemo(
    () => cachedDocumentFieldNumbering(validBlocks),
    [validBlocks],
  );
  const peekIndexHtml = useMemo(
    () =>
      serializeJsonForScript(
        buildDocumentPeekIndex(validSpec, resources.linkTarget, {
          deduplicateLocalKeys: true,
        }),
      ),
    [validSpec, resources.linkTarget],
  );
  return (
    <DiagramStyleContext.Provider value={diagramStyle}>
      <DocumentReaderContext spec={validSpec}>
        <LinkLabelsContext.Provider value={linkLabels}>
          <GlossaryContext.Provider value={glossary}>
            <script
              type="application/json"
              data-doc-peek-index=""
              // biome-ignore lint/security/noDangerouslySetInnerHtml: serializeJsonForScript escapes <, >, and line separators.
              dangerouslySetInnerHTML={{
                __html: peekIndexHtml,
              }}
            />
            {!blockSource && (
              <DocumentLensBar
                spec={validSpec}
                overlayMetrics={overlayMetrics}
              />
            )}
            {allBlocks.map((block, index) => {
              const rawRecord =
                block && typeof block === "object"
                  ? (block as Record<string, unknown>)
                  : null;
              const blockId =
                typeof rawRecord?.id === "string" && rawRecord.id.trim()
                  ? rawRecord.id
                  : `legacy-block-${index}`;
              return (
                <DocumentSectionItem
                  key={`${blockId}:${index}`}
                  block={block}
                  index={index}
                  resources={resources}
                  validBlocks={validBlocks}
                  documentFieldNumbering={documentFieldNumbering}
                  structuralIssues={
                    issuesByIndex[index] ?? EMPTY_STRUCTURAL_ISSUES
                  }
                  blockSource={blockSource}
                  renderBlockFooter={renderBlockFooter}
                  extensionRenderers={extensionRenderers}
                />
              );
            })}
          </GlossaryContext.Provider>
        </LinkLabelsContext.Provider>
      </DocumentReaderContext>
    </DiagramStyleContext.Provider>
  );
});
