import { describe, expect, test } from "bun:test";
import type { BlockOf, SpecDocument } from "@jiku-lang/jiku/document";
import {
  buildBatchTimelineSvg,
  buildDataFlowSteps,
  buildDataFlowSvg,
  buildEventTopologySvg,
  computeStagePayloadDiff,
  parseBatchScheduleHours,
} from "../../src/renderer/data-flow-model";
import { buildDocumentDataLineage } from "../../src/renderer/document-lenses-model";

const sampleDataFlow: Extract<BlockOf<"data_flow">, { mode: "pipeline" }> = {
  id: "inv-flow",
  type: "data_flow",
  mode: "pipeline",
  title: "招待データの遷移",
  entity: "招待データ",
  stages: [
    {
      id: "form",
      title: "入力フォーム",
      kind: "input",
      format: "FormData",
      fields: ["email", "role", "note"],
      pii: true,
      sample: { email: " Alice@Example.com ", role: "editor", note: "メモ" },
    },
    {
      id: "db",
      title: "DB永続化",
      kind: "store",
      format: "PostgreSQL",
      fields: ["email", "role", "token_hash"],
      transforms: ["email 正規化", "token ハッシュ化"],
      pii: true,
      encrypted: true,
      sample: {
        email: "alice@example.com",
        role: "editor",
        token_hash: "sha256:abc",
      },
    },
    {
      id: "audit",
      title: "監査ログ",
      kind: "output",
      format: "NDJSON",
      fields: ["email_domain", "role"],
      sample: { email_domain: "example.com", role: "editor" },
    },
  ],
  flows: [
    { from: "form", to: "db", title: "INSERT", protocol: "SQL" },
    {
      from: "db",
      to: "audit",
      title: "Audit",
      protocol: "Stream",
      tone: "async",
    },
  ],
};

