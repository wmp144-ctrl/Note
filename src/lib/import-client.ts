'use client';

import { generateJSON } from '@tiptap/html';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { editorHtmlToMarkdown, markdownToHtml } from '@/lib/markdown/client';
import {
  NegarTable,
  NegarTableCell,
  NegarTableHeader,
  NegarTableRow,
} from '@/components/editor/extensions/table';
import type { TiptapDoc } from '@/lib/types';

/** Tiptap extensions needed to turn imported Markdown HTML into a document JSON. */
const importExtensions = [
  StarterKit,
  Image,
  NegarTable,
  NegarTableRow,
  NegarTableHeader,
  NegarTableCell,
];

/** Converts a Markdown file body into the (json, html, markdown) triple expected by the import API. */
export function markdownToImportPayload(markdown: string): {
  contentJson: Record<string, unknown>;
  contentHtml: string;
  contentMarkdown: string;
} {
  const html = markdownToHtml(markdown);
  const json = generateJSON(html, importExtensions) as TiptapDoc;
  const contentJson = json as unknown as Record<string, unknown>;
  const contentHtml = html;
  const contentMarkdown = editorHtmlToMarkdown(html);
  return { contentJson, contentHtml, contentMarkdown };
}
