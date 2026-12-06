import type { BlockOf } from "@jiku-lang/jiku/document";
import { parseSpecReference } from "@jiku-lang/jiku/spec-link";
import {
  escapeXml,
  measureTextWidth,
  round,
} from "./diagram-renderer/svg-primitives";

type JobFlow = BlockOf<"job_flow">;
type ArchitectureEnv = Extract<
  BlockOf<"architecture">,
  { mode: "environments" }
>["environments"][number];
type RecordLayout = BlockOf<"record_layout">;
type DataMapping = Extract<BlockOf<"data_flow">, { mode: "mapping" }>;
type Requirements = BlockOf<"requirements">;

export type JobSimNodeState = {
  status: "ran" | "skipped";
  exit?: string;
};

export type JobSimGateState = {
  fired: boolean;
  satisfiedCount: number;
  totalCount: number;
};

export type JobFlowEvaluation = {
  jobStates: Record<string, JobSimNodeState>;
  gateStates: Record<string, JobSimGateState>;
};

export function evaluateJobFlow(
  block: JobFlow,
  exitOverrides: Readonly<Record<string, string>> = {},
): JobFlowEvaluation {
  const triggers = block.triggers ?? [];
  const triggeredTargets = new Set(triggers.map((t) => t.target));
  const jobStates: Record<string, JobSimNodeState> = {};
  const gateStates: Record<string, JobSimGateState> = {};

  for (const job of block.jobs) {
    if (!triggeredTargets.has(job.id)) {
      jobStates[job.id] = {
        status: "ran",
        exit: exitOverrides[job.id] ?? "success",
      };
    } else {
      jobStates[job.id] = { status: "skipped" };
    }
  }

  for (let pass = 0; pass <= block.jobs.length; pass++) {
    let changed = false;
    triggers.forEach((trigger, idx) => {
      let satisfied = 0;
      for (const cond of trigger.after) {
        const up = jobStates[cond.job];
        if (up?.status === "ran" && up.exit === cond.exit) {
          satisfied++;
        }
      }
      const fired =
        trigger.match === "all"
          ? satisfied === trigger.after.length
          : satisfied > 0;
      const gateId = `gate_${idx}`;
      gateStates[gateId] = {
        fired,
        satisfiedCount: satisfied,
        totalCount: trigger.after.length,
      };
      const nextState: JobSimNodeState = fired
        ? { status: "ran", exit: exitOverrides[trigger.target] ?? "success" }
        : { status: "skipped" };
      const prev = jobStates[trigger.target];
      if (
        !prev ||
        prev.status !== nextState.status ||
        prev.exit !== nextState.exit
      ) {
        jobStates[trigger.target] = nextState;
        changed = true;
      }
    });
    if (!changed) break;
  }

  return { jobStates, gateStates };
}

export type DeploymentNodeDiffKind = "same" | "added" | "scaled" | "moved";

export type DeploymentDiffResult = {
  baseName: string;
  targetName: string;
  nodeDiffs: Record<
    string,
    {
      kind: DeploymentNodeDiffKind;
      detail?: string;
    }
  >;
  removedNodes: { id: string; label: string }[];
  connectionDiffs: Record<string, "same" | "added" | "changed">;
  removedConnections: string[];
};

