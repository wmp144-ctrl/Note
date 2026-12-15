import sanitizeHtml from 'sanitize-html';
import { htmlToMarkdown } from './convert';

const ALLOWED_TAGS = [
  'p',
  'br',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'del',
  'strike',
  'blockquote',
  'ul',
  'ol',
  'li',
  'code',
  'pre',
  'a',
  'img',
  'hr',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'colgroup',
  'col',
  'span',
  'div',
  'mark',
  'sub',
  'sup',
];

const SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ALLOWED_TAGS,
  allowedAttributes: {
    a: ['href', 'title', 'target', 'rel', 'data-note-id', 'data-missing', 'class', 'dir', 'style'],
    img: ['src', 'alt', 'title', 'width', 'height', 'class', 'style'],
    code: ['class'],
    pre: ['class', 'dir'],
    ol: ['start', 'dir'],
    ul: ['dir'],
    table: ['class', 'style', 'dir'],
    tr: ['style', 'dir'],
    th: ['colspan', 'rowspan', 'colwidth', 'style', 'dir', 'class'],
    td: ['colspan', 'rowspan', 'colwidth', 'style', 'dir', 'class'],
    col: ['width', 'style'],
    '*': ['dir', 'style', 'class'],
  },
  allowedStyles: {
    '*': {
      'text-align': [/^(left|right|center|justify|start|end)$/],
      'min-width': [/^\d+(\.\d+)?px$/],
      width: [/^\d+(\.\d+)?px$/],
      height: [/^\d+(\.\d+)?px$/],
      direction: [/^(rtl|ltr)$/],
      'background-color': [
        /^#[0-9a-fA-F]{3,8}$/,
        /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\)$/,
        /^transparent$/,
      ],
      color: [
        /^#[0-9a-fA-F]{3,8}$/,
        /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\)$/,
      ],
    },
  },
  allowedClasses: {
    a: ['internal-link', 'is-missing', 'external-link'],
    code: ['language-*'],
    pre: ['code-block'],
    table: ['tiptap-table'],
    '*': ['tiptap-table'],
  },
  allowedSchemes: ['http', 'https', 'mailto', 'tel', 'note'],
  allowedSchemesByTag: {
    a: ['http', 'https', 'mailto', 'tel', 'note'],
    img: ['http', 'https'],
  },
  allowedSchemesAppliedToAttributes: ['href', 'src'],
  allowProtocolRelative: false,
  disallowedTagsMode: 'discard',
  parser: {
    lowerCaseTags: true,
  },
};

/**
 * Sanitizes editor HTML. Relative image URLs (/api/attachments/...) are preserved.
 */
export function sanitizeNoteHtml(html: string): string {
  return sanitizeHtml(html ?? '', SANITIZE_OPTIONS).trim();
}

/**
 * Normalises editor output into the two persisted representations:
 * clean HTML for rendering/export and Markdown for source mode and export.
 */
export function normalizeNoteContent(html: string): { contentHtml: string; contentMarkdown: string } {
  const contentHtml = sanitizeNoteHtml(html);
  const contentMarkdown = htmlToMarkdown(contentHtml);
  return { contentHtml, contentMarkdown };
}
