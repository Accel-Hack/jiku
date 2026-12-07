import type { BlockOf } from "@jiku-lang/jiku/document";
import { TimingChart } from "./timing";

import { BitLayout } from "./bits";

import { ExecutionChart } from "./execution";

import { MemoryChart } from "./memory";

import { CommunicationGraph } from "./communication";

export function EmbeddedDiagram({ block }: { block: BlockOf<"embedded_diagram"> }) {
  return <figure className="embedded-diagram" data-embedded-mode={block.mode}>
    {block.mode === "bits" && <BitLayout block={block}/>}
    {block.mode === "execution" && <ExecutionChart block={block}/>}
    {block.mode === "memory" && <MemoryChart block={block}/>}
    {block.mode === "communication" && <CommunicationGraph block={block}/>}
    {block.mode === "timing" && <TimingChart block={block}/>}
  </figure>;
}