export function computeDeploymentDiff(
  baseEnv: ArchitectureEnv,
  targetEnv: ArchitectureEnv,
): DeploymentDiffResult {
  const baseNodes = new Map(baseEnv.nodes.map((n) => [n.id, n]));
  const targetIds = new Set(targetEnv.nodes.map((n) => n.id));
  const nodeDiffs: DeploymentDiffResult["nodeDiffs"] = {};

  for (const n of targetEnv.nodes) {
    const prev = baseNodes.get(n.id);
    if (!prev) {
      nodeDiffs[n.id] = { kind: "added", detail: `${baseEnv.title}に無し` };
    } else if (
      (prev.instances ?? 1) !== (n.instances ?? 1) ||
      (prev.spec ?? "") !== (n.spec ?? "")
    ) {
      const parts: string[] = [];
      if ((prev.instances ?? 1) !== (n.instances ?? 1)) {
        parts.push(`×${prev.instances ?? 1} → ×${n.instances ?? 1}`);
      }
      if ((prev.spec ?? "") !== (n.spec ?? "")) {
        parts.push(`${prev.spec ?? "未指定"} → ${n.spec ?? "未指定"}`);
      }
      nodeDiffs[n.id] = {
        kind: "scaled",
        detail: parts.join(" / "),
      };
    } else if (
      (prev.parent ?? "") !== (n.parent ?? "") ||
      (prev.zone ?? "") !== (n.zone ?? "") ||
      (prev.service ?? "") !== (n.service ?? "")
    ) {
      const parts: string[] = [];
      if ((prev.parent ?? "") !== (n.parent ?? "")) parts.push("配置先変更");
      if ((prev.zone ?? "") !== (n.zone ?? "")) {
        parts.push(`ゾーン: ${prev.zone ?? "—"} → ${n.zone ?? "—"}`);
      }
      if ((prev.service ?? "") !== (n.service ?? "")) {
        parts.push(`サービス: ${prev.service ?? "—"} → ${n.service ?? "—"}`);
      }
      nodeDiffs[n.id] = { kind: "moved", detail: parts.join(" / ") };
    } else {
      nodeDiffs[n.id] = { kind: "same" };
    }
  }

  const removedNodes = baseEnv.nodes
    .filter((n) => !targetIds.has(n.id))
    .map((n) => ({ id: n.id, label: n.title }));

  const connKey = (c: { from: string; to: string }) => `${c.from}->${c.to}`;
  const baseConns = new Map(baseEnv.connections.map((c) => [connKey(c), c]));
  const targetConnKeys = new Set(targetEnv.connections.map(connKey));
  const connectionDiffs: DeploymentDiffResult["connectionDiffs"] = {};

  targetEnv.connections.forEach((c, idx) => {
    const prev = baseConns.get(connKey(c));
    if (!prev) {
      connectionDiffs[String(idx)] = "added";
    } else if (
      prev.protocol !== c.protocol ||
      (prev.port ?? "") !== (c.port ?? "") ||
      (prev.transport ?? "sync") !== (c.transport ?? "sync")
    ) {
      connectionDiffs[String(idx)] = "changed";
    } else {
      connectionDiffs[String(idx)] = "same";
    }
  });

  const removedConnections = baseEnv.connections
    .filter((c) => !targetConnKeys.has(connKey(c)))
    .map((c) => `${c.from} → ${c.to} (${c.protocol})`);

  return {
    baseName: baseEnv.title,
    targetName: targetEnv.title,
    nodeDiffs,
    removedNodes,
    connectionDiffs,
    removedConnections,
  };
}

export type RecordSliceSegment = {
  kind: "field" | "gap";
  fieldName?: string;
  fieldType?: string;
  description?: string;
  start: number;
  end: number;
  length: number;
  text: string;
  colorIndex: number;
};

function parseDelimitedLine(
  line: string,
  delimiter: string,
  quote?: string,
): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;
  let i = 0;
  while (i < line.length) {
    if (quote && line.startsWith(quote, i)) {
      if (inQuotes && line.startsWith(quote, i + quote.length)) {
        current += quote;
        i += quote.length * 2;
      } else {
        inQuotes = !inQuotes;
        i += quote.length;
      }
      continue;
    }
    if (!inQuotes && line.startsWith(delimiter, i)) {
      fields.push(current);
      current = "";
      i += delimiter.length;
      continue;
    }
    current += line[i]!;
    i++;
  }
  fields.push(current);
  return fields;
}