describe("data-flow-model", () => {
  test("computeStagePayloadDiff detects added, removed, kept fields and modified sample values", () => {
    const [form, db] = sampleDataFlow.stages;
    if (!form || !db) throw new Error("missing stages");
    const diff = computeStagePayloadDiff(form, db);
    expect(diff.addedFields).toEqual(["token_hash"]);
    expect(diff.removedFields).toEqual(["note"]);
    expect(diff.keptFields).toEqual(["email", "role"]);
    expect(diff.sampleDiffs.find((d) => d.key === "email")?.status).toBe(
      "modified",
    );
    expect(diff.sampleDiffs.find((d) => d.key === "role")?.status).toBe(
      "unchanged",
    );
    expect(diff.sampleDiffs.find((d) => d.key === "note")?.status).toBe(
      "removed",
    );
    expect(diff.sampleDiffs.find((d) => d.key === "token_hash")?.status).toBe(
      "added",
    );
  });

  test("buildDataFlowSteps & buildDataFlowSvg generate steps and valid non-overlapping SVG", () => {
    const steps = buildDataFlowSteps(sampleDataFlow);
    expect(steps).toHaveLength(3);
    expect(steps[1]?.prevStageId).toBe("form");
    expect(steps[1]?.flowLabel).toBe("INSERT");
    expect(steps[2]?.prevStageId).toBe("db");

    const svg = buildDataFlowSvg(sampleDataFlow);
    expect(svg).toContain("<svg");
    expect(svg).toContain('data-df-stage="form"');
    expect(svg).toContain('data-df-stage="db"');
    expect(svg).toContain('data-df-pii="true"');
    expect(svg).toContain('data-df-encrypted="true"');
    expect(svg).toContain('data-diagram-edge="0"');
    expect(svg).toContain('data-df-tone="async"');
  });

  test("parseBatchScheduleHours & buildBatchTimelineSvg parse Japanese schedules and 5-field cron", () => {
    const hourly = parseBatchScheduleHours("毎時00分");
    expect(hourly?.hours).toHaveLength(24);
    expect(hourly?.isHourly).toBe(true);

    const daily = parseBatchScheduleHours("毎日 02:30 と 14:00");
    expect(daily?.hours).toEqual([2.5, 14]);
    expect(daily?.isHourly).toBe(false);

    const cron = parseBatchScheduleHours("15 */6 * * *");
    expect(cron?.hours).toEqual([0.25, 6.25, 12.25, 18.25]);

    const svg = buildBatchTimelineSvg({
      title: "失効バッチ",
      schedule: "毎時00分",
      timezone: "Asia/Tokyo",
    });
    expect(svg).toContain("batch-timeline-svg");
    expect(svg).toContain("Asia/Tokyo");
    expect(svg).toContain("00:00");
    expect(svg).toContain("24:00");
  });

  test("buildEventTopologySvg renders producer, event bus, and consumer cards", () => {
    const svg = buildEventTopologySvg({
      id: "ev",
      type: "event_contract",
      title: "招待作成イベント",
      event_name: "invitation.created",
      producer: "Invitation API",
      consumer: "Mail Worker",
      delivery_guarantee: "at_least_once",
      ordering: "per_key",
    });
    expect(svg).toContain("event-topology-svg");
    expect(svg).toContain("Invitation API");
    expect(svg).toContain("invitation.created");
    expect(svg).toContain("Mail Worker");
    expect(svg).toContain("少なくとも1回");
  });

  test("buildDocumentDataLineage groups blocks across lifecycle stages in canonical order", () => {
    const doc: Pick<SpecDocument, "blocks"> = {
      blocks: [
        {
          id: "rep",
          type: "report_layout",
          title: "日報",
          sections: [
            {
              title: "見出し",
              kind: "header",
              fields: [{ id: "f1", title: "件数", source: "count" }],
            },
          ],
        },
        sampleDataFlow,
        {
          id: "fields",
          type: "field_definitions",
          title: "入力項目",
          fields: [{ name: "メール", type: "email", required: true }],
        },
      ],
    };
    const lineage = buildDocumentDataLineage(doc);
    expect(lineage.map((s) => s.key)).toEqual(["input", "transform", "output"]);
    expect(lineage[0]?.blocks[0]?.id).toBe("fields");
    expect(lineage[1]?.blocks[0]?.id).toBe("inv-flow");
    expect(lineage[2]?.blocks[0]?.id).toBe("rep");
  });

  test("inline SVGs use CSS theme variables and adapt to all 5 DiagramStyle variants", () => {
    const styles = [
      "editorial",
      "blueprint",
      "soft",
      "warm_note",
      "classic",
    ] as const;
    const sampleBatch = {
      title: "失効バッチ",
      schedule: "毎時00分",
      timezone: "Asia/Tokyo",
    };
    const sampleEvent: BlockOf<"event_contract"> = {
      id: "ev",
      type: "event_contract",
      title: "招待作成イベント",
      event_name: "invitation.created",
      producer: "Invitation API",
      consumer: "Mail Worker",
      delivery_guarantee: "at_least_once",
      ordering: "per_key",
    };

    for (const style of styles) {
      const df = buildDataFlowSvg(sampleDataFlow, style);
      const bt = buildBatchTimelineSvg(sampleBatch, style) ?? "";
      const ev = buildEventTopologySvg(sampleEvent, style);

      expect(df).toContain(`data-diagram-style="${style}"`);
      expect(bt).toContain(`data-diagram-style="${style}"`);
      expect(ev).toContain(`data-diagram-style="${style}"`);

      // None of the styles should hardcode stale green hexes that clash with Blue theme
      for (const svg of [df, bt, ev]) {
        expect(svg).not.toContain("#2d6a4f");
        expect(svg).not.toContain("#f5faf7");
        expect(svg).not.toContain("#243a30");
      }
    }

    // Editorial/Blueprint/Soft bind to runtime CSS theme variables
    const edDf = buildDataFlowSvg(sampleDataFlow, "editorial");
    expect(edDf).toContain("var(--accent");
    expect(edDf).toContain("var(--ink");

    const bpDf = buildDataFlowSvg(sampleDataFlow, "blueprint");
    expect(bpDf).toContain('rx="3"');
    expect(bpDf).not.toContain("feDropShadow");

    const softDf = buildDataFlowSvg(sampleDataFlow, "soft");
    expect(softDf).toContain('rx="14"');
    expect(softDf).toContain("feDropShadow");

    const warmEv = buildEventTopologySvg(sampleEvent, "warm_note");
    expect(warmEv).toContain("#fffdf8");
    expect(warmEv).toContain("#8f6f46");
  });
});
