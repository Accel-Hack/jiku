import { noControlChars, type SpecDocument } from "@jiku-lang/jiku/document";
import {
  glossaryAnchor,
  glossaryTermAnchorPrefix,
} from "@jiku-lang/jiku/glossary-text";
import {
  formatCodeReference,
  formatSpecReference,
  isHttpReference,
  parseCodeReference,
  parseExternalReference,
  parseSpecReference,
  refUriScheme,
  specUriScheme,
} from "@jiku-lang/jiku/spec-link";
import {
  formatGlossaryHint,
  type GlossaryEntry,
} from "@jiku-lang/jiku/presentation";
import { type IconName, Link } from "@jiku-lang/jiku/ui";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import { localTargetNames, readerHints } from "../document-navigation";

const HintsContext = createContext<ReadonlyMap<string, string>>(new Map());
export const LinkLabelsContext = createContext<
  Readonly<Record<string, string>>
>({});
export const GlossaryContext = createContext<readonly GlossaryEntry[]>([]);

const TargetNamesContext = createContext<ReadonlyMap<string, string>>(
  new Map(),
);
export function DocumentReaderContext({
  spec,
  children,
}: {
  spec: SpecDocument | null;
  children: ReactNode;
}) {
  const hints = useMemo(
    () => (spec ? readerHints(spec) : new Map<string, string>()),
    [spec],
  );
  const names = useMemo(
    () => (spec ? localTargetNames(spec) : new Map<string, string>()),
    [spec],
  );
  return (
    <HintsContext.Provider value={hints}>
      <TargetNamesContext.Provider value={names}>
        {children}
      </TargetNamesContext.Provider>
    </HintsContext.Provider>
  );
}
function specRefLabel(label: string, href: string) {
  const ref = parseSpecReference(href);
  if (!ref) return label;
  const target = ref.anchor ? `${ref.key}#${ref.anchor}` : ref.key;
  return `${label}（${target}）`;
}

export type ResolveLink = (href: string) => string;

function renderCodeRef(href: string, label?: ReactNode, title?: string) {
  const codeRef = parseCodeReference(href);
  if (!codeRef) return null;
  const formatted = formatCodeReference(codeRef);
  const hasLabel =
    label !== undefined &&
    label !== null &&
    (typeof label !== "string" ||
      (label.trim().length > 0 && label.trim() !== href));
  return (
    <span className="code-ref" title={title?.trim() || href}>
      {hasLabel ? <>{label} </> : null}
      <code>{formatted}</code>
    </span>
  );
}

export function externalLinkProps(external: boolean) {
  return external
    ? ({ target: "_blank", rel: "noopener noreferrer" } as const)
    : {};
}

function isSafeRelativeOrAnchorHref(href: string): boolean {
  const trimmed = href.trim();
  if (!trimmed || !noControlChars(trimmed)) return false;
  if (
    trimmed.startsWith("#") ||
    trimmed.startsWith("./") ||
    trimmed.startsWith("../")
  ) {
    return true;
  }
  return (
    trimmed.startsWith("/") &&
    !trimmed.startsWith("//") &&
    !trimmed.startsWith("/\\")
  );
}

function isSafeResolvedHref(target: string): boolean {
  const trimmed = target.trim();
  if (!trimmed || !noControlChars(trimmed)) return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    return isHttpReference(trimmed);
  }
  return !trimmed.startsWith("//") && !trimmed.startsWith("/\\");
}

function formatExternalRefFallback(href: string) {
  const extRef = parseExternalReference(href);
  if (!extRef) return href;
  const path = extRef.subkey ? `${extRef.key}/${extRef.subkey}` : extRef.key;
  return extRef.anchor ? `${path}#${extRef.anchor}` : path;
}

type ResolvedExtendedRef =
  | { kind: "code"; formatted: string; href: string }
  | { kind: "http"; href: string }
  | { kind: "spec"; href: string }
  | { kind: "ref"; href: string }
  | { kind: "ref-plain"; href: "" }
  | { kind: "unsafe"; href: "" };

