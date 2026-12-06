import { Button } from "@jiku-lang/jiku/ui";
import type { ReactNode } from "react";

export const scopedAnchorKinds = [
  "screen",
  "item",
  "runbook",
  "uc",
  "check",
] as const;

type ScopedAnchorKind = (typeof scopedAnchorKinds)[number];

export function scopedBlockPrefix(blockId: string, scope?: string): string {
  return scope ? `${scope}:${blockId}` : blockId;
}

export function scopedAnchorId(
  kind: Exclude<ScopedAnchorKind, "item">,
  blockId: string,
  itemId: string,
  scope?: string,
): string {
  return `${kind}:${scopedBlockPrefix(blockId, scope)}:${itemId}`;
}

export function scopedItemBlockId(blockId: string, scope?: string): string {
  return scope ? `item:${scope}:${blockId}` : blockId;
}

const ARROW_VIEWBOX_SIZE = 8;
const ARROW_MIDPOINT = 4;

export function ArrowMarker({ id, size }: { id: string; size: number }) {
  return (
    <marker
      id={id}
      viewBox={`0 0 ${ARROW_VIEWBOX_SIZE} ${ARROW_VIEWBOX_SIZE}`}
      refX={ARROW_VIEWBOX_SIZE}
      refY={ARROW_MIDPOINT}
      markerWidth={size}
      markerHeight={size}
      orient="auto"
    >
      <path
        d={`M0 0 L${ARROW_VIEWBOX_SIZE} ${ARROW_MIDPOINT} L0 ${ARROW_VIEWBOX_SIZE} Z`}
        fill="context-stroke"
      />
    </marker>
  );
}

export function CopyStatusRegion() {
  return (
    <span
      className="visually-hidden"
      role="status"
      aria-live="polite"
      data-copy-status=""
    />
  );
}

export function CopyCodeButton({ ariaLabel }: { ariaLabel: string }) {
  return (
    <Button
      icon="copy"
      type="button"
      className="copy-button"
      aria-label={ariaLabel}
      data-copy-code=""
      hidden
    >
      <span data-copy-label="">コピー</span>
    </Button>
  );
}

export function Undocumented() {
  return <span className="spec-undocumented">未記載</span>;
}

export function KeyValueTable({
  title,
  valueHeader,
  rows,
}: {
  title: string;
  valueHeader: string;
  rows: readonly { label: string; value: ReactNode }[];
}) {
  return (
    <div className="scroll">
      <table aria-label={title}>
        <thead>
          <tr>
            <th scope="col">項目</th>
            <th scope="col">{valueHeader}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ label, value }) => (
            <tr key={label}>
              <th scope="row" className="row-key">
                {label}
              </th>
              <td>{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
