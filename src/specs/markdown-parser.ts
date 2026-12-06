import { fromMarkdown, type Options } from "mdast-util-from-markdown";
import { gfmAutolinkLiteralFromMarkdown } from "mdast-util-gfm-autolink-literal";
import { gfmTableFromMarkdown } from "mdast-util-gfm-table";
import { gfmTaskListItemFromMarkdown } from "mdast-util-gfm-task-list-item";
import { gfmAutolinkLiteral } from "micromark-extension-gfm-autolink-literal";
import { gfmTable } from "micromark-extension-gfm-table";
import { gfmTaskListItem } from "micromark-extension-gfm-task-list-item";

const specMarkdownExtensions = {
  extensions: [gfmTable(), gfmTaskListItem(), gfmAutolinkLiteral()],
  mdastExtensions: [
    gfmTableFromMarkdown(),
    gfmTaskListItemFromMarkdown(),
    gfmAutolinkLiteralFromMarkdown(),
    {
      exit: {
        tableRow(token) {
          const row = this.stack.at(-1);
          this.exit(token);
          const table = this.stack.at(-1);
          // GFM ignores cells beyond the header width, including their links and images.
          if (
            row?.type === "tableRow" &&
            table?.type === "table" &&
            table.align
          ) {
            row.children.splice(table.align.length);
          }
        },
      },
    },
  ],
} satisfies Options;

export function parseSpecMarkdown(body: string) {
  return fromMarkdown(body, specMarkdownExtensions);
}
