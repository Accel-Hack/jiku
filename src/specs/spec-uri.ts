import { noControlChars } from "../text";

export const specKeyCharPattern = /[A-Za-z0-9_-]/;
export const specKeyPatternSource = "[A-Za-z][A-Za-z0-9_-]*";
export const specKeyPattern = new RegExp(`^${specKeyPatternSource}$`);

export const specUriScheme = "spec://";
export const refUriScheme = "ref://";
export const codeUriScheme = "code://";
export const specReferenceSource = `${specUriScheme}${specKeyPatternSource}(?:#${specKeyPatternSource}(?:\\.${specKeyPatternSource}){0,2})?`;
export const specReference = new RegExp(`^${specReferenceSource}$`);

export type SpecReference = { href: string; key: string; anchor?: string };

export function formatSpecReference(key: string, anchor?: string): string {
  return anchor ? `${specUriScheme}${key}#${anchor}` : `${specUriScheme}${key}`;
}

export function parseSpecReference(href: string): SpecReference | undefined {
  if (!specReference.test(href)) return undefined;
  const target = href.slice(specUriScheme.length);
  const fragment = target.indexOf("#");
  if (fragment === -1) return { href, key: target };
  return {
    href,
    key: target.slice(0, fragment),
    anchor: target.slice(fragment + 1),
  };
}

const maxExternalReferenceLength = 500;
export const externalReferenceSource = `${refUriScheme}${specKeyPatternSource}(?:/${specKeyPatternSource})?(?:#${specKeyPatternSource}(?:\\.${specKeyPatternSource}){0,2})?`;
export const externalReference = new RegExp(`^${externalReferenceSource}$`);

export type ExternalReference = {
  href: string;
  key: string;
  subkey?: string;
  anchor?: string;
};

export function formatExternalReference(
  key: string,
  options?: { subkey?: string; anchor?: string },
): string {
  const path = options?.subkey ? `${key}/${options.subkey}` : key;
  return options?.anchor
    ? `${refUriScheme}${path}#${options.anchor}`
    : `${refUriScheme}${path}`;
}

export function parseExternalReference(
  href: string,
): ExternalReference | undefined {
  if (
    href.length > maxExternalReferenceLength ||
    !noControlChars(href) ||
    !externalReference.test(href)
  ) {
    return undefined;
  }
  const target = href.slice(refUriScheme.length);
  const fragment = target.indexOf("#");
  const path = fragment === -1 ? target : target.slice(0, fragment);
  const anchor = fragment === -1 ? undefined : target.slice(fragment + 1);
  const slash = path.indexOf("/");
  const key = slash === -1 ? path : path.slice(0, slash);
  const subkey = slash === -1 ? undefined : path.slice(slash + 1);
  return {
    href,
    key,
    ...(subkey !== undefined ? { subkey } : {}),
    ...(anchor !== undefined ? { anchor } : {}),
  };
}

const maxCodeReferenceLength = 500;
const codeReference = new RegExp(
  `^${codeUriScheme}([^\\s#\\\\]+)(?:#(?:L([1-9]\\d*)(?:-L([1-9]\\d*))?|symbol:([A-Za-z_$][A-Za-z0-9_$.-]*)))?$`,
);

export type CodeReference = {
  href: string;
  path: string;
  startLine?: number;
  endLine?: number;
  symbol?: string;
};

const encodedTraversalPattern = /(?:%2e|%2f|%5c|%00)/i;
const windowsDriveSegment = /^[A-Za-z]:$/;

export function parseCodeReference(href: string): CodeReference | undefined {
  if (href.length > maxCodeReferenceLength || !noControlChars(href)) {
    return undefined;
  }
  const match = codeReference.exec(href);
  if (!match) return undefined;
  const path = match[1];
  if (!path || encodedTraversalPattern.test(path)) return undefined;
  const segments = path.split("/");
  if (
    segments.some((seg) => !seg || seg === "." || seg === "..") ||
    windowsDriveSegment.test(segments[0] ?? "")
  ) {
    return undefined;
  }
  if (match[4] !== undefined) {
    return { href, path, symbol: match[4] };
  }
  if (match[2] === undefined) return { href, path };
  const startLine = Number(match[2]);
  const endLine = match[3] !== undefined ? Number(match[3]) : undefined;
  if (
    !Number.isSafeInteger(startLine) ||
    (endLine !== undefined &&
      (!Number.isSafeInteger(endLine) || endLine < startLine))
  ) {
    return undefined;
  }
  return endLine !== undefined
    ? { href, path, startLine, endLine }
    : { href, path, startLine };
}

export function formatCodeReference(ref: CodeReference): string {
  if (ref.symbol !== undefined) return `${ref.path}#symbol:${ref.symbol}`;
  if (ref.startLine === undefined) return ref.path;
  return ref.endLine !== undefined
    ? `${ref.path}#L${ref.startLine}-L${ref.endLine}`
    : `${ref.path}#L${ref.startLine}`;
}

export function isHttpReference(href: string): boolean {
  if (!noControlChars(href) || !/^https?:\/\//i.test(href)) {
    return false;
  }
  return URL.canParse(href);
}

export function isExtendedReference(href: string): boolean {
  return (
    specReference.test(href) ||
    parseExternalReference(href) !== undefined ||
    isHttpReference(href) ||
    parseCodeReference(href) !== undefined
  );
}

/** Generated block IDs are cut to this length. */
const maxGeneratedIdLength = 100;
/** Shorter slugs ("手順 A" -> "a") say nothing about the section. */
const minGeneratedIdLength = 3;

/** A block ID derived from a heading, or null when the heading gives no usable ID. */
export function blockIdFromHeading(text: string): string | null {
  const slug = text
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const bounded = slug.slice(0, maxGeneratedIdLength).replace(/-+$/, "");
  return bounded.length >= minGeneratedIdLength && specKeyPattern.test(bounded)
    ? bounded
    : null;
}
