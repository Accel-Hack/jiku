// Executed by the browser E2E suite, where Range and SVG geometry are available.
import { clickedAnnotation, locateAnnotation, selectedAnnotation } from "../../src/renderer/annotation-target";

export function verifyAnnotationTargets() {
  document.body.innerHTML = `<main class="spec-document">
    <header class="document-cover"><h1>Review title</h1></header>
    <section id="details" data-block-type="markdown"><p>Select <strong>this</strong> word</p>
      <svg width="120" height="80"><g data-diagram-node="A"><rect width="30" height="20"/></g></svg>
    </section></main>`;
  const sheet = document.querySelector("main")!;
  const title = sheet.querySelector("h1")!;
  const heading = clickedAnnotation(sheet, title, 0, 0);
  if (!heading || heading.blockId !== null || heading.target.label !== "Review title")
    throw new Error("Page title lost its page-level anchor");

  const range = document.createRange();
  range.selectNodeContents(sheet.querySelector("strong")!);
  document.getSelection()!.addRange(range);
  const quote = selectedAnnotation(sheet);
  if (!quote || quote.blockId !== "details" || quote.target.label !== "this" ||
      locateAnnotation(sheet, quote)?.x !== range.getBoundingClientRect().x)
    throw new Error("Inline selection did not resolve to its original position");
  sheet.querySelector("strong")!.textContent = "another";
  if (locateAnnotation(sheet, quote)) throw new Error("Stale quote attached to different text");

  const rect = sheet.querySelector("rect")!;
  const node = clickedAnnotation(sheet, rect, 0, 0);
  if (node?.target.kind !== "node" || node.target.label !== "A" ||
      locateAnnotation(sheet, node)?.width !== rect.getBoundingClientRect().width)
    throw new Error("SVG geometry did not resolve to its logical node");
}
