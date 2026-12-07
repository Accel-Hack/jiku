import type { BlockOf } from "@jiku-lang/jiku/document";
import { DesignTable } from "../blocks/design-table";

type Memory = Extract<BlockOf<"embedded_diagram">, {mode: "memory"}>;
const hex = (n: number) => "0x" + n.toString(16).toUpperCase().padStart(8, "0");

export function MemoryChart({block}: {block: Memory}) {
  const start = Number(block.base_address);
  const regions = [...block.regions].sort((a,b) => Number(a.start) - Number(b.start));
  const free = block.size - regions.reduce((used, r) => used + r.size, 0);
  return <>
    <div className="embedded-scroll" tabIndex={0} aria-label={block.title}>
      <svg width={720} height={86} role="img" aria-label={block.title}>
        <text x={10} y={21}>{hex(start)}</text>
        <text x={710} y={21} textAnchor="end">{hex(start + block.size - 1)}</text>
        <rect className="bit-empty" x={10} y={30} width={700} height={42}/>
        {regions.map((r,i) => {
          const x = 10 + 700 * (Number(r.start) - start) / block.size;
          const width = 700 * r.size / block.size;
          const label = width >= r.name.length*14 + 12 ? r.name : String(i+1);
          return <g key={r.name}>
            <title>{`${r.name} · ${hex(Number(r.start))}–${hex(Number(r.start)+r.size-1)}`}</title>
            <rect className={r.update === "replace" ? "execution-running" : "bit-field"} x={x} y={30} width={width} height={42}/>
            {width >= label.length * 8 + 6 && <text x={x+width/2} y={56} textAnchor="middle">{label}</text>}
          </g>;
        })}
      </svg>
    </div>
    <figcaption>容量 {block.size.toLocaleString("ja-JP")} B · 未割り当て {free.toLocaleString("ja-JP")} B</figcaption>
    <DesignTable title={block.title} columns={["領域", "開始", "終端（含む）", "サイズ", "更新時", "用途"]}
      rows={regions.map((r,i) => [`${i+1}. ${r.name}`, hex(Number(r.start)), hex(Number(r.start)+r.size-1),
        r.size.toLocaleString("ja-JP")+" B", r.update === "preserve" ? "保持" : r.update === "replace" ? "書き換え" : undefined, r.description])}/>
  </>;
}
