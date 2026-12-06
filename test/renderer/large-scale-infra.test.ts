import { describe, expect, test } from "bun:test";
import { type BlockOf, cloudServiceIds } from "@jiku-lang/jiku/document";
import { parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { buildDataModelDomainModel } from "../../src/renderer/data-model-layout";
import { computeDeploymentDiff } from "../../src/renderer/design-explorers";
import {
  isSafeSvgImageHref,
  renderCloudServiceSvgIcon,
} from "../../src/renderer/diagram-renderer/cloud-icons";
import {
  renderDataModelToSvgTemplate,
  renderDeploymentEnvToSvgTemplate,
  renderJobFlowToSvgTemplate,
  renderSystemStructureToSvgTemplate,
} from "../../src/renderer/diagram-renderer";
import {
  type LabelPlacementTarget,
  type RectObstacle,
  resolveNonOverlappingLabels,
} from "../../src/renderer/diagram-renderer/label-placement";
import { buildJobFlowGroupModel } from "../../src/renderer/job-flow-layout";

function boxesOverlap(
  a: { left: number; right: number; top: number; bottom: number },
  b: { left: number; right: number; top: number; bottom: number },
  tol = 0.5,
): boolean {
  return (
    a.left < b.right - tol &&
    a.right > b.left + tol &&
    a.top < b.bottom - tol &&
    a.bottom > b.top + tol
  );
}

describe("large-scale data_model, job_flow timeline, cloud icons, and collision-free placement", () => {
  test("renderCloudServiceSvgIcon renders crisp inline SVG for all 60 services and guards unsafe image hrefs", () => {
    for (const id of cloudServiceIds) {
      const svg = renderCloudServiceSvgIcon({
        service: id,
        x: 10,
        y: 12,
        size: 26,
      });
      expect(svg).toContain("<g");
      expect(svg).toContain("<rect");
    }
    expect(isSafeSvgImageHref("data:image/png;base64,iVBORw0KGgo=")).toBe(true);
    expect(isSafeSvgImageHref("/assets/custom.png")).toBe(true);
    expect(isSafeSvgImageHref("javascript:alert(1)")).toBe(false);
    expect(isSafeSvgImageHref("https://evil.example/a.png")).toBe(false);
    expect(isSafeSvgImageHref("//evil.example/a.png")).toBe(false);
    expect(isSafeSvgImageHref("/\\evil.example/a.png")).toBe(false);
    // SVG assets are embedded as images, where scripts never run.
    expect(isSafeSvgImageHref("data:image/svg+xml;base64,PHN2Zz4=")).toBe(true);
    expect(isSafeSvgImageHref("data:image/svg+xml,<svg onload=alert(1)>")).toBe(
      false,
    );
    expect(isSafeSvgImageHref("data:text/html;base64,PHN2Zz4=")).toBe(false);
  });

  test("resolveNonOverlappingLabels moves colliding labels off obstacles and sibling labels", () => {
    const obstacles: RectObstacle[] = [
      { left: 80, right: 200, top: 80, bottom: 160 },
    ];
    const targets: LabelPlacementTarget[] = [
      {
        cx: 140,
        cy: 120,
        width: 70,
        height: 24,
        points: [
          { x: 20, y: 120 },
          { x: 260, y: 120 },
        ],
      },
      {
        cx: 140,
        cy: 120,
        width: 70,
        height: 24,
        points: [
          { x: 20, y: 120 },
          { x: 260, y: 120 },
        ],
      },
      {
        cx: 140,
        cy: 120,
        width: 70,
        height: 24,
      },
    ];
    resolveNonOverlappingLabels(targets, obstacles, {
      padObstacle: 6,
      padLabel: 6,
    });
    const placed = targets.map((t) => ({
      left: t.cx - t.width / 2,
      right: t.cx + t.width / 2,
      top: t.cy - t.height / 2,
      bottom: t.cy + t.height / 2,
    }));
    for (let i = 0; i < placed.length; i++) {
      for (const obs of obstacles) {
        expect(boxesOverlap(placed[i]!, obs)).toBe(false);
      }
      for (let j = i + 1; j < placed.length; j++) {
        expect(boxesOverlap(placed[i]!, placed[j]!)).toBe(false);
      }
    }
  });

  test("buildDataModelDomainModel aggregates 64 tables across 8 domains with zero overview badge overlaps", async () => {
    const raw = await Bun.file(
      new URL("../../examples/data-model-large.jiku", import.meta.url),
    ).text();
    const doc = parseSpecJiku(raw);
    const block = doc.blocks.find(
      (b): b is Extract<BlockOf<"data_model">, { mode: "physical" }> =>
        b.type === "data_model" && b.mode === "physical",
    )!;
    const model = buildDataModelDomainModel(block);
    expect(model.isGrouped).toBe(true);
    expect(model.hasSharedTables).toBe(true);
    expect(model.effectiveDefaultView).toBe("overview");
    expect(model.domains.length).toBe(8);
    expect(model.crossDomainEdges.length).toBeGreaterThanOrEqual(15);
    const ov = model.overviewLayout!;
    expect(ov).not.toBeNull();

    const cards = Object.values(ov.nodes).map((n) => ({
      left: n.x - n.width / 2,
      right: n.x + n.width / 2,
      top: n.y - n.height / 2,
      bottom: n.y + n.height / 2,
    }));
    const badges = ov.edges.map((e) => {
      const w = Math.max(54, `${e.count} FK`.length * 9 + 20);
      return {
        left: e.labelX - w / 2,
        right: e.labelX + w / 2,
        top: e.labelY - 12,
        bottom: e.labelY + 12,
      };
    });
    for (let i = 0; i < badges.length; i++) {
      for (const card of cards) {
        expect(boxesOverlap(badges[i]!, card)).toBe(false);
      }
      for (let j = i + 1; j < badges.length; j++) {
        expect(boxesOverlap(badges[i]!, badges[j]!)).toBe(false);
      }
    }

    // Domain-scoped ER renders with portal badges across all 4 modern styles
    for (const style of [
      "editorial",
      "blueprint",
      "warm_note",
      "soft",
    ] as const) {
      const svg = renderDataModelToSvgTemplate(block, style, {
        domainId: "order",
        tableDomainMap: model.tableDomainMap,
        domainTitles: model.domainTitles,
      });
      expect(svg).toBeDefined();
      expect(svg!).toContain('data-er-portal="true"');
    }
  });

  test("buildJobFlowGroupModel builds phase overview and schedule timeline for 56 jobs with zero badge overlaps", async () => {
    const raw = await Bun.file(
      new URL("../../examples/job-flow-large.jiku", import.meta.url),
    ).text();
    const doc = parseSpecJiku(raw);
    const block = doc.blocks.find(
      (b): b is BlockOf<"job_flow"> => b.type === "job_flow",
    )!;
    const model = buildJobFlowGroupModel(block);
    expect(model.isGrouped).toBe(true);
    expect(model.hasQueuesOrDlq).toBe(true);
    expect(model.groups.length).toBe(6);
    expect(model.timeline.hasSchedule).toBe(true);
    expect(model.timeline.scheduledCount).toBe(48);
    expect(model.timeline.continuousCount).toBeGreaterThanOrEqual(7);
    expect(model.timeline.windowStartMin).toBe(0);
    expect(model.timeline.windowEndMin).toBe(300);
    expect(model.timeline.slaMarkers.length).toBeGreaterThanOrEqual(5);

    const ov = model.overviewLayout!;
    const cards = Object.values(ov.nodes).map((n) => ({
      left: n.x - n.width / 2,
      right: n.x + n.width / 2,
      top: n.y - n.height / 2,
      bottom: n.y + n.height / 2,
    }));
    const badges = ov.edges.map((e) => {
      const w = Math.max(54, `${e.count}本`.length * 10 + 20);
      return {
        left: e.labelX - w / 2,
        right: e.labelX + w / 2,
        top: e.labelY - 12,
        bottom: e.labelY + 12,
      };
    });
    for (let i = 0; i < badges.length; i++) {
      for (const card of cards) {
        expect(boxesOverlap(badges[i]!, card)).toBe(false);
      }
      for (let j = i + 1; j < badges.length; j++) {
        expect(boxesOverlap(badges[i]!, badges[j]!)).toBe(false);
      }
    }

    const billingSvg = renderJobFlowToSvgTemplate(block, "editorial", {
      groupId: "billing",
      jobGroupMap: model.jobGroupMap,
      groupTitles: model.groupTitles,
    });
    expect(billingSvg).toBeDefined();
    expect(billingSvg!).toContain("data-job-portal-group=");
    expect(billingSvg!).toContain('data-delivery="dlq"');
  });

  test("renders AWS/GCP cloud infra + queue diagrams and computes enriched deployment diffs", async () => {
    const raw = await Bun.file(
      new URL("../../examples/infra-aws-gcp-queue.jiku", import.meta.url),
    ).text();
    const doc = parseSpecJiku(raw);
    const sysBlocks = doc.blocks.filter(
      (b): b is Extract<BlockOf<"architecture">, { mode: "logical" }> =>
        b.type === "architecture" && b.mode === "logical",
    );
    const depBlock = doc.blocks.find(
      (b): b is Extract<BlockOf<"architecture">, { mode: "environments" }> =>
        b.type === "architecture" && b.mode === "environments",
    )!;
    expect(sysBlocks.length).toBe(2);

    for (const style of [
      "editorial",
      "blueprint",
      "warm_note",
      "soft",
    ] as const) {
      const awsSvg = renderSystemStructureToSvgTemplate(sysBlocks[0]!, style);
      expect(awsSvg).toBeDefined();
      expect(awsSvg!).toContain('data-service="aws.sqs"');
      expect(awsSvg!).toContain('data-delivery="dlq"');

      const gcpSvg = renderSystemStructureToSvgTemplate(sysBlocks[1]!, style);
      expect(gcpSvg).toBeDefined();
      expect(gcpSvg!).toContain('data-service="gcp.pubsub"');

      for (const env of depBlock.environments) {
        const depSvg = renderDeploymentEnvToSvgTemplate(env, style);
        expect(depSvg).toBeDefined();
        expect(depSvg!).toContain('data-service="aws.aurora"');
      }
    }

    const diff = computeDeploymentDiff(
      depBlock.environments[0]!,
      depBlock.environments[1]!,
    );
    expect(diff.nodeDiffs.cf_waf?.kind).toBe("added");
    expect(diff.nodeDiffs.order_ecs?.kind).toBe("scaled");
    expect(diff.nodeDiffs.order_ecs?.detail).toContain("×2 → ×6");
    expect(diff.nodeDiffs.order_ecs?.detail).toContain("0.5 vCPU / 1 GB");
  });
});
