import * as v from "valibot";

export const diagramStyles = [
  "editorial",
  "classic",
  "blueprint",
  "soft",
  "warm_note",
] as const;

export type DiagramStyle = (typeof diagramStyles)[number];

export const defaultDiagramStyle: DiagramStyle = "editorial";

export const diagramStyleSchema = /*#__PURE__*/ v.picklist(diagramStyles);

const diagramStyleSet: ReadonlySet<string> = new Set(diagramStyles);

export function isDiagramStyle(value: unknown): value is DiagramStyle {
  return typeof value === "string" && diagramStyleSet.has(value);
}

export type DiagramStyleMeta = {
  id: DiagramStyle;
  label: string;
  shortTag: string;
  description: string;
};

export const diagramStyleMeta = {
  editorial: {
    id: "editorial",
    label: "Editorial",
    shortTag: "標準",
    description:
      "仕様書の本文・明朝見出しと調和する端正なモダン表示（既定・公開ヘルプ標準）",
  },
  classic: {
    id: "classic",
    label: "Classic",
    shortTag: "従来表示",
    description: "従来の Mermaid 標準スタイルで図を描画",
  },
  blueprint: {
    id: "blueprint",
    label: "Blueprint",
    shortTag: "設計図",
    description:
      "方眼グリッド・種別タグ・直角配線によるエンジニア詳細設計向け表示",
  },
  soft: {
    id: "soft",
    label: "Soft Card",
    shortTag: "共有・提案",
    description:
      "柔らかい陰影と役割別カラーで外部共有やクライアント説明に映える表示",
  },
  warm_note: {
    id: "warm_note",
    label: "Warm Note",
    shortTag: "ノート調",
    description:
      "生成り紙面と落ち着いたインク調の配色で読みやすく温かみのある表示",
  },
} as const satisfies Record<DiagramStyle, DiagramStyleMeta>;
