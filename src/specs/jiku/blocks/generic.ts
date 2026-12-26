import { blockManifestByType } from "../../block-manifest";
import {
  type Block,
  isExtensionBlock,
  isExtensionBlockType,
  type SpecBlock,
} from "../../document";
import {
  emitGenericPackBlock,
  type JikuPackRegistry,
  lowerGenericPackBlock,
} from "../pack-registry";
import type {
  JikuBlockNode,
  JikuPropertyEntry,
  JikuSectionNode,
  JikuStatement,
} from "../../../core/types";
import { dataModelToJiku, jikuToDataModel } from "./data-model";
import { extensionBlockToJiku, jikuToExtensionBlock } from "./extension";
import {
  type JikuConvertContext,
  addConvertError,
  lowerSectionHeader,
  jikuValueToJs,
  applyEntriesAndProperties,
  buildBaseBlockObject,
  encodeJsonValue,
  encodeRefValue,
  encodeString,
  encodeSymbolOrString,
  entry,
  makeBlockNode,
  prop,
  readArrayProperty,
  readObjectProperty,
  readRecordList,
  recordSpan,
  setNestedPath,
  TBD_SENTINEL,
} from "./shared";
import {
  jikuToStateTransitions,
  stateTransitionsToJiku,
} from "./transitions";
import {
  decisionTableToJiku,
  jikuToDecisionTable,
  jikuToPermissionMatrix,
  permissionMatrixToJiku,
} from "./workflows";

