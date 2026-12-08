// Executed by the browser E2E suite, where Range and SVG geometry are available.
import {
  annotationFocusableSelector,
  clickedAnnotation,
  isAnnotationControl,
  locateAnnotation,
  selectedAnnotation,
} from "../../src/renderer/annotation-target";

export function verifyAnnotationTargets() {
  document.body.innerHTML = `<main class="spec-document" data-jiku-annotation-mode="">
    <header class="document-cover">
      <h1>Review title</h1>
      <div class="cover-actions"><p>Action note</p><button type="button">Copy</button></div>
    </header>
    <section id="details" data-block-type="markdown">
      <p>Select <strong>this</strong> word</p>
      <ul><li>Bullet item</li></ul>
      <table><thead><tr><th>Header cell</th></tr></thead><tbody><tr><td>Body cell</td></tr></tbody></table>
      <pre>code line</pre>
      <blockquote>Quoted line</blockquote>
      <svg width="120" height="80">
        <g data-diagram-node="A"><rect width="30" height="20"/></g>
        <g data-er-ov-edge="e1" data-from="A" data-to="B"><line x1="0" y1="0" x2="10" y2="10"/></g>
      </svg>
    </section></main>`;
  const sheet = document.querySelector("main")!;
  const title = sheet.querySelector("h1")!;
  const heading = clickedAnnotation(sheet, title, 0, 0);
  if (!heading || heading.blockId !== null || heading.target.label !== "Review title")
    throw new Error("Page title lost its page-level anchor");

  const bullet = sheet.querySelector("li")!;
  const bulletHit = clickedAnnotation(sheet, bullet, 0, 0);
  if (!bulletHit || bulletHit.blockId !== "details" || bulletHit.target.label !== "Bullet item")
    throw new Error("List item did not resolve as a text annotation target");
  if (!bullet.matches(annotationFocusableSelector))
    throw new Error("List item missing from annotationFocusableSelector");
  if (!sheet.querySelector("th")!.matches(annotationFocusableSelector))
    throw new Error("Table header cell missing from annotationFocusableSelector");
  if (!sheet.querySelector("blockquote")!.matches(annotationFocusableSelector))
    throw new Error("Blockquote missing from annotationFocusableSelector");
  if (!isAnnotationControl(sheet.querySelector(".cover-actions p")!))
    throw new Error("Control container child was not excluded by isAnnotationControl");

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

  const edge = sheet.querySelector("[data-er-ov-edge]")!;
  if (!edge.matches(annotationFocusableSelector))
    throw new Error("ER overview edge missing from annotationFocusableSelector");
}

