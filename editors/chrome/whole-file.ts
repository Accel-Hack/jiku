// A GitHub unified diff normally omits unchanged lines. Only the two
// single-hunk shapes with an empty side can supply a complete document.
export type WholeFile = { source: string; removed: boolean };

function wholeHunk(text: string) {
  const match = text.match(/@@ -0,0 \+1(?:,(\d+))? @@|@@ -1(?:,(\d+))? \+0,0 @@/);
  if (!match) return;
  const removed = match[0].includes("+0,0");
  const count = Number(match[1] ?? match[2] ?? 1);
  if (count > 0) return { count, removed, sign: removed ? "-" : "+" };
}

const rowSelector = 'tr, [role="row"], [data-testid="diff-line"]';
const ignored = '.markdown-body, .review-thread, [data-testid="inline-comment"], .sr-only';
const fileRoot = '.js-file, [data-testid="diff-file"], [data-tagsearch-path], copilot-diff-entry';

function readLine(row: HTMLElement, number: number, sign: string): string | undefined {
  const marker = row.querySelector<HTMLElement>("[data-code-marker]");
  if (marker && marker.dataset.codeMarker !== sign) return;
  const cells = Array.from(row.querySelectorAll<HTMLElement>(':scope > td, :scope > [role="cell"], :scope > [role="gridcell"]'));
  const numbered = [row, ...row.querySelectorAll<HTMLElement>("[data-line-number]")]
    .map(el => el.dataset.lineNumber).filter(n => n && /^\d+$/.test(n));
  if (numbered.length && !numbered.includes(String(number))) return;
  if (!numbered.length && cells.length > 1) {
    const labels = cells.slice(0, -1).map(cell => cell.textContent.trim()).filter(n => /^\d+$/.test(n));
    if (labels.length && !labels.includes(String(number))) return;
  }
  // Classic GitHub uses a CSS pseudo-element for +/- and a <br> for a blank line.
  if (marker?.classList.contains("blob-code-inner")) {
    return marker.textContent;
  }
  // The React diff may put the +/- marker in its own span or table cell.
  const codeCells = row.querySelectorAll<HTMLElement>(".blob-code-inner, .diff-text, [data-testid=diff-text], .blob-code");
  const code = (sign === "+" ? codeCells[codeCells.length - 1] : codeCells[0])
    ?? cells.find(cell => cell.querySelector("code")) ?? cells.at(-1);
  if (code) {
    if (!numbered.length && !marker && !cells.slice(0, -1).some(c => c.textContent.trim() === String(number))
        && !code.textContent.startsWith(sign)) return;
    const copy = code.cloneNode(true) as HTMLElement;
    copy.querySelectorAll("button, svg, .sr-only").forEach(el => el.remove());
    const first = copy.firstElementChild;
    if (first && first.textContent.trim() === sign && (first.nextSibling || first.matches('[aria-hidden="true"]'))) {
      first.remove();
      return copy.textContent;
    }
    const text = copy.textContent;
    const separate = cells.some(cell => cell !== code && cell.textContent.trim() === sign);
    return !marker && !separate && text.startsWith(sign) ? text.slice(1) : text;
  }
  const line = row.innerText.match(/^\s*(\d+)\s*([+-]) ?(.*)$/);
  if (line && Number(line[1]) === number && line[2] === sign) return line[3];
}

function fromRows(rows: HTMLElement[]): WholeFile | undefined {
  const hunks = rows.filter(row => /@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/.test(row.textContent));
  if (hunks.length !== 1) return;
  const hunk = hunks[0]!;
  const header = wholeHunk(hunk.textContent);
  if (!header) return;
  const lines: string[] = [];
  for (const row of rows.slice(rows.indexOf(hunk) + 1)) {
    if (row.matches(".inline-comments, .js-inline-comments-container") || row.querySelector(ignored)) {
      if (!row.querySelector("[data-code-marker], .diff-text, .blob-code, [data-line-number]")) continue;
    }
    const line = readLine(row, lines.length + 1, header.sign);
    if (line === undefined) return;
    lines.push(line);
  }
  if (lines.length === header.count) return { source: lines.join("\n"), removed: header.removed };
}

// Some layouts render the hunk and numbered lines as independent divs.
function fromText(text: string): WholeFile | undefined {
  const rows = text.replace(/^(\d+)\n(?=[+-])/gm, "$1 ").split("\n");
  const start = rows.findIndex(line => /@@ -\d/.test(line));
  const header = wholeHunk(rows[start] ?? "");
  if (!header || rows.slice(start + 1).some(line => /@@ -\d/.test(line))) return;
  const lines: string[] = [];
  for (const row of rows.slice(start + 1)) {
    const match = row.match(/^\s*(\d+)\s*([+-]) ?(.*)$/);
    if (!match) continue;
    if (Number(match[1]) !== lines.length + 1 || match[2] !== header.sign) return;
    lines.push(match[3]!);
  }
  if (lines.length === header.count) return { source: lines.join("\n"), removed: header.removed };
}

// Stay within the clicked file, including when the PR contains several files.
export function displayedFile(actions: HTMLElement): WholeFile | undefined {
  for (let scope = actions.parentElement; scope && scope !== document.body; scope = scope.parentElement) {
    if (scope.querySelectorAll(".jiku-file-actions").length !== 1) return;
    if (scope.textContent.includes("@@ -")) {
      if (Array.from(scope.querySelectorAll(fileRoot)).some(other => !other.contains(actions))) return;
      const rows = Array.from(scope.querySelectorAll<HTMLElement>(rowSelector))
        .filter(row => !row.closest(ignored) && !row.parentElement?.closest(rowSelector));
      if (rows.some(row => row.textContent.includes("@@ -"))) return fromRows(rows);
      return fromText(scope.innerText);
    }
    if (scope.matches(fileRoot)) return;
  }
}
