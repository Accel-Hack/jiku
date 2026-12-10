import { Graph, layout, type Point } from "@dagrejs/dagre";
import { useId, useMemo } from "react";
import type { BlockOf } from "@jiku-lang/jiku/document";
import { DesignTable } from "../blocks/design-table";
import { ArrowMarker } from "../blocks/block-primitives";

type Communication = Extract<BlockOf<"embedded_diagram">, {mode: "communication"}>;
const kinds = { queue: "キュー", shared_buffer: "共有バッファ", notification: "通知", task: "タスク", isr: "割り込み" };
const policies = {drop_newest: "新着を破棄", drop_oldest: "最古を破棄", block: "空きを待つ"};

export function CommunicationGraph({block}: {block: Communication}) {
  const arrow = useId();
  const { graph, nodes } = useMemo(() => {
    const nextGraph = new Graph().setGraph({ rankdir:"LR", marginx:16, marginy:16, ranksep:50, nodesep:18 });
    nextGraph.setDefaultEdgeLabel(() => ({}));
    const nextNodes = [
      ...block.actors.map((actor,i) => ({...actor, id:"actor"+i})),
      ...block.channels.map((channel,i) => ({...channel, id:"channel"+i})),
    ];
    const actorIds = new Map(block.actors.map((a,i) => [a.name, "actor"+i]));
    for (const n of nextNodes) nextGraph.setNode(n.id, {width: Math.min(300, Math.max(116, n.name.length*14+20)), height: 55});
    for (const [i,c] of block.channels.entries()) {
      for (const writer of c.writers) nextGraph.setEdge(actorIds.get(writer)!, "channel"+i);
      for (const reader of c.readers) nextGraph.setEdge("channel"+i, actorIds.get(reader)!);
    }
    layout(nextGraph);
    return { graph: nextGraph, nodes: nextNodes };
  }, [block]);
  return <>
    <div className="embedded-scroll" tabIndex={0} aria-label={block.title}>
      <svg width={graph.graph().width} height={graph.graph().height} role="img" aria-label={block.title}>
        <defs><ArrowMarker id={arrow} size={6}/></defs>
        {graph.edges().map(e => <polyline key={e.v+":"+e.w} className="measure" markerEnd={`url(#${arrow})`}
          points={graph.edge(e).points.map((p: Point) => p.x+","+p.y).join(" ")}/>)}
        {nodes.map(n => {
          const box = graph.node(n.id);
          return <g key={n.id}><title>{n.name}</title>
            <rect x={box.x-box.width/2} y={box.y-box.height/2} width={box.width} height={box.height}
              rx={n.kind === "task" || n.kind === "isr" ? 6 : 18} className="bit-field"/>
            <text x={box.x} y={box.y-3} textAnchor="middle">{n.name.length > 19 ? n.name.slice(0,18)+"…" : n.name}</text>
            <text x={box.x} y={box.y+16} textAnchor="middle">{kinds[n.kind]}</text>
          </g>;
        })}
      </svg>
    </div>
    <DesignTable title={block.title} columns={["通信路", "書き手", "読み手", "データ", "容量・扱い"]}
      rows={block.channels.map(c => [c.name, c.writers.join("、"), c.readers.join("、"), c.payload,
        c.kind === "queue" ? `${c.capacity} 件 · 満杯時は${policies[c.on_full]}` :
        c.kind === "shared_buffer" ? c.synchronization : kinds.notification])}/>
  </>;
}
