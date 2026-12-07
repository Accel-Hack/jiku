import type { BlockOf } from "@jiku-lang/jiku/document";
import { DesignTable } from "../blocks/design-table";

type Bits = Extract<BlockOf<"embedded_diagram">, { mode: "bits" }>;

export function BitLayout({block}: {block: Bits}) {
  const columns = Math.min(16, block.width);
  const height = Math.ceil(block.width / columns) * 64 + 8;
  const cell = 42;
  return <>
    <div className="embedded-scroll" tabIndex={0} aria-label={block.title}>
      <svg role="img" aria-label={block.title} width={columns * cell + 8} height={height}>
        {Array.from({length: Math.ceil(block.width / columns)}, (_, row) => {
          const high = block.width - 1 - row * columns;
          const low = Math.max(0, high - columns + 1);
          const y = row * 64 + 4;
          return <g key={row}>
            {Array.from({length: high - low + 1}, (_, col) => <g key={col}>
              <text x={4 + cell * (col + 0.5)} y={y + 13} textAnchor="middle">{high - col}</text>
              <rect x={4 + cell * col} y={y + 20} width={cell} height={30} className="bit-empty"/>
            </g>)}
            {block.fields.filter(f => f.lsb <= high && f.msb >= low).map((f) => {
              const x = 4 + (high - Math.min(high, f.msb)) * cell;
              const width = (Math.min(high, f.msb) - Math.max(low, f.lsb) + 1) * cell;
              const limit = Math.max(1, Math.floor((width - 8) / 13));
              return <g key={f.name}><title>{`${f.name} [${f.msb}:${f.lsb}]`}</title>
                <rect x={x} y={y+20} width={width} height={30} className="bit-field"/>
                <text x={x+width/2} y={y+40} textAnchor="middle">{f.name.length > limit ? f.name.slice(0,limit-1)+"…" : f.name}</text>
              </g>;
            })}
          </g>;
        })}
      </svg>
    </div>
    <figcaption>{block.width} bit{block.byte_order && (block.byte_order === "big" ? " · ビッグエンディアン" : " · リトルエンディアン")}</figcaption>
    <DesignTable title={block.title} columns={["フィールド", "ビット", ...(block.kind === "register" ? ["アクセス", "リセット値"] : ["CRC対象（送信順）"]), "説明"]}
      rows={[...block.fields].sort((a,b) => b.msb - a.msb).map(f => [f.name, `[${f.msb}:${f.lsb}]`,
        ...(block.kind === "register" ? [f.access, f.reset] : [f.covers && `byte ${f.covers.first_byte}–${f.covers.last_byte}`]), f.description])}/>
  </>;
}