export function sliceRecordSample(block: RecordLayout): RecordSliceSegment[] {
  if (!block.sample) return [];
  const firstLine =
    block.sample.split(/\r?\n/).find((line) => line.length > 0) ?? "";
  if (!firstLine) return [];

  if (block.format === "delimited") {
    const tokens = parseDelimitedLine(
      firstLine,
      block.delimiter ?? ",",
      block.quote,
    );
    return block.fields.map((field, idx) => {
      const value = tokens[idx] ?? "";
      return {
        kind: "field",
        fieldName: field.name,
        fieldType: field.type,
        description: field.description,
        start: idx + 1,
        end: idx + 1,
        length: value.length,
        text: value,
        colorIndex: idx % 6,
      };
    });
  }

  // Fixed-length slicing (1-based start & length in characters or UTF-8 bytes)
  const sorted = [...block.fields].sort(
    (a, b) => (a.start ?? 0) - (b.start ?? 0),
  );
  const chars = Array.from(firstLine);
  const encoder = new TextEncoder();
  const unitOffsets: { char: string; startUnit: number; endUnit: number }[] =
    [];
  let cursor = 1;
  for (const ch of chars) {
    const span = block.unit === "bytes" ? encoder.encode(ch).length : 1;
    unitOffsets.push({
      char: ch,
      startUnit: cursor,
      endUnit: cursor + span - 1,
    });
    cursor += span;
  }
  const totalUnits = cursor - 1;

  const extractSlice = (start: number, end: number) =>
    unitOffsets
      .filter((u) => u.endUnit >= start && u.startUnit <= end)
      .map((u) => u.char)
      .join("");

  const segments: RecordSliceSegment[] = [];
  let pos = 1;
  sorted.forEach((field, idx) => {
    const start = field.start ?? pos;
    const len = field.length ?? 0;
    const end = start + len - 1;
    if (start > pos) {
      segments.push({
        kind: "gap",
        start: pos,
        end: start - 1,
        length: start - pos,
        text: extractSlice(pos, start - 1),
        colorIndex: -1,
      });
    }
    segments.push({
      kind: "field",
      fieldName: field.name,
      fieldType: field.type,
      description: field.description,
      start,
      end,
      length: len,
      text: extractSlice(start, end),
      colorIndex: idx % 6,
    });
    pos = end + 1;
  });
  if (pos <= totalUnits) {
    segments.push({
      kind: "gap",
      start: pos,
      end: totalUnits,
      length: totalUnits - pos + 1,
      text: extractSlice(pos, totalUnits),
      colorIndex: -1,
    });
  }
  return segments;
}

export function truncateSvgLabel(
  text: string,
  maxWidthPx: number,
  fontSize = 12,
  bold = false,
): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const effectiveFontSize = bold ? fontSize * 1.18 : fontSize;
  if (measureTextWidth(clean, effectiveFontSize) <= maxWidthPx) return clean;
  const ellipsis = "…";
  const ellipsisW = measureTextWidth(ellipsis, effectiveFontSize);
  let out = "";
  for (const ch of Array.from(clean)) {
    if (measureTextWidth(out + ch, effectiveFontSize) + ellipsisW > maxWidthPx)
      break;
    out += ch;
  }
  return (out || clean.slice(0, 1)) + ellipsis;
}

