// biome-ignore-all lint/suspicious/noArrayIndexKey: Read-only ordered Jiku rows and cells can contain repeated text.
import type { BlockOf } from "@jiku-lang/jiku/document";
import { specReference } from "@jiku-lang/jiku/spec-uri";
import { parseMarkdownAssetUrl } from "@jiku-lang/jiku/markdown-images";
import {
  findNonOverlappingTermMatches,
  glossaryAnchor,
} from "@jiku-lang/jiku/glossary-text";
import {
  type InlineMarkdownNode,
  parseInlineMarkdownLines,
} from "@jiku-lang/jiku/inline-markdown";
import {
  parseCodeReference,
  parseExternalReference,
} from "@jiku-lang/jiku/spec-link";
import { parseSpecMarkdown } from "@jiku-lang/jiku/markdown-parser";
import {
  calloutToneLabels,
  formatAvoidWord,
  type GlossaryEntry,
  openQuestionStatusLabels,
} from "@jiku-lang/jiku/presentation";
import {
  Children,
  createContext,
  Fragment,
  memo,
  type ReactNode,
  useContext,
  useMemo,
} from "react";
import Markdown, { defaultUrlTransform, type Options } from "react-markdown";
import {
  GlossaryContext,
  GlossaryTermLink,
  ReaderLink,
  type ResolveLink,
} from "../reader-links";

export type ResolveImage = (asset: string) => string;

const specMarkdownPlugins: Options["remarkPlugins"] = [
  function useSpecMarkdownParser() {
    this.parser = parseSpecMarkdown;
  },
];

function annotateText(
  text: string,
  entries: readonly GlossaryEntry[],
  resolveLink: ResolveLink,
): ReactNode {
  const matches = findNonOverlappingTermMatches(text, entries);
  if (!matches.length) return text;
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let key = 0;
  for (const { start, end, entry } of matches) {
    if (start > cursor) nodes.push(text.slice(cursor, start));
    nodes.push(
      <GlossaryTermLink key={key++} entry={entry} resolveLink={resolveLink}>
        {entry.term}
      </GlossaryTermLink>,
    );
    cursor = end;
  }
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes.length === 1 ? nodes[0] : nodes;
}

function annotateChildren(
  children: ReactNode,
  entries: readonly GlossaryEntry[],
  resolveLink: ResolveLink,
): ReactNode {
  if (!entries.length) return children;
  return Children.map(children, (child, idx) =>
    typeof child === "string" ? (
      <Fragment key={idx}>{annotateText(child, entries, resolveLink)}</Fragment>
    ) : (
      child
    ),
  );
}

function safeInlineUrl(href: string): string {
  return specReference.test(href) ||
    parseExternalReference(href) !== undefined ||
    parseCodeReference(href) !== undefined
    ? href
    : defaultUrlTransform(href);
}

const defaultResolveLink: ResolveLink = (href) => href;

export const InlineRichText = memo(function InlineRichText({
  body,
  resolveLink = defaultResolveLink,
  allowLinks = true,
}: {
  body: string;
  resolveLink?: ResolveLink;
  allowLinks?: boolean;
}) {
  const glossary = useContext(GlossaryContext);
  const lines = parseInlineMarkdownLines(body);
  if (!lines.length) return null;

  function renderNodes(
    nodes: readonly InlineMarkdownNode[],
    insideLink = false,
  ): ReactNode {
    return nodes.map((node, index) => {
      switch (node.type) {
        case "text":
          return (
            <Fragment key={index}>
              {insideLink || !allowLinks
                ? node.value
                : annotateText(node.value, glossary, resolveLink)}
            </Fragment>
          );
        case "code":
          return <code key={index}>{node.value}</code>;
        case "strong":
          return (
            <strong key={index}>
              {renderNodes(node.children, insideLink)}
            </strong>
          );
        case "emphasis":
          return <em key={index}>{renderNodes(node.children, insideLink)}</em>;
        case "link": {
          const href = allowLinks ? safeInlineUrl(node.href) : "";
          if (!href || insideLink) {
            return (
              <Fragment key={index}>{renderNodes(node.children, true)}</Fragment>
            );
          }
          const linkChildren =
            node.children.length === 0
              ? undefined
              : node.children.length === 1 && node.children[0]?.type === "text"
                ? node.children[0].value
                : renderNodes(node.children, true);
          return (
            <ReaderLink
              key={index}
              href={href}
              title={node.title}
              resolveLink={resolveLink}
            >
              {linkChildren}
            </ReaderLink>
          );
        }
        default: {
          node satisfies never;
          return null;
        }
      }
    });
  }

  return lines.map((line, index) => (
    <Fragment key={index}>
      {index > 0 && <br />}
      {renderNodes(line)}
    </Fragment>
  ));
});

