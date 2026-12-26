// GitHub serves the file data in the HTML response. Fetch only same-origin
// pages, using the user's existing access, without a token or a raw-file host.
type GitHubPayload = {
  "codeViewBlobLayoutRoute.StyledBlob"?: { rawLines?: unknown };
  codeViewBlobLayoutRoute?: { blob?: { rawLines?: unknown } };
  codeViewBlobRoute?: { blob?: { rawLines?: unknown } };
  blob?: { rawLines?: unknown };
  pullRequestsLayoutRoute?: {
    pullRequest?: { number: number; baseSha?: string; headSha?: string; mergeBaseSha?: string; baseRefOid?: string; headRefOid?: string };
  };
  pullRequestsChangesRoute?: {
    comparison?: { startOid?: string; endOid?: string; baseSha?: string; headSha?: string };
  };
};

export function blobSource(payload: GitHubPayload): string | undefined {
  const lines = payload?.["codeViewBlobLayoutRoute.StyledBlob"]?.rawLines
    ?? payload?.codeViewBlobLayoutRoute?.blob?.rawLines
    ?? payload?.codeViewBlobRoute?.blob?.rawLines ?? payload?.blob?.rawLines;
  if (Array.isArray(lines) && lines.every(line => typeof line === "string")) {
    return lines.join("\n");
  }
}

export class GitHubError extends Error {
  constructor(readonly issue: number | "commits" | "content" | "path") {
    super(String(issue));
  }

  reason(ja: boolean) {
    switch (this.issue) {
      case "commits": return ja ? "PR の比較対象のコミットを確認できません。" : "The PR commits are unavailable.";
      case "content": return ja ? "GitHub の応答にファイルの全文がありません。" : "The GitHub response lacks the full file.";
      case "path": return ja ? "ファイルパスを確認できません。" : "The file path is unavailable.";
      default: return "GitHub HTTP " + this.issue + (ja ? "。" : ".");
    }
  }
}

function payload(text: string): GitHubPayload | undefined {
  try {
    const value = JSON.parse(text);
    return value?.payload ?? value;
  } catch {
    return undefined;
  }
}

async function pageData<T>(path: string, signal: AbortSignal, select: (data: GitHubPayload) => T | undefined,
  issue: "commits" | "content"): Promise<T | null> {
  const response = await fetch(path, {
    mode: "same-origin", credentials: "same-origin", headers: { Accept: "text/html" }, signal,
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new GitHubError(response.status);
  const html = await response.text();
  // GitHub can send JSON or a page containing several independent React apps.
  // Never instantiate any of the fetched document's elements or resources.
  const scripts = html.matchAll(/<script\b[^>]*data-target=["']react-app\.embeddedData["'][^>]*>([\s\S]*?)<\/script>/g);
  const candidates = html.trimStart().startsWith("{") ? [html] : Array.from(scripts, match => match[1]!);
  for (const text of candidates) {
    const data = payload(text);
    const result = data && select(data);
    if (result !== undefined) return result;
  }
  throw new GitHubError(issue);
}

const sha = /^[a-f0-9]{40}$/i;

function revisions(payload: GitHubPayload | null, number: string, requireBase: boolean) {
  const pr = payload?.pullRequestsLayoutRoute?.pullRequest;
  if (!payload || (pr && String(pr.number) !== number)) return;
  const comparison = payload.pullRequestsChangesRoute?.comparison;
  const base = comparison?.startOid ?? comparison?.baseSha ?? pr?.mergeBaseSha ?? pr?.baseSha ?? pr?.baseRefOid;
  const head = comparison?.endOid ?? comparison?.headSha ?? pr?.headSha ?? pr?.headRefOid;
  if (!head || !sha.test(head)) return;
  if (base && sha.test(base)) return { base, head };
  if (!requireBase) return { head };
}

async function getRevisions(repo: string, number: string, signal: AbortSignal, requireBase: boolean) {
  const pr = `${repo}/pull/${number}`;
  const toc = document.querySelector(`[src^="${pr}/show_toc?"]`)?.getAttribute("src");
  if (toc) {
    const params = new URL(toc, location.origin).searchParams;
    const base = params.get("sha1");
    const head = params.get("sha2");
    if (base && head && sha.test(base) && sha.test(head)) return { base, head };
  }
  for (const script of document.querySelectorAll('react-app[initial-path] script[data-target="react-app.embeddedData"]')) {
    if (script.closest("react-app")?.getAttribute("initial-path")?.split("?")[0] !== location.pathname) continue;
    const pair = revisions(payload(script.textContent) ?? null, number, requireBase);
    if (pair) return pair;
  }
  const pair = await pageData(pr, signal, data => revisions(data, number, requireBase), "commits");
  if (!pair) throw new GitHubError(404);
  return pair;
}

async function pullRequestFiles(signal: AbortSignal, requireBase: boolean) {
  const match = location.pathname.match(/^(\/[\w.-]+\/[\w.-]+)\/pull\/(\d+)\/(?:files|changes)\/?$/);
  if (!match) throw new GitHubError("path");
  const repo = match[1]!;
  const { base, head } = await getRevisions(repo, match[2]!, signal, requireBase);
  async function read(commit: string, path: string) {
    const parts = path.split("/");
    if (!/\.jiku$/i.test(path) || parts.some(p => !p || p === "." || p === "..")) throw new GitHubError("path");
    return pageData(`${repo}/blob/${commit}/${parts.map(encodeURIComponent).join("/")}`, signal, blobSource, "content");
  }
  return { base, head, read };
}

export async function previewSource(file: string, previous: string, signal: AbortSignal) {
  const { base, head, read } = await pullRequestFiles(signal, false);
  const after = await read(head, file);
  if (after !== null) return { source: after, commit: head, removed: false };
  if (!base) throw new GitHubError("commits");
  const before = await read(base, previous);
  if (before === null) throw new GitHubError(404);
  return { source: before, commit: base, removed: true };
}

export async function comparisonSources(file: string, previous: string, signal: AbortSignal) {
  const { base, head, read } = await pullRequestFiles(signal, true);
  if (!base) throw new GitHubError("commits");
  const [before, after] = await Promise.all([read(base, previous), read(head, file)]);
  if (before === null && after === null) throw new GitHubError(404);
  return { base, head, file, before, after };
}