export function resolveExtendedRef(
  href: string,
  resolveLink: ResolveLink,
): ResolvedExtendedRef {
  if (!noControlChars(href)) {
    return { kind: "unsafe", href: "" };
  }
  const codeRef = parseCodeReference(href);
  if (codeRef) {
    return { kind: "code", formatted: formatCodeReference(codeRef), href };
  }
  if (isHttpReference(href)) {
    return { kind: "http", href };
  }
  if (parseExternalReference(href)) {
    const target = resolveLink(href);
    if (isSafeResolvedHref(target)) {
      return { kind: "ref", href: target };
    }
    return { kind: "ref-plain", href: "" };
  }
  if (parseSpecReference(href) || isSafeRelativeOrAnchorHref(href)) {
    const target = resolveLink(href);
    if (isSafeResolvedHref(target)) {
      return { kind: "spec", href: target };
    }
  }
  return { kind: "unsafe", href: "" };
}

export function ReferenceLink({
  href,
  resolveLink,
  icon,
  label,
  compactLabel = false,
}: {
  href: string;
  resolveLink: ResolveLink;
  icon?: IconName;
  label: string;
  compactLabel?: boolean;
}) {
  const labels = useContext(LinkLabelsContext);
  const codeNode = renderCodeRef(href, label);
  if (codeNode) return codeNode;
  const resolved = resolveExtendedRef(href, resolveLink);
  if (resolved.kind === "unsafe") {
    return <span>{label}</span>;
  }
  if (resolved.kind === "ref-plain") {
    const fallbackLabel =
      label.trim() && label.trim() !== href
        ? label
        : (labels[href] ?? formatExternalRefFallback(href));
    return (
      <span
        className="external-ref-plain"
        data-external-ref={href}
        title={labels[href] ?? href}
      >
        {fallbackLabel}
      </span>
    );
  }
  const external = resolved.kind === "http";
  const isExternalRef = resolved.kind === "ref";
  const specRef =
    !external && !isExternalRef && parseSpecReference(href) ? href : undefined;
  const externalRefAttr = isExternalRef ? href : undefined;
  const displayLabel = isExternalRef
    ? label.trim() && label.trim() !== href
      ? label
      : (labels[href] ?? formatExternalRefFallback(href))
    : external || compactLabel
      ? label
      : specRefLabel(label, href);
  return (
    <Link
      className={isExternalRef ? "external-ref-link" : undefined}
      data-spec-ref={specRef}
      data-external-ref={externalRefAttr}
      icon={icon}
      href={resolved.href}
      title={external ? href : isExternalRef ? (labels[href] ?? href) : undefined}
      {...externalLinkProps(external)}
    >
      {displayLabel}
    </Link>
  );
}

function glossaryTermHref(
  entry: Pick<GlossaryEntry, "specKey" | "blockId" | "termId">,
  resolveLink: ResolveLink,
): string {
  const anchor = entry.termId
    ? glossaryAnchor(entry.blockId, entry.termId)
    : entry.blockId;
  const base = resolveLink(formatSpecReference(entry.specKey));
  return base.includes("#") ? base : `${base}#${anchor}`;
}

export function GlossaryTermLink({
  entry,
  resolveLink,
  children,
}: {
  entry: GlossaryEntry;
  resolveLink: ResolveLink;
  children: ReactNode;
}) {
  const hint = formatGlossaryHint(entry);
  return (
    <Link
      className="glossary-term"
      href={glossaryTermHref(entry, resolveLink)}
      data-reader-hint={hint}
      title={hint}
    >
      {children}
    </Link>
  );
}

