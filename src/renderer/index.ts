export { buildHtmlMockSrcDoc } from "./components/blocks/media";
export { injectHtmlFieldBadges, sanitizeHtmlMockSource } from "./html-mock";
export { ChecklistBlock } from "./components/blocks/patterns";
export { DocumentMenu } from "./components/document-menu";
export {
  BlockContent,
  DocumentCover,
  DocumentSections,
  DocumentView,
  type DocumentResources,
  type ExtensionBlockRenderer,
} from "./components/document-view";
export { DocumentReaderContext } from "./components/reader-links";
export {
  documentNeedsInteractiveBlocks,
  documentNeedsMermaid,
  documentNeedsScreenFlow,
} from "./block-capabilities";
export { scopedAnchorKinds } from "./components/blocks/block-primitives";
export { DiagramStyleContext } from "./diagram-style-context";
export {
  renderMermaidSourceToSvgTemplate,
  renderStateTransitionDiffToSvgTemplate,
  type StateTransitionDiffGraphInput,
  type StateTransitionDiffSvgHighlights,
} from "./diagram-renderer";
export {
  SpecVisualDiffView,
  type SpecVisualDiffFilter,
  type SpecVisualDiffViewProps,
  type VisualDiffBlockSummary,
  type VisualDiffImpactedRef,
  type VisualDiffPageEntry,
  type VisualDiffSectionSummary,
  type VisualDiffTbdChange,
} from "./components/spec-diff-view";
export {
  getCloudServiceMeta,
  renderCloudServiceSvgIcon,
} from "./diagram-renderer/cloud-icons";
export {
  buildDeploymentEnvPayload,
  buildDiagramInspectorPayload,
  buildDocumentPeekIndex,
  buildStateGraphInspectorPayload,
  serializeJsonForScript,
  type DiagramInspectorPayload,
  type InspectorField,
  type InspectorItem,
  type InspectorLink,
  type InspectorTable,
  type ResolveInspectorHref,
} from "./inspector-model";
export {
  buildScreenFlowAreaEdgeInspectors,
  buildScreenFlowClientRecords,
  buildScreenFlowInspectorPayload,
  extractHtmlMockActions,
  formatExternalTargetLabel,
  resolveDefaultScreenFlowView,
  resolveJourneySteps,
  resolveScreenFlowAreas,
  SCREEN_FLOW_AUTO_OVERVIEW_MIN_SCREENS,
  SCREEN_FLOW_SEARCH_MIN_SCREENS,
  screenFlowViewLabels,
  screenProgressLabels,
  transitionToneLabels,
  UNGROUPED_AREA_ID,
  type HtmlMockAction,
  type ResolvedJourneyStep,
  type ScreenFlowAreaEdge,
  type ScreenFlowAreaEdgeTransition,
  type ScreenFlowAreaModel,
  type ScreenFlowAreaSummary,
  type ScreenFlowClientMockAction,
  type ScreenFlowClientScreen,
  type ScreenFlowClientTransition,
} from "./screen-flow-model";
export {
  buildCrudPairInspectorItem,
  computeDeleteCascade,
  computeHopNeighborhood,
  generateSqlDdl,
  generateTypeScriptTypes,
  type DeleteCascadeAction,
  type DeleteCascadeResult,
  type DeleteImpactItem,
} from "./er-explorer";
export {
  buildMappingFlowSvg,
  buildRequirementsRibbonSvg,
  computeDeploymentDiff,
  evaluateJobFlow,
  sliceRecordSample,
  truncateSvgLabel,
  type DeploymentDiffResult,
  type JobFlowEvaluation,
  type RecordSliceSegment,
} from "./design-explorers";
export {
  applyStateTransition,
  buildJsonSchemaRows,
  buildStateMachineModel,
  collectConditionChoices,
  detectDecisionTableGaps,
  evaluateDecisionTable,
  evaluateStateMachine,
  generateApiCurl,
  initialStateMachineSnapshot,
  isDecisionWildcard,
  type DecisionConditionChoice,
  type DecisionTableEvaluation,
  type DecisionTableGapSummary,
  type JsonSchemaRow,
  type StateMachineAxisEvaluation,
  type StateMachineAxisModel,
  type StateMachineEvaluation,
  type StateMachineFlagModel,
  type StateMachineModel,
  type StateMachineSnapshot,
  type StateTransitionAction,
} from "./simulators";
export { DocumentLensBar } from "./components/document-lens-bar";
export {
  buildDocumentDataLineage,
  buildDocumentLensMetadata,
  collectDocumentRoles,
  type BlockOverlayMetrics,
  type DataLineageBlockRef,
  type DataLineageStage,
  type DocumentLensMetadata,
  type DocumentOverlayExternalMetrics,
  type DocumentRoleOption,
} from "./document-lenses-model";
export {
  buildAdrLifecycleSteps,
  buildConfigEnvMatrix,
  buildReportCsvPreview,
  computePermissionRoleDiff,
  computeWeightedCompareScore,
  evaluateFieldValue,
  extractConfigEnvironments,
  extractRunbookVariables,
  formatQaMarkdownReport,
  generateDotEnvSnippet,
  parseFieldValidationRule,
  parseSloErrorBudget,
  simulateSloOutage,
  substituteRunbookCommand,
  type AdrLifecycleStep,
  type CompareCriterionScore,
  type ConfigEnvMatrixRow,
  type FieldValidationResult,
  type FieldValidationRule,
  type PermissionDiffRow,
  type QaReportEntry,
  type QaStatus,
  type RunbookVariable,
  type SloErrorBudget,
  type SloOutageSimulation,
} from "./block-enhancements";
export {
  buildBatchTimelineSvg,
  buildDataFlowSteps,
  buildDataFlowSvg,
  buildEventTopologySvg,
  computeStagePayloadDiff,
  parseBatchScheduleHours,
  type ParsedBatchSchedule,
  type PayloadKeyDiff,
  type StageTransitionDiff,
} from "./data-flow-model";
export { ArrowMarker } from "./components/blocks/block-primitives";
