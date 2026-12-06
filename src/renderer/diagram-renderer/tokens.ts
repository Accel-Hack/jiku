import type { DiagramStyle } from "@jiku-lang/jiku/diagram-style";

export type ModernDiagramStyle = Exclude<DiagramStyle, "classic">;

/**
 * Runtime theme color placeholders resolved by `diagrams.js` from computed CSS
 * custom properties so generated `<img src="data:image/svg+xml,...">` diagrams
 * match both Blue and Green themes dynamically (including offline HTML exports).
 */
export const COLOR_TOKENS = {
  font: "__ADETX_C_FONT__",
  cardBg: "__ADETX_C_CARD_BG__",
  ink: "__ADETX_C_INK__",
  text: "__ADETX_C_TEXT__",
  muted: "__ADETX_C_MUTED__",
  accent: "__ADETX_C_ACCENT__",
  accentMuted: "__ADETX_C_ACCENT_MUTED__",
  border: "__ADETX_C_BORDER__",
  borderStrong: "__ADETX_C_BORDER_STRONG__",
  borderAccent: "__ADETX_C_BORDER_ACCENT__",
  surface: "__ADETX_C_SURFACE__",
  surfaceSubtle: "__ADETX_C_SURFACE_SUBTLE__",
  surfaceTinted: "__ADETX_C_SURFACE_TINTED__",
  surfaceSelected: "__ADETX_C_SURFACE_SELECTED__",
} as const;

export const SEMANTIC_COLORS = {
  okBg: "__ADETX_C_OK_BG__",
  okBorder: "__ADETX_C_OK_BORDER__",
  okText: "__ADETX_C_OK_TEXT__",
  okAccent: "__ADETX_C_OK_ACCENT__",
  warnBg: "__ADETX_C_WARN_BG__",
  warnBorder: "__ADETX_C_WARN_BORDER__",
  warnText: "__ADETX_C_WARN_TEXT__",
  warnAccent: "__ADETX_C_WARN_ACCENT__",
  warmPaper: "__ADETX_C_WARM_PAPER__",
  warmSand: "__ADETX_C_WARM_SAND__",
  warmCream: "__ADETX_C_WARM_CREAM__",
  warmWarnPill: "__ADETX_C_WARM_WARN_PILL__",
  warmInk: "__ADETX_C_WARM_INK__",
  warmStroke: "__ADETX_C_WARM_STROKE__",
  warmBorder: "__ADETX_C_WARM_BORDER__",
} as const;

export type StyleVisualSpec = {
  id: ModernDiagramStyle;
  cardRx: number;
  frameRx: number;
  pillRx: number;
  useShadow: boolean;
  shadowDy: number;
  shadowBlur: number;
  shadowOpacity: number;
  cardFill: string;
  startCardFill: string;
  decisionFill: string;
  decisionStroke: string;
  cardStroke: string;
  frameStroke: string;
  lineStroke: string;
  lineReturnStroke: string;
  lineWidth: number;
  textColor: string;
  mutedTextColor: string;
  pillFill: string;
  pillStroke: string;
  pillTextColor: string;
  groupFill: string;
  groupHeaderFill: string;
  accentBarColor: string;
  accentBarMutedColor: string;
  connector: "ortho" | "bezier";
  arrow: "open" | "filled";
  decisionShape: "hexagon" | "capsule" | "chamfer";
  useBlueprintHeader: boolean;
  useSemanticAccent: boolean;
};

