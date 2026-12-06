// biome-ignore-all lint/suspicious/noArrayIndexKey: Read-only rows and cells retain document order.
import type { ReactNode } from "react";

const WIDE_TABLE_MIN_COLUMNS = 5;
const STANDARD_TABLE_MIN_COLUMNS = 3;

function resolveTableLayout(
  columnCount: number,
  matrix: boolean,
): "matrix" | "wide" | "standard" | "pair" {
  if (matrix) return "matrix";
  if (columnCount >= WIDE_TABLE_MIN_COLUMNS) return "wide";
  if (columnCount >= STANDARD_TABLE_MIN_COLUMNS) return "standard";
  return "pair";
}

export function DesignTable({
  title,
  columns,
  columnKeys,
  rows,
  rowIds,
  rowDataAttrs,
  matrix = false,
}: {
  title: string;
  columns: string[];
  columnKeys?: (string | undefined)[];
  rows: ReactNode[][];
  matrix?: boolean;
  rowIds?: (string | undefined)[];
  rowDataAttrs?: (Readonly<Record<string, string | undefined>> | undefined)[];
}) {
  return (
    <div
      className="scroll design-table"
      data-layout={resolveTableLayout(columns.length, matrix)}
    >
      <table aria-label={title}>
        <thead>
          <tr>
            {columns.map((c, i) => (
              <th scope="col" key={i}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} id={rowIds?.[i]} {...rowDataAttrs?.[i]}>
              {row.map((cell, j) => {
                if (j === 0) {
                  return (
                    <th key={j} scope="row" data-label={columns[j]}>
                      {cell}
                    </th>
                  );
                }
                const isEmpty =
                  cell == null ||
                  cell === false ||
                  (typeof cell === "string" && cell.trim() === "");
                return (
                  <td
                    key={j}
                    data-label={columns[j]}
                    data-col-key={columnKeys?.[j]}
                    data-empty={isEmpty ? "true" : undefined}
                  >
                    <div className="design-cell-value">
                      {isEmpty ? "—" : cell}
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
