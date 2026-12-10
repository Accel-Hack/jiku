/**
 * Layer 3 `catalog-index` Valibot-free facade composing lightweight pure
 * helpers from isolated block packs (`base` and `software`) for Layer 4
 * consumers (`renderer` / `render.tsx`), preserving `L4 --> L3I` and strict
 * pack isolation (`L-10`).
 */
export { unconditionalUniqueKeys } from "./data-model-keys";
export {
  defaultDiagramTonePrefix,
  type DiagramToneName,
  diagramToneNames,
  diagramTonePrefixMaxLength,
  diagramTonePrefixPattern,
} from "./diagram-tones";
export {
  maxScreenLayoutCols,
  maxScreenLayoutRows,
  orderScreenLayoutRegions,
  type ParsedScreenLayoutAreas,
  parseScreenLayoutAreas,
  type ScreenLayoutAreaRect,
} from "./screen-layout-areas";