const InsideLinkContext = createContext(false);

function RichTextLink({
  href,
  title,
  resolveLink,
  children,
}: {
  href: string;
  title?: string;
  resolveLink: ResolveLink;
  children?: ReactNode;
}) {
  const insideLink = useContext(InsideLinkContext);
  if (insideLink) return <>{children}</>;
  return (
    <InsideLinkContext.Provider value={true}>
      <ReaderLink href={href} title={title} resolveLink={resolveLink}>
        {children}
      </ReaderLink>
    </InsideLinkContext.Provider>
  );
}

const RichTextRenderContext = createContext<{
  glossary: readonly GlossaryEntry[];
  resolveLink: ResolveLink;
  resolveImage?: ResolveImage;
}>({
  glossary: [],
  resolveLink: defaultResolveLink,
});

const markdownUrlTransform: Options["urlTransform"] = (url, key, node) =>
  key === "src" && node?.tagName === "img"
    ? parseMarkdownAssetUrl(url)
      ? url
      : ""
    : safeInlineUrl(url);

const markdownComponents: Options["components"] = {
  a: function MarkdownLink({ href, title, children }) {
    const { resolveLink } = useContext(RichTextRenderContext);
    return (
      <RichTextLink
        href={href ?? ""}
        title={title}
        resolveLink={resolveLink}
      >
        {children}
      </RichTextLink>
    );
  },
  img: function MarkdownImage({ src, alt }) {
    const { resolveImage } = useContext(RichTextRenderContext);
    const asset = src ? parseMarkdownAssetUrl(src) : null;
    const trimmedAlt = alt?.trim() ?? "";
    if (!asset || !trimmedAlt || !resolveImage) return null;
    return (
      <img
        className="inline-attachment"
        src={resolveImage(asset)}
        alt={trimmedAlt}
        loading="lazy"
        decoding="async"
      />
    );
  },
  p: function MarkdownParagraph({ children }) {
    const { glossary, resolveLink } = useContext(RichTextRenderContext);
    return <p>{annotateChildren(children, glossary, resolveLink)}</p>;
  },
  li: function MarkdownListItem({ children, className }) {
    const { glossary, resolveLink } = useContext(RichTextRenderContext);
    return (
      <li className={className}>
        {annotateChildren(children, glossary, resolveLink)}
      </li>
    );
  },
  table: function MarkdownTable({ children }) {
    return (
      <div className="scroll">
        <table>{children}</table>
      </div>
    );
  },
  th: function MarkdownHeaderCell({ children, style }) {
    const { glossary, resolveLink } = useContext(RichTextRenderContext);
    return (
      <th scope="col" style={style}>
        {annotateChildren(children, glossary, resolveLink)}
      </th>
    );
  },
  td: function MarkdownDataCell({ children, style }) {
    const { glossary, resolveLink } = useContext(RichTextRenderContext);
    return (
      <td style={style}>{annotateChildren(children, glossary, resolveLink)}</td>
    );
  },
};

