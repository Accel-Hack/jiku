import type { BlockOf } from "@jiku-lang/jiku/document";
import { TimingChart } from "./timing";

export function EmbeddedDiagram({ block }: { block: BlockOf<"embedded_diagram"> }) {
  return <figure className="embedded-diagram" data-embedded-mode={block.mode}>
    <TimingChart block={block}/>
  </figure>;
}