function jikuToAcceptanceCriteria(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown> {
  const obj = buildBaseBlockObject(node, ctx, basePath);
  const scenarios = readRecordList(obj, "scenarios", ctx, basePath);

  for (const sec of node.sections) {
    const kind = sec.kind ?? "";
    if (kind === "scenario") {
      const sPath = `${basePath}.scenarios.${scenarios.length}`;
      const sc = lowerSectionHeader(sec, { title: "title" }, ctx, sPath);
      applyEntriesAndProperties(sc, sec.attrs, sec.statements, ctx, sPath);
      scenarios.push(sc);
    } else if (kind === "case") {
      const lastSc = scenarios[scenarios.length - 1];
      if (!lastSc) {
        addConvertError(
          ctx,
          "JIKU_ORPHAN_CASE",
          "[case #id] は [scenario] の後ろに記述してください。",
          basePath,
          sec.span,
        );
        continue;
      }
      const cases = readArrayProperty(
        lastSc,
        "cases",
        ctx,
        `${basePath}.scenarios.${scenarios.length - 1}`,
      );
      const cPath = `${basePath}.scenarios.${scenarios.length - 1}.cases.${cases.length}`;
      const cObj = lowerSectionHeader(sec, { id: "id" }, ctx, cPath);

      const extractedInputs: Array<{ name: string; value: unknown }> = [];
      const nonInputStmts: JikuStatement[] = [];
      for (const stmt of sec.statements) {
        if (
          stmt.kind === "property" &&
          stmt.key.length >= 2 &&
          stmt.key[0] === "input"
        ) {
          const inputName = stmt.key.slice(1).join(".");
          const inputPath = `${cPath}.inputs.${extractedInputs.length}`;
          recordSpan(ctx, inputPath, stmt.span);
          const val = jikuValueToJs(stmt.value, ctx, `${inputPath}.value`);
          if (val !== TBD_SENTINEL) {
            extractedInputs.push({ name: inputName, value: val });
          }
        } else {
          nonInputStmts.push(stmt);
        }
      }
      applyEntriesAndProperties(cObj, sec.attrs, nonInputStmts, ctx, cPath);
      if (extractedInputs.length > 0) {
        const existing = readArrayProperty(cObj, "inputs", ctx, cPath);
        cObj.inputs = [...existing, ...extractedInputs];
      }
      cases.push(cObj);
      lastSc.cases = cases;
    } else {
      addConvertError(
        ctx,
        "JIKU_UNKNOWN_SECTION",
        `acceptance_criteria ブロックでは未対応のセクション [${kind}] です。`,
        basePath,
        sec.span,
      );
    }
  }
  obj.scenarios = scenarios;
  return obj;
}

function jikuToApiOperation(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  basePath: string,
): Record<string, unknown> {
  const obj = buildBaseBlockObject(node, ctx, basePath);
  const parameters = readRecordList(obj, "parameters", ctx, basePath);
  const responses = readObjectProperty(obj, "responses", ctx, basePath);
  let lastResponse: { path: string; value: Record<string, unknown> } | undefined;

  for (const sec of node.sections) {
    const kind = sec.kind ?? "";
    if (kind === "param") {
      const pPath = `${basePath}.parameters.${parameters.length}`;
      const param = lowerSectionHeader(
        sec,
        { id: "name", key: "name", title: "name" },
        ctx,
        pPath,
      );
      applyEntriesAndProperties(param, sec.attrs, sec.statements, ctx, pPath);
      parameters.push(param);
    } else if (kind === "request_body") {
      const rbPath = `${basePath}.request_body`;
      const rb = lowerSectionHeader(sec, { title: "description" }, ctx, rbPath);
      applyEntriesAndProperties(rb, sec.attrs, sec.statements, ctx, rbPath);
      setNestedPath(obj, ["request_body"], rb, ctx, basePath, sec.span);
    } else if (kind === "response") {
      const statusKey = sec.key ?? sec.id;
      if (!statusKey) {
        addConvertError(
          ctx,
          "JIKU_RESPONSE_STATUS",
          '[response "200"] のようにステータスコードを指定してください。',
          basePath,
          sec.span,
        );
        continue;
      }
      const rPath = `${basePath}.responses.${statusKey}`;
      const res: Record<string, unknown> = {};
      if (sec.title !== undefined) res.description = sec.title;
      recordSpan(ctx, rPath, sec.span);
      applyEntriesAndProperties(res, sec.attrs, sec.statements, ctx, rPath);
      setNestedPath(
        responses,
        [statusKey],
        res,
        ctx,
        `${basePath}.responses`,
        sec.span,
      );
      lastResponse = { path: rPath, value: res };
    } else if (kind === "header") {
      if (!lastResponse) {
        addConvertError(
          ctx,
          "JIKU_ORPHAN_HEADER",
          '[header] は [response "..."] の後ろに記述してください。',
          basePath,
          sec.span,
        );
        continue;
      }
      const res = lastResponse.value;
      const headers = readArrayProperty(res, "headers", ctx, lastResponse.path);
      const hPath = `${lastResponse.path}.headers.${headers.length}`;
      const hdr = lowerSectionHeader(
        sec,
        { id: "name", key: "name", title: "name" },
        ctx,
        hPath,
      );
      applyEntriesAndProperties(hdr, sec.attrs, sec.statements, ctx, hPath);
      headers.push(hdr);
      res.headers = headers;
    } else {
      addConvertError(
        ctx,
        "JIKU_UNKNOWN_SECTION",
        `api_operation ブロックでは未対応のセクション [${kind}] です。`,
        basePath,
        sec.span,
      );
    }
  }

  if (parameters.length > 0) obj.parameters = parameters;
  obj.responses = responses;
  return obj;
}

export function jikuBlockToJs(
  node: JikuBlockNode,
  ctx: JikuConvertContext,
  blockIndex: number,
  registry?: JikuPackRegistry,
): Record<string, unknown> {
  const basePath = `blocks.${blockIndex}`;
  const packDef = registry?.get(node.type);
  if (packDef) {
    if (packDef.lower) {
      return packDef.lower(node, ctx, basePath);
    }
    if (!blockManifestByType.has(node.type as Block["type"])) {
      return lowerGenericPackBlock(node, ctx, basePath);
    }
  }
  if (isExtensionBlockType(node.type)) {
    // Resolve literals for the JSON value, but keep extension references
    // out of the page index (lowering section 4.3). Spans, TBDs and diagnostics stay shared.
    return jikuToExtensionBlock(node, { ...ctx, references: [] }, basePath);
  }
  switch (node.type) {
    case "state_transitions":
      return jikuToStateTransitions(node, ctx, basePath);
    case "decision_table":
      return jikuToDecisionTable(node, ctx, basePath);
    case "permission_matrix":
      return jikuToPermissionMatrix(node, ctx, basePath);
    case "acceptance_criteria":
      return jikuToAcceptanceCriteria(node, ctx, basePath);
    case "api_operation":
      return jikuToApiOperation(node, ctx, basePath);
    case "data_model":
      return jikuToDataModel(node, ctx, basePath);
    default: {
      const obj = buildBaseBlockObject(node, ctx, basePath);
      if (node.sections.length > 0) {
        addConvertError(
          ctx,
          "JIKU_UNEXPECTED_SECTION",
          `${node.type} ブロックでは子セクション [${node.sections[0]?.kind ?? ""}] を使用できません。`,
          basePath,
          node.sections[0]?.span,
        );
      }
      return obj;
    }
  }
}

function emitMediaContent(
  prefix: string[],
  content: Record<string, { schema: unknown; example?: unknown }>,
  out: JikuStatement[],
): void {
  for (const [mediaType, media] of Object.entries(content)) {
    out.push(
      prop([...prefix, mediaType, "schema"], encodeJsonValue(media.schema)),
    );
    if (media.example !== undefined) {
      out.push(
        prop([...prefix, mediaType, "example"], encodeJsonValue(media.example)),
      );
    }
  }
}

export function blockToJikuNode(
  block: SpecBlock,
  registry?: JikuPackRegistry,
): JikuBlockNode {
  const packDef = registry?.get(block.type);
  if (packDef) {
    if (packDef.emit) {
      return packDef.emit(block as Record<string, unknown>);
    }
    if (!blockManifestByType.has(block.type as Block["type"])) {
      return emitGenericPackBlock(block as Record<string, unknown>);
    }
  }
  if (isExtensionBlock(block)) return extensionBlockToJiku(block);
  switch (block.type) {
    case "state_transitions":
      return stateTransitionsToJiku(block);
    case "decision_table":
      return decisionTableToJiku(block);
    case "permission_matrix":
      return permissionMatrixToJiku(block);
    case "data_model":
      return dataModelToJiku(block);

    case "acceptance_criteria": {
      const sections: JikuSectionNode[] = [];
      for (const sc of block.scenarios) {
        const scStmts: JikuStatement[] = [
          prop("given", encodeString(sc.given)),
          prop("when", encodeString(sc.when)),
          prop("then", encodeString(sc.then)),
        ];
        if (sc.ref !== undefined) {
          scStmts.push(prop("ref", encodeRefValue(sc.ref)));
        }
        sections.push({
          kind: "scenario",
          title: sc.title,
          statements: scStmts,
        });
        for (const c of sc.cases ?? []) {
          const cStmts: JikuStatement[] = [];
          for (const inp of c.inputs) {
            cStmts.push(prop(["input", inp.name], encodeJsonValue(inp.value)));
          }
          cStmts.push(prop("expected", encodeString(c.expected)));
          if (c.requirement_ref !== undefined) {
            cStmts.push(
              prop("requirement_ref", encodeRefValue(c.requirement_ref)),
            );
          }
          sections.push({
            kind: "case",
            id: c.id,
            statements: cStmts,
          });
        }
      }
      return makeBlockNode(block, [], sections);
    }

    case "api_operation": {
      const stmts: JikuStatement[] = [
        prop("method", encodeSymbolOrString(block.method)),
        prop("path", encodeString(block.path)),
      ];
      if (block.description !== undefined) {
        stmts.push(prop("description", encodeString(block.description)));
      }
      if (block.authentication !== undefined) {
        stmts.push(prop("authentication", encodeString(block.authentication)));
      }
      if (block.common_response_refs) {
        stmts.push(
          prop("common_response_refs", {
            kind: "list",
            items: block.common_response_refs.map(encodeRefValue),
          }),
        );
      }
      const sections: JikuSectionNode[] = [];
      for (const p of block.parameters ?? []) {
        const pEntries: JikuPropertyEntry[] = [
          entry("in", encodeSymbolOrString(p.in)),
          entry("type", encodeString(p.type)),
          entry("required", { kind: "boolean", value: p.required }),
        ];
        if (p.description !== undefined) {
          pEntries.push(entry("description", encodeString(p.description)));
        }
        if (p.example !== undefined) {
          pEntries.push(entry("example", encodeString(p.example)));
        }
        sections.push({
          kind: "param",
          key: p.name,
          attrs: { kind: "object", entries: pEntries },
          statements: [],
        });
      }
      if (block.request_body) {
        const rbStmts: JikuStatement[] = [];
        if (block.request_body.required !== undefined) {
          rbStmts.push(
            prop("required", {
              kind: "boolean",
              value: block.request_body.required,
            }),
          );
        }
        emitMediaContent(["content"], block.request_body.content, rbStmts);
        sections.push({
          kind: "request_body",
          ...(block.request_body.description !== undefined
            ? { title: block.request_body.description }
            : {}),
          statements: rbStmts,
        });
      }
      for (const [status, res] of Object.entries(block.responses)) {
        const rStmts: JikuStatement[] = [];
        if (res.error_ref !== undefined) {
          rStmts.push(prop("error_ref", encodeRefValue(res.error_ref)));
        }
        if (res.content) {
          emitMediaContent(["content"], res.content, rStmts);
        }
        sections.push({
          kind: "response",
          key: status,
          title: res.description,
          statements: rStmts,
        });
        for (const h of res.headers ?? []) {
          const hEntries: JikuPropertyEntry[] = [
            entry("type", encodeString(h.type)),
          ];
          if (h.description !== undefined) {
            hEntries.push(entry("description", encodeString(h.description)));
          }
          if (h.example !== undefined) {
            hEntries.push(entry("example", encodeString(h.example)));
          }
          sections.push({
            kind: "header",
            key: h.name,
            attrs: { kind: "object", entries: hEntries },
            statements: [],
          });
        }
      }
      return makeBlockNode(block, stmts, sections);
    }

    default: {
      const exhaustive: never = block;
      throw new Error(
        `未対応のブロック種別です: ${JSON.stringify(exhaustive)}`,
      );
    }
  }
}
