import { describe, expect, test } from "bun:test";
import type { BlockOf } from "@jiku-lang/jiku/document";
import {
  buildMappingFlowSvg,
  buildRequirementsRibbonSvg,
  computeDeploymentDiff,
  evaluateJobFlow,
  sliceRecordSample,
  truncateSvgLabel,
} from "../../src/renderer/design-explorers";

describe("design-explorers", () => {
  test("evaluateJobFlow simulates AND/OR gates on job failure and recovery branches", () => {
    const block: BlockOf<"job_flow"> = {
      id: "batch",
      title: "夜間バッチ",
      type: "job_flow",
      jobs: [
        { id: "extract", title: "抽出" },
        { id: "validate", title: "検証" },
        { id: "load", title: "ロード" },
        { id: "alert", title: "アラート" },
      ],
      triggers: [
        {
          target: "load",
          match: "all",
          after: [
            { job: "extract", exit: "success" },
            { job: "validate", exit: "success" },
          ],
        },
        {
          target: "alert",
          match: "any",
          after: [
            { job: "extract", exit: "failure" },
            { job: "validate", exit: "failure" },
          ],
        },
      ],
    };

    const okRun = evaluateJobFlow(block, {});
    expect(okRun.jobStates.load?.status).toBe("ran");
    expect(okRun.jobStates.alert?.status).toBe("skipped");
    expect(okRun.gateStates.gate_0?.fired).toBe(true);
    expect(okRun.gateStates.gate_1?.fired).toBe(false);

    const failRun = evaluateJobFlow(block, { extract: "failure" });
    expect(failRun.jobStates.load?.status).toBe("skipped");
    expect(failRun.jobStates.alert?.status).toBe("ran");
    expect(failRun.gateStates.gate_0?.satisfiedCount).toBe(1);
    expect(failRun.gateStates.gate_1?.fired).toBe(true);
  });

  test("computeDeploymentDiff detects added, scaled, removed nodes and changed connections", () => {
    type ArchEnv = Extract<
      BlockOf<"architecture">,
      { mode: "environments" }
    >["environments"][number];
    const stg: ArchEnv = {
      title: "ステージング",
      nodes: [
        { id: "web", title: "Web", instances: 1 },
        { id: "debug", title: "Debug", instances: 1 },
      ],
      connections: [
        { from: "web", to: "debug", protocol: "HTTP", port: "8080" },
      ],
    };
    const prd: ArchEnv = {
      title: "本番",
      nodes: [
        { id: "web", title: "Web", instances: 4 },
        { id: "waf", title: "WAF", instances: 2 },
      ],
      connections: [{ from: "waf", to: "web", protocol: "HTTPS", port: "443" }],
    };
    const diff = computeDeploymentDiff(stg, prd);
    expect(diff.nodeDiffs.web?.kind).toBe("scaled");
    expect(diff.nodeDiffs.web?.detail).toBe("×1 → ×4");
    expect(diff.nodeDiffs.waf?.kind).toBe("added");
    expect(diff.removedNodes).toEqual([{ id: "debug", label: "Debug" }]);
    expect(diff.connectionDiffs["0"]).toBe("added");
    expect(diff.removedConnections.length).toBe(1);
  });

  test("sliceRecordSample slices fixed-length (characters & UTF-8 bytes) and quote-aware delimited samples", () => {
    const fixedChar: BlockOf<"record_layout"> = {
      id: "rec",
      title: "固定長",
      type: "record_layout",
      format: "fixed",
      encoding: "UTF-8",
      unit: "characters",
      fields: [
        {
          name: "code",
          type: "char",
          start: 1,
          length: 4,
          description: "コード",
        },
        {
          name: "amount",
          type: "num",
          start: 6,
          length: 5,
          description: "金額",
        },
      ],
      sample: "A001 01500",
    };
    const slices = sliceRecordSample(fixedChar);
    expect(
      slices.map((s) => `${s.kind}:${s.fieldName ?? "gap"}:${s.text}`),
    ).toEqual(["field:code:A001", "gap:gap: ", "field:amount:01500"]);

    const delimited: BlockOf<"record_layout"> = {
      id: "csv",
      title: "CSV",
      type: "record_layout",
      format: "delimited",
      encoding: "UTF-8",
      delimiter: ",",
      quote: '"',
      fields: [
        { name: "id", type: "string", description: "ID" },
        { name: "name", type: "string", description: "名称" },
      ],
      sample: '100,"東京,本社"',
    };
    const csvSlices = sliceRecordSample(delimited);
    expect(csvSlices.map((s) => s.text)).toEqual(["100", "東京,本社"]);
  });

  test("buildMappingFlowSvg and buildRequirementsRibbonSvg render non-overlapping SVG with truncated labels and unallocated alerts", () => {
    expect(
      truncateSvgLabel("とても長いフィールド名称テスト文字列", 80, 12),
    ).toEndWith("…");
    const regularLabel = truncateSvgLabel(
      "INV-CATALOG#data.invitation",
      178,
      11,
      false,
    );
    const boldLabel = truncateSvgLabel(
      "INV-CATALOG#data.invitation",
      178,
      11,
      true,
    );
    expect(boldLabel).toEndWith("…");
    expect(boldLabel.length).toBeLessThanOrEqual(regularLabel.length);

    const mapSvg = buildMappingFlowSvg({
      id: "map",
      title: "移行マッピング",
      type: "data_flow",
      mode: "mapping",
      mappings: [
        {
          sources: ["old_users.last_name", "old_users.first_name"],
          target: "users.full_name",
          transform: "半角スペース連結",
        },
      ],
    });
    expect(mapSvg).toContain("mapping-flow-svg");
    expect(mapSvg).toContain('data-mapping-row="0"');
    expect(mapSvg).toContain("半角スペース連結");

    const reqSvg = buildRequirementsRibbonSvg({
      id: "reqs",
      title: "要件追跡",
      type: "requirements",
      items: [
        {
          id: "REQ-1",
          goal: "ログイン認証を行う",
          design_refs: ["spec://AUTH#login"],
          test_refs: ["spec://TEST#t1"],
        },
        {
          id: "REQ-2",
          goal: "未テスト要件の検出",
          design_refs: ["spec://AUTH#login"],
        },
      ],
    });
    expect(reqSvg).toContain("trace-ribbon-svg");
    expect(reqSvg).toContain("未割当（1件）");
    expect(reqSvg).toContain('data-unallocated="true"');
  });
});
