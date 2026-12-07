import type { BlockOf } from "@jiku-lang/jiku/document";
import { DesignTable } from "../blocks/design-table";

type Execution = Extract<BlockOf<"embedded_diagram">, {mode: "execution"}>;
const states = { running: "実行", ready: "実行可能", blocked: "待ち" } as const;

export function ExecutionChart({block}: {block: Execution}) {
  const { lanes, unit } = block;
  const horizon = Math.max(...lanes.map(l => Math.max(l.spans.at(-1)!.end, l.deadline ?? 0)));
  const x = (t: number) => 170 + 540 * t / horizon;
  return <>
    <div className="embedded-scroll" tabIndex={0} aria-label={block.title}>
      <svg role="img" aria-label={block.title} width={750} height={52 + lanes.length * 54}>
        <text x={8} y={21}>単一コア ({unit})</text>
        {Array.from({length: 5}, (_, i) => <g key={i}>
          <text x={x(i*horizon/4)} y={21} textAnchor="middle">{i*horizon/4}</text>
          <line className="grid-line" x1={x(i*horizon/4)} x2={x(i*horizon/4)} y1={28} y2={46+lanes.length*54}/>
        </g>)}
        {lanes.map((lane, i) => {
          const y = 43 + i*54;
          return <g key={lane.name}>
            <text x={8} y={y+18}><title>{lane.name}</title>{lane.name.slice(0,13)}</text>
            {lane.spans.map(s => <g key={s.start}>
              <title>{`${states[s.state]} · ${s.start}–${s.end} ${unit}`}</title>
              <rect className={"execution-"+s.state} x={x(s.start)} y={y} width={x(s.end)-x(s.start)} height={25}/>
              {x(s.end)-x(s.start) >= 60 && <text x={(x(s.start)+x(s.end))/2} y={y+17} textAnchor="middle">{states[s.state]}</text>}
            </g>)}
            {lane.deadline !== undefined && <g><title>{`締切 ${lane.deadline} ${unit}`}</title>
              <path className="deadline" d={`M${x(lane.deadline)} ${y-7}v40`}/>
            </g>}
          </g>;
        })}
      </svg>
    </div>
    <DesignTable title="起動ごとの実行区間と締切" columns={["起動", "種別", "区間 ("+unit+")", "完了", "締切", "判定"]}
      rows={lanes.map(l => {
        const end = l.spans.at(-1)!.end;
        return [l.name, l.kind === "isr" ? "割り込み" : "タスク",
          l.spans.map(s => `${s.start}–${s.end} ${states[s.state]}`).join(" / "),
          `${end} ${unit}`, l.deadline !== undefined && `${l.deadline} ${unit}`,
          l.deadline === undefined ? "対象外" : end <= l.deadline ? "締切内" : "締切超過"];
      })}/>
  </>;
}