export function buildMappingFlowSvg(block: DataMapping): string {
  const uniqueSources: string[] = [];
  const sourceIndex = new Map<string, number>();
  for (const m of block.mappings) {
    for (const s of m.sources) {
      if (!sourceIndex.has(s)) {
        sourceIndex.set(s, uniqueSources.length);
        uniqueSources.push(s);
      }
    }
  }
  const targets = block.mappings.map((m) => m.target);

  const COL_W = 216;
  const LEFT_X = 16;
  const MID_X = 380;
  const RIGHT_X = 544;
  const TOTAL_W = RIGHT_X + COL_W + 16; // 776
  const HEADER_H = 34;
  const ROW_H = 56;
  const CARD_H = 38;
  const rowsCount = Math.max(uniqueSources.length, targets.length, 1);
  const totalH = HEADER_H + rowsCount * ROW_H + 20;

  const sourceCenterY = (idx: number) => HEADER_H + idx * ROW_H + ROW_H / 2;
  const targetCenterY = (idx: number) => HEADER_H + idx * ROW_H + ROW_H / 2;

  const curves: string[] = [];
  const pills: string[] = [];
  const leftCards: string[] = [];
  const rightCards: string[] = [];

  uniqueSources.forEach((src, sIdx) => {
    const cy = sourceCenterY(sIdx);
    const y = cy - CARD_H / 2;
    const rowIndices = block.mappings
      .map((m, rIdx) => (m.sources.includes(src) ? String(rIdx) : null))
      .filter(Boolean)
      .join(",");
    const label = truncateSvgLabel(src, COL_W - 24, 12, true);
    leftCards.push(
      `<g class="mapping-node mapping-source" data-mapping-rows="${escapeXml(rowIndices)}">` +
        `<title>${escapeXml(src)}</title>` +
        `<rect x="${LEFT_X}" y="${round(y)}" width="${COL_W}" height="${CARD_H}" rx="7" />` +
        `<text x="${LEFT_X + 12}" y="${round(cy + 4)}" font-size="12" font-weight="600">${escapeXml(label)}</text>` +
        `</g>`,
    );
  });

  block.mappings.forEach((m, rIdx) => {
    const ty = targetCenterY(rIdx);
    const y = ty - CARD_H / 2;
    const targetLabel = truncateSvgLabel(m.target, COL_W - 24, 12, true);
    rightCards.push(
      `<g class="mapping-node mapping-target" data-mapping-row="${rIdx}">` +
        `<title>${escapeXml(`${m.target} — ${m.transform}`)}</title>` +
        `<rect x="${RIGHT_X}" y="${round(y)}" width="${COL_W}" height="${CARD_H}" rx="7" />` +
        `<text x="${RIGHT_X + 12}" y="${round(ty + 4)}" font-size="12" font-weight="600">${escapeXml(targetLabel)}</text>` +
        `</g>`,
    );

    for (const s of m.sources) {
      const sIdx = sourceIndex.get(s) ?? 0;
      const sy = sourceCenterY(sIdx);
      const sx = LEFT_X + COL_W;
      const tx = RIGHT_X;
      const c1x = sx + 104;
      const c2x = tx - 104;
      curves.push(
        `<path class="mapping-curve" data-mapping-row="${rIdx}" d="M ${sx} ${round(sy)} C ${c1x} ${round(sy)}, ${c2x} ${round(ty)}, ${tx} ${round(ty)}" />`,
      );
    }

    // Place each transform pill cleanly on its target's own horizontal lane so pills NEVER overlap!
    const pillText = truncateSvgLabel(m.transform, 196, 11);
    const pillW = Math.min(
      216,
      Math.max(76, measureTextWidth(pillText, 11) + 20),
    );
    const pillH = 24;
    pills.push(
      `<g class="mapping-pill" data-mapping-row="${rIdx}">` +
        `<title>${escapeXml(m.transform)}</title>` +
        `<rect x="${round(MID_X - pillW / 2)}" y="${round(ty - pillH / 2)}" width="${round(pillW)}" height="${pillH}" rx="12" />` +
        `<text x="${MID_X}" y="${round(ty + 4)}" text-anchor="middle" font-size="11">${escapeXml(pillText)}</text>` +
        `</g>`,
    );
  });

  return (
    `<svg class="mapping-flow-svg" viewBox="0 0 ${TOTAL_W} ${totalH}" width="${TOTAL_W}" height="${totalH}" role="img" aria-label="${escapeXml(block.title)}（変換フロー図）">` +
    `<g class="mapping-headers">` +
    `<text x="${LEFT_X}" y="20" font-size="11" font-weight="700">変換元 (${uniqueSources.length})</text>` +
    `<text x="${MID_X}" y="20" text-anchor="middle" font-size="11" font-weight="700">変換規則</text>` +
    `<text x="${RIGHT_X}" y="20" font-size="11" font-weight="700">変換先 (${targets.length})</text>` +
    `</g>` +
    `<g class="mapping-curves">${curves.join("")}</g>` +
    `<g class="mapping-nodes">${leftCards.join("")}${rightCards.join("")}</g>` +
    `<g class="mapping-pills">${pills.join("")}</g>` +
    `</svg>`
  );
}

function shortRefLabel(ref: string): string {
  const parsed = parseSpecReference(ref);
  if (parsed) {
    return parsed.anchor ? `${parsed.key}#${parsed.anchor}` : parsed.key;
  }
  return ref;
}