const plainRichTextUnsafePattern =
  /[\0\r\n\t`*_[\]<>\\~#!|&:=+\-@]|^\s|\s$|^\d+[.)](?:\s|$)|www\.|[a-z0-9]\.[a-z]/i;

function isPlainSingleParagraph(body: string): boolean {
  return body.length > 0 && !plainRichTextUnsafePattern.test(body);
}

export const RichText = memo(function RichText({
  body,
  resolveLink,
  resolveImage,
}: {
  body: string;
  resolveLink: ResolveLink;
  resolveImage?: ResolveImage;
}) {
  const glossary = useContext(GlossaryContext);
  const renderContextValue = useMemo(
    () => ({ glossary, resolveLink, resolveImage }),
    [glossary, resolveLink, resolveImage],
  );
  if (isPlainSingleParagraph(body)) {
    return <p>{annotateText(body, glossary, resolveLink)}</p>;
  }
  return (
    <RichTextRenderContext.Provider value={renderContextValue}>
      <Markdown
        skipHtml
        remarkPlugins={specMarkdownPlugins}
        urlTransform={markdownUrlTransform}
        components={markdownComponents}
      >
        {body}
      </Markdown>
    </RichTextRenderContext.Provider>
  );
});
export function MarkdownBlock({
  block,
  resolveLink,
  resolveImage,
}: {
  block: BlockOf<"markdown">;
  resolveLink: ResolveLink;
  resolveImage?: ResolveImage;
}) {
  return (
    <RichText
      body={block.body}
      resolveLink={resolveLink}
      resolveImage={resolveImage}
    />
  );
}
export function TableBlock({
  block,
  resolveLink,
}: {
  block: BlockOf<"table">;
  resolveLink: ResolveLink;
}) {
  return (
    <div className="scroll">
      <table>
        {block.caption && <caption>{block.caption}</caption>}
        <thead>
          <tr>
            {block.columns.map((c, i) => (
              <th key={i} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j}>
                  <InlineRichText body={cell} resolveLink={resolveLink} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function CalloutBlock({
  block,
  resolveLink,
  resolveImage,
}: {
  block: BlockOf<"callout">;
  resolveLink: ResolveLink;
  resolveImage?: ResolveImage;
}) {
  return (
    <aside className={`callout ${block.tone}`}>
      <strong>{calloutToneLabels[block.tone]}</strong>
      <RichText
        body={block.body}
        resolveLink={resolveLink}
        resolveImage={resolveImage}
      />
    </aside>
  );
}
export function LinksBlock({
  block,
  resolveLink,
}: {
  block: BlockOf<"links">;
  resolveLink: ResolveLink;
}) {
  return (
    <ul className="references">
      {block.items.map((item, i) => (
        <li key={i}>
          <ReaderLink
            href={item.href}
            title={item.description}
            resolveLink={resolveLink}
          >
            {item.title}
          </ReaderLink>
          {item.description && <span>{item.description}</span>}
        </li>
      ))}
    </ul>
  );
}
export function QuestionsBlock({
  block,
}: {
  block: BlockOf<"open_questions">;
}) {
  return (
    <ul className="questions">
      {block.items.map((item, i) => (
        <li key={i}>
          <span className={`status ${item.status}`}>
            {openQuestionStatusLabels[item.status]}
          </span>
          <div>
            {item.question}
            {item.context && <small>背景　{item.context}</small>}
            {item.interim && <small>暫定扱い　{item.interim}</small>}
            {item.owner && <small>担当　{item.owner}</small>}
          </div>
        </li>
      ))}
    </ul>
  );
}
export function GlossaryBlock({
  block,
  scope,
}: {
  block: BlockOf<"glossary_items">;
  scope?: string;
}) {
  return (
    <dl className="glossary">
      {block.items.map((item, i) => (
        <div
          key={i}
          id={
            item.id &&
            (scope
              ? `${scope}:${glossaryAnchor(block.id, item.id)}`
              : glossaryAnchor(block.id, item.id))
          }
        >
          <dt>{item.term}</dt>
          <dd>
            {item.definition}
            {item.code_names?.length ? (
              <small>
                {"コード上の名前　"}
                {[...new Set(item.code_names)].map((name, idx) => (
                  <Fragment key={idx}>
                    {idx > 0 && "、"}
                    <code>{name}</code>
                  </Fragment>
                ))}
              </small>
            ) : null}
            {item.aliases?.length ? (
              <small>別名　{item.aliases.join("、")}</small>
            ) : null}
            {item.avoid?.length ? (
              <small>
                {"使用を避ける表記　"}
                {item.avoid
                  .map((word) => formatAvoidWord(word, item.avoid_notes))
                  .join("、")}
              </small>
            ) : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}
