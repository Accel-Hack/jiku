import { Disclosure, Link } from "@jiku-lang/jiku/ui";
import { groupMenuBlocks } from "../document-navigation";
import type { SpecDocument } from "@jiku-lang/jiku/document";

export function DocumentMenu({
  spec,
  onNavigate,
  pageUrl = "",
  currentHash,
}: {
  spec: SpecDocument;
  pageUrl?: string;
  currentHash?: string;
  onNavigate?: () => void;
}) {
  const groups = groupMenuBlocks(spec.blocks);
  return (
    <nav className="document-menu" aria-label="ページ内の目次">
      <h2>このページの目次</h2>
      {Array.from(groups, ([name, blocks]) => {
        const list = (
          <ol key={name ?? ""}>
            {blocks.map((block) => (
              <li key={block.id} value={block.number}>
                <Link
                  href={`${pageUrl}#${block.id}`}
                  onClick={onNavigate}
                  aria-current={
                    currentHash === "#" + block.id ? "location" : undefined
                  }
                >
                  {block.title}
                </Link>
              </li>
            ))}
          </ol>
        );
        return name ? (
          <Disclosure key={name} open summary={name}>
            {list}
          </Disclosure>
        ) : (
          <div key="">{list}</div>
        );
      })}
    </nav>
  );
}
