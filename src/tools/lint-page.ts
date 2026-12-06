import { parseSpecJiku } from "@jiku-lang/jiku/spec-blocks";
import { collectSpecSoftWarnings } from "@jiku-lang/jiku/soft-warnings";
import {
  collectSpecImageAssets,
  recommendedMaxSpecImageAssets,
} from "@jiku-lang/jiku/asset";
import { blockAnchors } from "@jiku-lang/jiku/spec-link";
import { collectSpecReferences } from "@jiku-lang/jiku/references";

/** The page-local rules are shared by the Node CLI and the standalone binary. */
export function inspectLintPage(source: string) {
  const page = parseSpecJiku(source);
  const { warnings } = collectSpecSoftWarnings(page);
  const images = collectSpecImageAssets(page).length;
  if (images > recommendedMaxSpecImageAssets)
    warnings.push(
      `画像が ${images} 点あります（推奨上限 ${recommendedMaxSpecImageAssets} 点）。`,
    );
  return {
    key: page.spec_key,
    anchors: page.blocks.flatMap(blockAnchors),
    references: collectSpecReferences(page),
    warnings,
  };
}
