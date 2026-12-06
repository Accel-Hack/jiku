import {
  defaultDiagramStyle,
  type DiagramStyle,
} from "@jiku-lang/jiku/diagram-style";
import { createContext, useContext } from "react";

export const DiagramStyleContext =
  createContext<DiagramStyle>(defaultDiagramStyle);

export function useDiagramStyle(): DiagramStyle {
  return useContext(DiagramStyleContext);
}
