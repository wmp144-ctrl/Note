'use client';

import { useEffect, useRef } from 'react';
import { EditorContent, useEditor, type Editor, type JSONContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import Link from '@tiptap/extension-link';
import Image from '@tiptap/extension-image';
import Placeholder from '@tiptap/extension-placeholder';
import { NegarTable, NegarTableCell, NegarTableHeader, NegarTableRow, parseTabularText, pasteTableData } from './extensions/table';
import { useI18n } from '@/hooks/use-i18n';
import { InternalLink } from './extensions/internal-link';
import { TextDirection } from './extensions/text-direction';
import { CollapsibleSection, FootnoteRef, HighlightedCodeBlock } from './extensions/advanced';
import type { EditorMode, TiptapDoc } from '@/lib/types';

interface NoteEditorProps {
  initialHtml: string;
  /** Enriched Tiptap JSON from the server; preferred over initialHtml so live link labels are shown. */
  initialContent?: TiptapDoc | null;
  mode: EditorMode;
  onEditor: (editor: Editor | null) => void;
  onDirty: () => void;
  onInternalLinkClick: (noteId: string, missing: boolean) => void;
}

/**
 * Cleans HTML coming from external apps before Tiptap parses it.
 * Scripts/iframes and inline styles are removed; semantic tags (headings, lists,
 * tables, links, images) and internal link data attributes are preserved.
 */
function cleanPastedHtml(html: string): string {
  try {
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    parsed
      .querySelectorAll('script, style, meta, link, noscript, iframe, object, embed, template')
      .forEach((element) => element.remove());
    parsed.querySelectorAll('*').forEach((element) => {
      for (const attribute of Array.from(element.attributes)) {
        const name = attribute.name.toLowerCase();
        if (name.startsWith('on')) {
          element.removeAttribute(attribute.name);
          continue;
        }
        if (name === 'style') {
          element.removeAttribute(attribute.name);
          continue;
        }
        if (name === 'class' && !/^language-/.test(attribute.value)) {
          element.removeAttribute(attribute.name);
        }
      }
    });
    return parsed.body.innerHTML;
  } catch {
    return html;
  }
}

export function NoteEditor({
  initialHtml,
  initialContent,
  mode,
  onEditor,
  onDirty,
  onInternalLinkClick,
}: NoteEditorProps) {
  const { t, dir } = useI18n();
  const modeRef = useRef<EditorMode>(mode);
  // Keep a ref so paste handling can access the current editor instance.
  const onDirtyRef = useRef(onDirty);
  const onLinkClickRef = useRef(onInternalLinkClick);
  const onEditorRef = useRef(onEditor);
  const editorRef = useRef<Editor | null>(null);

  modeRef.current = mode;
  onDirtyRef.current = onDirty;
  onLinkClickRef.current = onInternalLinkClick;
  onEditorRef.current = onEditor;

  const editor = useEditor({
    immediatelyRender: false,
    editable: mode === 'edit',
    content: (initialContent ?? initialHtml ?? '') as JSONContent | string,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4] },
        codeBlock: false,
      }),
      HighlightedCodeBlock.configure({ HTMLAttributes: { class: 'code-block', dir: 'ltr' } }),
      CollapsibleSection,
      FootnoteRef,
      Underline,
      Link.configure({
        openOnClick: false,
        autolink: true,
        linkOnPaste: true,
        protocols: ['http', 'https', 'mailto', 'tel'],
        HTMLAttributes: {
          class: 'external-link',
          rel: 'noopener noreferrer nofollow',
          target: '_blank',
        },
      }),
      Image.configure({
        inline: false,
        allowBase64: false,
        HTMLAttributes: { loading: 'lazy', decoding: 'async' },
      }),
      NegarTable.configure({
        resizable: true,
        allowTableNodeSelection: true,
        HTMLAttributes: { class: 'tiptap-table' },
      }),
      NegarTableRow,
      NegarTableHeader,
      NegarTableCell,
      Placeholder.configure({
        placeholder: t('editorPlaceholder'),
      }),
      InternalLink,
      TextDirection,
    ],
    editorProps: {
      attributes: {
        class: 'focus:outline-none',
      },
      transformPastedHTML(html) {
        return cleanPastedHtml(html);
      },
      handlePaste(_view, event) {
        const clipboard = event.clipboardData;
        if (!clipboard) return false;
        const html = clipboard.getData('text/html');
        const text = clipboard.getData('text/plain');
        // Spreadsheet / table data pasted as plain text: fill cells from the caret cell
        // (or create a new table when the caret is outside a table).
        if ((!html || !/<table/i.test(html)) && text && /[\t\n]/.test(text)) {
          const parsed = parseTabularText(text);
          const activeEditor = editorRef.current;
          if (parsed && activeEditor) {
            if (activeEditor.isActive('table')) {
              event.preventDefault();
              return pasteTableData(activeEditor, parsed);
            }
            if (parsed.cols >= 2 && parsed.rows.length >= 2) {
              event.preventDefault();
              const headRow = parsed.rows[0].map((cell) => ({
                type: 'tableHeader',
                content: [{ type: 'paragraph', content: cell ? [{ type: 'text', text: cell }] : [] }],
              }));
              const bodyRows = parsed.rows.slice(1).map((row) => ({
                type: 'tableRow',
                content: Array.from({ length: parsed.cols }, (_, i) => ({
                  type: 'tableCell',
                  content: [{ type: 'paragraph', content: row[i] ? [{ type: 'text', text: row[i] }] : [] }],
                })),
              }));
              activeEditor
                .chain()
                .focus()
                .insertContent({
                  type: 'table',
                  content: [{ type: 'tableRow', content: headRow }, ...bodyRows],
                })
                .run();
              return true;
            }
          }
        }
        return false;
      },
      handleClick(_view, _pos, event) {
        const target = event.target as HTMLElement | null;
        if (!target) return false;
        const internal = target.closest('a[data-note-id]') as HTMLElement | null;
        if (internal) {
          event.preventDefault();
          const noteId = internal.getAttribute('data-note-id') || '';
          if (noteId) {
            onLinkClickRef.current(noteId, internal.getAttribute('data-missing') === 'true');
          }
          return true;
        }
        const anchor = target.closest('a[href]') as HTMLAnchorElement | null;
        if (anchor) {
          const href = anchor.getAttribute('href') || '';
          const editing = modeRef.current === 'edit';
          const withModifier = event.metaKey || event.ctrlKey;
          if ((!editing || withModifier) && /^(https?:|mailto:|tel:)/i.test(href)) {
            event.preventDefault();
            window.open(href, '_blank', 'noopener,noreferrer');
            return true;
          }
        }
        return false;
      },
    },
    onUpdate() {
      onDirtyRef.current();
    },
  });

  useEffect(() => {
    editorRef.current = editor ?? null;
    onEditorRef.current(editor ?? null);
    return () => {
      editorRef.current = null;
      onEditorRef.current(null);
    };
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(mode === 'edit', false);
  }, [editor, mode]);

  return (
    <div className="note-editor" dir={dir}>
      <EditorContent editor={editor} />
    </div>
  );
}
