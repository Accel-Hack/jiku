// Public entry point for "@jiku-lang/jiku/patterns".
//
// The checklist, compare and code_tabs blocks moved to the `base` pack
// (base-blocks.ts), while the remaining cross-cutting patterns stay in the
// `software` pack (patterns.ts). Packs must not import each other, so this
// catalog-index module recomposes the v0.2.0 public surface of `./patterns`.
export { configDefinitions, decisionRecord, permissionMatrix } from "./patterns";
export {
  checklist,
  checklistKinds,
  codeTabs,
  compare,
  type ChecklistKind,
} from "./base-blocks";
