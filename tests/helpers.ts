import type { SaveNoteInput } from '@/lib/services/notes';
import type { TiptapDoc, TiptapNode } from '@/lib/types';

export function docWithText(text = 'متن نمونه'): TiptapDoc {
  return {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text }] },
    ],
  };
}

export function richDoc(linkNoteId?: string): TiptapDoc {
  return {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'عنوان اصلی' }] },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'متن ' },
          { type: 'text', marks: [{ type: 'bold' }], text: 'پررنگ' },
          { type: 'text', text: ' و انگلیسی (English) در کنار فارسی.' },
        ],
      },
      {
        type: 'bulletList',
        content: [
          { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'مورد اول' }] }] },
          { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'مورد دوم' }] }] },
        ],
      },
      {
        type: 'codeBlock',
        attrs: { language: 'ts' },
        content: [{ type: 'text', text: 'const x = 1;\nconsole.log(x);' }],
      },
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'ستون' }] }] },
              { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'مقدار' }] }] },
            ],
          },
          {
            type: 'tableRow',
            content: [
              { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'کلید' }] }] },
              { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '۱۲۳' }] }] },
            ],
          },
        ],
      },
      ...(linkNoteId
        ? [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: 'به ' },
                { type: 'internalLink', attrs: { noteId: linkNoteId, label: 'عنوان قدیمی', missing: false } },
                { type: 'text', text: ' مراجعه کنید.' },
              ],
            } satisfies TiptapNode,
          ]
        : []),
    ],
  };
}

export function richHtml(linkNoteId?: string, linkLabel = 'عنوان قدیمی'): string {
  return [
    '<h2>عنوان اصلی</h2>',
    '<p>متن <strong>پررنگ</strong> و انگلیسی (English) در کنار فارسی.</p>',
    '<ul><li><p>مورد اول</p></li><li><p>مورد دوم</p></li></ul>',
    '<pre><code class="language-ts">const x = 1;\nconsole.log(x);</code></pre>',
    '<table class="tiptap-table"><tbody><tr><th><p>ستون</p></th><th><p>مقدار</p></th></tr><tr><td><p>کلید</p></td><td><p>۱۲۳</p></td></tr></tbody></table>',
    linkNoteId
      ? `<p>به <a href="note://${linkNoteId}" data-note-id="${linkNoteId}" data-missing="false" class="internal-link">${linkLabel}</a> مراجعه کنید.</p>`
      : '',
  ].join('');
}

export function saveInput(
  baseVersion: number,
  options?: { title?: string; linkNoteId?: string; linkLabel?: string; saveType?: 'manual' | 'autosave'; force?: boolean },
): SaveNoteInput {
  const linkNoteId = options?.linkNoteId;
  return {
    title: options?.title ?? 'یادداشت آزمایشی',
    contentJson: richDoc(linkNoteId) as unknown as Record<string, unknown>,
    contentHtml: richHtml(linkNoteId, options?.linkLabel),
    baseVersion,
    saveType: options?.saveType ?? 'autosave',
    force: options?.force,
  };
}
