import type { BlockOf } from "@jiku-lang/jiku/document";
import { DesignTable } from "../blocks/design-table";

type Timing = Extract<BlockOf<"embedded_diagram">, { mode: "timing" }>;

export function TimingChart({ block }: { block: Timing }) {
  const { signals, unit, step, intervals = [] } = block;
  const ticks = signals[0]!.wave.length;
  const left = 160, cell = 60, row = 46;
  const width = left + ticks * cell + 20;
  const height = 48 + row * signals.length + intervals.length * 42;
  const x = (t: number) => left + cell * t;
  const labelY = (lane: number) => 55 + row * lane;
  return <>
    <div className="embedded-scroll" tabIndex={0} aria-label={block.title}>
      <svg width={width} height={height} role="img" aria-label={block.title}>
        <text x={8} y={21}>時間 ({unit})</text>
        {Array.from({length: ticks + 1}, (_, t) => <g key={t}>
          <line className="grid-line" x1={x(t)} x2={x(t)} y1={29} y2={height - 12}/>
          <text x={x(t)} y={21} textAnchor="middle">{t * step}</text>
        </g>)}
        {signals.map((signal, i) => {
          let level = "0";
          const points: string[] = [];
          Array.from(signal.wave).forEach((symbol, t) => {
            if (symbol !== ".") level = symbol;
            const y = labelY(i) + (level === "1" ? -10 : 10);
            points.push(x(t) + "," + y, x(t + 1) + "," + y);
          });
          return <g key={signal.name}>
            <text x={8} y={labelY(i) + 4}><title>{signal.name}</title>{signal.name.slice(0, 14)}</text>
            <polyline className="wave" points={points.join(" ")}/>
          </g>;
        })}
        {intervals.map((i, n) => {
          const y = 48 + row * signals.length + n * 42;
          return <g key={n}>
            <path className="measure" d={`M ${x(i.from.at)} ${y - 5} v 10 m 0 -5 H ${x(i.to.at)} m 0 -5 v 10`}/>
            <text x={8} y={y + 18}>{i.name} · {(i.to.at - i.from.at) * step} {unit}</text>
          </g>;
        })}
      </svg>
    </div>
    {intervals.length > 0 && <DesignTable title="信号間の時間制約" columns={["区間", "始点 → 終点", "設計値", "許容範囲", "判定"]}
      rows={intervals.map(i => {
        const elapsed = (i.to.at - i.from.at) * step;
        const meets = elapsed >= (i.min ?? 0) && elapsed <= (i.max ?? Infinity);
        return [i.name, `${i.from.signal} @ ${i.from.at * step} → ${i.to.signal} @ ${i.to.at * step} ${unit}`,
          `${elapsed} ${unit}`, [i.min !== undefined && `${i.min} ${unit} 以上`, i.max !== undefined && `${i.max} ${unit} 以下`].filter(Boolean).join(" / "), meets ? "範囲内" : "範囲外"];
      })}/>}
  </>;
}