export function buildRequirementsRibbonSvg(block: Requirements): string {
  const uniqueDesigns: string[] = [];
  const designIdx = new Map<string, number>();
  const uniqueTests: string[] = [];
  const testIdx = new Map<string, number>();

  for (const item of block.items) {
    for (const d of item.design_refs ?? []) {
      if (!designIdx.has(d)) {
        designIdx.set(d, uniqueDesigns.length);
        uniqueDesigns.push(d);
      }
    }
    for (const t of item.test_refs ?? []) {
      if (!testIdx.has(t)) {
        testIdx.set(t, uniqueTests.length);
        uniqueTests.push(t);
      }
    }
  }
  const hasUnallocated = block.items.some((i) => !i.test_refs?.length);
  const unallocatedTestIndex = uniqueTests.length;

  const COL1_X = 16;
  const COL1_W = 224;
  const COL2_X = 312;
  const COL2_W = 200;
  const COL3_X = 584;
  const COL3_W = 200;
  const TOTAL_W = COL3_X + COL3_W + 16; // 800
  const HEADER_H = 34;
  const ROW_H = 58;
  const CARD_H = 42;

  const testSlotCount = uniqueTests.length + (hasUnallocated ? 1 : 0);
  const maxSlots = Math.max(
    block.items.length,
    uniqueDesigns.length,
    testSlotCount,
    1,
  );
  const totalH = HEADER_H + maxSlots * ROW_H + 20;
  const slotY = (idx: number) => HEADER_H + idx * ROW_H + ROW_H / 2;

  const ribbons: string[] = [];
  const reqCards: string[] = [];
  const designCards: string[] = [];
  const testCards: string[] = [];

  block.items.forEach((item, rIdx) => {
    const ry = slotY(rIdx);
    const missingTest = !item.test_refs?.length;
    const goalShort = truncateSvgLabel(item.goal, COL1_W - 22, 11);
    const idShort = truncateSvgLabel(item.id, COL1_W - 22, 11, true);
    reqCards.push(
      `<g class="trace-node trace-req${missingTest ? " is-unallocated" : ""}" data-trace-req="${escapeXml(item.id)}" data-unallocated="${missingTest ? "true" : "false"}">` +
        `<title>${escapeXml(`${item.id}: ${item.goal}`)}</title>` +
        `<rect x="${COL1_X}" y="${round(ry - CARD_H / 2)}" width="${COL1_W}" height="${CARD_H}" rx="7" />` +
        `<text x="${COL1_X + 10}" y="${round(ry - 4)}" font-size="11" font-weight="700">${escapeXml(idShort)}</text>` +
        `<text x="${COL1_X + 10}" y="${round(ry + 12)}" font-size="11" class="trace-sub">${escapeXml(goalShort)}</text>` +
        `</g>`,
    );

    const dRefs = item.design_refs ?? [];
    const tRefs = item.test_refs ?? [];

    if (dRefs.length > 0) {
      for (const d of dRefs) {
        const dSlot = designIdx.get(d) ?? 0;
        const dy = slotY(dSlot);
        const sx = COL1_X + COL1_W;
        const tx = COL2_X;
        ribbons.push(
          `<path class="trace-ribbon trace-ribbon-design" data-trace-req="${escapeXml(item.id)}" d="M ${sx} ${round(ry)} C ${sx + 34} ${round(ry)}, ${tx - 34} ${round(dy)}, ${tx} ${round(dy)}" />`,
        );
        if (tRefs.length > 0) {
          for (const t of tRefs) {
            const tSlot = testIdx.get(t) ?? 0;
            const ty = slotY(tSlot);
            const sx2 = COL2_X + COL2_W;
            const tx2 = COL3_X;
            ribbons.push(
              `<path class="trace-ribbon trace-ribbon-test" data-trace-req="${escapeXml(item.id)}" d="M ${sx2} ${round(dy)} C ${sx2 + 34} ${round(dy)}, ${tx2 - 34} ${round(ty)}, ${tx2} ${round(ty)}" />`,
            );
          }
        } else {
          const ty = slotY(unallocatedTestIndex);
          const sx2 = COL2_X + COL2_W;
          const tx2 = COL3_X;
          ribbons.push(
            `<path class="trace-ribbon trace-ribbon-missing" data-trace-req="${escapeXml(item.id)}" d="M ${sx2} ${round(dy)} C ${sx2 + 34} ${round(dy)}, ${tx2 - 34} ${round(ty)}, ${tx2} ${round(ty)}" />`,
          );
        }
      }
    } else if (tRefs.length > 0) {
      for (const t of tRefs) {
        const tSlot = testIdx.get(t) ?? 0;
        const ty = slotY(tSlot);
        const sx = COL1_X + COL1_W;
        const tx = COL3_X;
        ribbons.push(
          `<path class="trace-ribbon trace-ribbon-test" data-trace-req="${escapeXml(item.id)}" d="M ${sx} ${round(ry)} C ${sx + 140} ${round(ry)}, ${tx - 140} ${round(ty)}, ${tx} ${round(ty)}" />`,
        );
      }
    } else {
      const ty = slotY(unallocatedTestIndex);
      const sx = COL1_X + COL1_W;
      const tx = COL3_X;
      ribbons.push(
        `<path class="trace-ribbon trace-ribbon-missing" data-trace-req="${escapeXml(item.id)}" d="M ${sx} ${round(ry)} C ${sx + 140} ${round(ry)}, ${tx - 140} ${round(ty)}, ${tx} ${round(ty)}" />`,
      );
    }
  });

  uniqueDesigns.forEach((d, dSlot) => {
    const dy = slotY(dSlot);
    const reqIds = block.items
      .filter((i) => i.design_refs?.includes(d))
      .map((i) => i.id)
      .join(",");
    const label = truncateSvgLabel(shortRefLabel(d), COL2_W - 22, 11, true);
    designCards.push(
      `<g class="trace-node trace-design" data-trace-reqs="${escapeXml(reqIds)}">` +
        `<title>${escapeXml(d)}</title>` +
        `<rect x="${COL2_X}" y="${round(dy - CARD_H / 2)}" width="${COL2_W}" height="${CARD_H}" rx="7" />` +
        `<text x="${COL2_X + 10}" y="${round(dy + 4)}" font-size="11" font-weight="600">${escapeXml(label)}</text>` +
        `</g>`,
    );
  });

  uniqueTests.forEach((t, tSlot) => {
    const ty = slotY(tSlot);
    const reqIds = block.items
      .filter((i) => i.test_refs?.includes(t))
      .map((i) => i.id)
      .join(",");
    const label = truncateSvgLabel(shortRefLabel(t), COL3_W - 22, 11, true);
    testCards.push(
      `<g class="trace-node trace-test" data-trace-reqs="${escapeXml(reqIds)}">` +
        `<title>${escapeXml(t)}</title>` +
        `<rect x="${COL3_X}" y="${round(ty - CARD_H / 2)}" width="${COL3_W}" height="${CARD_H}" rx="7" />` +
        `<text x="${COL3_X + 10}" y="${round(ty + 4)}" font-size="11" font-weight="600">${escapeXml(label)}</text>` +
        `</g>`,
    );
  });

  if (hasUnallocated) {
    const ty = slotY(unallocatedTestIndex);
    const missingIds = block.items
      .filter((i) => !i.test_refs?.length)
      .map((i) => i.id);
    testCards.push(
      `<g class="trace-node trace-unallocated" data-trace-reqs="${escapeXml(missingIds.join(","))}">` +
        `<title>検証先が未割当の要件: ${escapeXml(missingIds.join(", "))}</title>` +
        `<rect x="${COL3_X}" y="${round(ty - CARD_H / 2)}" width="${COL3_W}" height="${CARD_H}" rx="7" stroke-dasharray="5 3" />` +
        `<text x="${COL3_X + 10}" y="${round(ty + 4)}" font-size="11" font-weight="700">⚠ 未割当（${missingIds.length}件）</text>` +
        `</g>`,
    );
  }

  return (
    `<svg class="trace-ribbon-svg" viewBox="0 0 ${TOTAL_W} ${totalH}" width="${TOTAL_W}" height="${totalH}" role="img" aria-label="${escapeXml(block.title)}（トレースリボン図）">` +
    `<g class="trace-headers">` +
    `<text x="${COL1_X}" y="20" font-size="11" font-weight="700">1. 要件 (${block.items.length})</text>` +
    `<text x="${COL2_X}" y="20" font-size="11" font-weight="700">2. 設計先 (${uniqueDesigns.length})</text>` +
    `<text x="${COL3_X}" y="20" font-size="11" font-weight="700">3. 検証先 (${uniqueTests.length})</text>` +
    `</g>` +
    `<g class="trace-ribbons">${ribbons.join("")}</g>` +
    `<g class="trace-nodes">${reqCards.join("")}${designCards.join("")}${testCards.join("")}</g>` +
    `</svg>`
  );
}