export const STYLE_SPECS: Record<ModernDiagramStyle, StyleVisualSpec> = {
  editorial: {
    id: "editorial",
    cardRx: 10,
    frameRx: 12,
    pillRx: 12,
    useShadow: true,
    shadowDy: 2,
    shadowBlur: 3,
    shadowOpacity: 0.07,
    cardFill: COLOR_TOKENS.cardBg,
    startCardFill: COLOR_TOKENS.cardBg,
    decisionFill: COLOR_TOKENS.surfaceSelected,
    decisionStroke: COLOR_TOKENS.accent,
    cardStroke: COLOR_TOKENS.borderStrong,
    frameStroke: COLOR_TOKENS.border,
    lineStroke: COLOR_TOKENS.accent,
    lineReturnStroke: COLOR_TOKENS.accentMuted,
    lineWidth: 1.5,
    textColor: COLOR_TOKENS.ink,
    mutedTextColor: COLOR_TOKENS.muted,
    pillFill: COLOR_TOKENS.cardBg,
    pillStroke: COLOR_TOKENS.borderStrong,
    pillTextColor: COLOR_TOKENS.text,
    groupFill: COLOR_TOKENS.surfaceSubtle,
    groupHeaderFill: COLOR_TOKENS.surfaceTinted,
    accentBarColor: COLOR_TOKENS.accent,
    accentBarMutedColor: COLOR_TOKENS.accentMuted,
    connector: "ortho",
    arrow: "open",
    decisionShape: "hexagon",
    useBlueprintHeader: false,
    useSemanticAccent: false,
  },
  blueprint: {
    id: "blueprint",
    cardRx: 3,
    frameRx: 4,
    pillRx: 3,
    useShadow: false,
    shadowDy: 0,
    shadowBlur: 0,
    shadowOpacity: 0,
    cardFill: COLOR_TOKENS.cardBg,
    startCardFill: COLOR_TOKENS.surfaceSelected,
    decisionFill: COLOR_TOKENS.surfaceSelected,
    decisionStroke: COLOR_TOKENS.accent,
    cardStroke: COLOR_TOKENS.accent,
    frameStroke: COLOR_TOKENS.borderStrong,
    lineStroke: COLOR_TOKENS.accent,
    lineReturnStroke: COLOR_TOKENS.accentMuted,
    lineWidth: 1.4,
    textColor: COLOR_TOKENS.ink,
    mutedTextColor: COLOR_TOKENS.muted,
    pillFill: COLOR_TOKENS.cardBg,
    pillStroke: COLOR_TOKENS.accent,
    pillTextColor: COLOR_TOKENS.accent,
    groupFill: COLOR_TOKENS.surfaceSubtle,
    groupHeaderFill: COLOR_TOKENS.surfaceTinted,
    accentBarColor: COLOR_TOKENS.accent,
    accentBarMutedColor: COLOR_TOKENS.accentMuted,
    connector: "ortho",
    arrow: "filled",
    decisionShape: "chamfer",
    useBlueprintHeader: true,
    useSemanticAccent: false,
  },
  soft: {
    id: "soft",
    cardRx: 14,
    frameRx: 14,
    pillRx: 12,
    useShadow: true,
    shadowDy: 5,
    shadowBlur: 6,
    shadowOpacity: 0.08,
    cardFill: COLOR_TOKENS.cardBg,
    startCardFill: COLOR_TOKENS.surfaceTinted,
    decisionFill: COLOR_TOKENS.surfaceSelected,
    decisionStroke: COLOR_TOKENS.borderAccent,
    cardStroke: COLOR_TOKENS.border,
    frameStroke: COLOR_TOKENS.border,
    lineStroke: COLOR_TOKENS.accent,
    lineReturnStroke: COLOR_TOKENS.accentMuted,
    lineWidth: 1.8,
    textColor: COLOR_TOKENS.ink,
    mutedTextColor: COLOR_TOKENS.muted,
    pillFill: COLOR_TOKENS.cardBg,
    pillStroke: COLOR_TOKENS.borderAccent,
    pillTextColor: COLOR_TOKENS.ink,
    groupFill: COLOR_TOKENS.cardBg,
    groupHeaderFill: COLOR_TOKENS.surfaceSelected,
    accentBarColor: COLOR_TOKENS.accent,
    accentBarMutedColor: COLOR_TOKENS.accentMuted,
    connector: "bezier",
    arrow: "filled",
    decisionShape: "capsule",
    useBlueprintHeader: false,
    useSemanticAccent: true,
  },
  warm_note: {
    id: "warm_note",
    cardRx: 8,
    frameRx: 10,
    pillRx: 12,
    useShadow: true,
    shadowDy: 3,
    shadowBlur: 4,
    shadowOpacity: 0.06,
    cardFill: COLOR_TOKENS.cardBg,
    startCardFill: SEMANTIC_COLORS.warmSand,
    decisionFill: SEMANTIC_COLORS.warmCream,
    decisionStroke: SEMANTIC_COLORS.warmStroke,
    cardStroke: SEMANTIC_COLORS.warmStroke,
    frameStroke: SEMANTIC_COLORS.warmBorder,
    lineStroke: SEMANTIC_COLORS.warmStroke,
    lineReturnStroke: SEMANTIC_COLORS.warmBorder,
    lineWidth: 1.6,
    textColor: SEMANTIC_COLORS.warmInk,
    mutedTextColor: COLOR_TOKENS.muted,
    pillFill: SEMANTIC_COLORS.warmSand,
    pillStroke: SEMANTIC_COLORS.warmBorder,
    pillTextColor: SEMANTIC_COLORS.warmInk,
    groupFill: SEMANTIC_COLORS.warmPaper,
    groupHeaderFill: SEMANTIC_COLORS.warmSand,
    accentBarColor: COLOR_TOKENS.accent,
    accentBarMutedColor: COLOR_TOKENS.accentMuted,
    connector: "ortho",
    arrow: "open",
    decisionShape: "hexagon",
    useBlueprintHeader: false,
    useSemanticAccent: true,
  },
};

export type EdgeTone = "neutral" | "ok" | "warn";

const WARN_LABEL_PATTERN =
  /期限切れ|超過|経過|失敗|エラー|拒否|不可|いいえ|NG|なし|異常|無効|却下|失効|タイムアウト|中断|取消|キャンセル|fail|error|reject|expired|false|no\b/i;
const OK_LABEL_PATTERN =
  /期限内|成功|承諾|承認|完了|はい|OK|正常|有効(?!期限)|許可|成立|参加済み|pass|success|approve|valid|true|yes\b/i;

export function inferEdgeTone(label: string | undefined): EdgeTone {
  if (!label) return "neutral";
  if (WARN_LABEL_PATTERN.test(label)) return "warn";
  if (OK_LABEL_PATTERN.test(label)) return "ok";
  return "neutral";
}