// Compact references in structured fields keep the canonical address available on hover.
export function SpecTargetLink({
  href,
  resolveLink,
  children,
}: {
  href: string;
  resolveLink: ResolveLink;
  children?: ReactNode;
}) {
  const local = useContext(TargetNamesContext);
  const labels = useContext(LinkLabelsContext);
  const codeNode = renderCodeRef(href, children);
  if (codeNode) return codeNode;
  const resolved = resolveExtendedRef(href, resolveLink);
  if (resolved.kind === "unsafe") {
    return <span title={href}>{children ?? href}</span>;
  }
  if (resolved.kind === "http") {
    return (
      <Link title={href} href={resolved.href} {...externalLinkProps(true)}>
        {children ?? href}
      </Link>
    );
  }
  if (resolved.kind === "ref-plain") {
    return (
      <span
        className="external-ref-plain"
        data-external-ref={href}
        title={labels[href] ?? href}
      >
        {children ?? labels[href] ?? formatExternalRefFallback(href)}
      </span>
    );
  }
  if (resolved.kind === "ref") {
    return (
      <Link
        className="external-ref-link"
        data-external-ref={href}
        title={labels[href] ?? href}
        href={resolved.href}
      >
        {children ?? labels[href] ?? formatExternalRefFallback(href)}
      </Link>
    );
  }
  const ref = parseSpecReference(href);
  const fallback = ref?.anchor
    ? `${ref.key} / ${ref.anchor}`
    : (ref?.key ?? href);
  return (
    <Link
      data-spec-ref={ref ? href : undefined}
      title={href}
      href={resolved.href}
    >
      {children ?? local.get(href) ?? labels[href] ?? fallback}
    </Link>
  );
}

export function renderSpecTargetLink(
  resolveLink: ResolveLink,
  href: string | undefined,
  title?: string,
) {
  return href ? (
    <SpecTargetLink href={href} resolveLink={resolveLink}>
      {title}
    </SpecTargetLink>
  ) : (
    title
  );
}

export function SpecRefList({
  refs,
  resolveLink,
}: {
  refs?: readonly string[];
  resolveLink: ResolveLink;
}) {
  if (!refs?.length) return undefined;
  return (
    <ul className="compact-list">
      {[...new Set(refs)].map((href) => (
        <li key={href}>{renderSpecTargetLink(resolveLink, href)}</li>
      ))}
    </ul>
  );
}

export function ReaderLink({
  href,
  resolveLink,
  title,
  children,
}: {
  href: string;
  resolveLink: ResolveLink;
  title?: string;
  children: ReactNode;
}) {
  const hints = useContext(HintsContext);
  const linkLabels = useContext(LinkLabelsContext);
  const glossary = useContext(GlossaryContext);
  if (!href) return <>{children}</>;
  const codeNode = renderCodeRef(href, children, title);
  if (codeNode) return codeNode;
  const isTermLink = href.startsWith(glossaryTermAnchorPrefix);
  const resolved = resolveExtendedRef(href, resolveLink);
  if (resolved.kind === "unsafe") {
    return <span>{children}</span>;
  }
  const external = resolved.kind === "http";
  const isExternalRef =
    resolved.kind === "ref" || resolved.kind === "ref-plain";
  let targetHref = resolved.href;
  let reference = hints.get(href);
  if (isTermLink && !reference) {
    const match = glossary.find(
      (entry) =>
        entry.termId &&
        `#${glossaryAnchor(entry.blockId, entry.termId)}` === href,
    );
    if (!match) return <span>{children}（用語未定義）</span>;
    reference = formatGlossaryHint(match);
    targetHref = glossaryTermHref(match, resolveLink);
  }
  const resolvedLabel =
    href.startsWith(specUriScheme) || href.startsWith(refUriScheme)
      ? linkLabels[href]
      : undefined;
  const specRef = parseSpecReference(href) ? href : undefined;
  const externalRefAttr = isExternalRef ? href : undefined;
  const display =
    resolvedLabel &&
    (children === undefined ||
      children === null ||
      (typeof children === "string" &&
        (!children.trim() || children.trim() === href)))
      ? resolvedLabel
      : children;
  const hint =
    title?.trim() ||
    reference ||
    resolvedLabel ||
    (external ? href : undefined);
  if (resolved.kind === "ref-plain") {
    return (
      <span
        className="external-ref-plain"
        data-reader-hint={hint}
        data-external-ref={externalRefAttr}
        title={hint ?? href}
      >
        {display}
      </span>
    );
  }
  return (
    <Link
      className={
        isTermLink
          ? "glossary-term"
          : isExternalRef
            ? "external-ref-link"
            : undefined
      }
      data-reader-hint={hint}
      data-spec-ref={specRef}
      data-external-ref={externalRefAttr}
      title={hint}
      href={targetHref}
      {...externalLinkProps(external)}
    >
      {display}
    </Link>
  );
}
