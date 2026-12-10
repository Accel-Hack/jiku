/**
 * Layer 3 `base` pack (`diagram` block) tone prefix and tone name vocabulary.
 * Kept Valibot-free so lightweight Layer 3/4 consumers can read tone rules
 * without importing the full block schema graph.
 */
export const defaultDiagramTonePrefix = "jiku";
export const diagramTonePrefixMaxLength = 32;
export const diagramTonePrefixPattern = /^[A-Za-z][A-Za-z0-9_-]*$/;
export const diagramToneNames = [
  "info",
  "success",
  "warning",
  "danger",
  "muted",
  "accent",
] as const;
export type DiagramToneName = (typeof diagramToneNames)[number];
