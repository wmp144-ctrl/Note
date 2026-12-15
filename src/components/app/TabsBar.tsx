'use client';

import { CalendarDays, FileText, X } from 'lucide-react';
import { useI18n } from '@/hooks/use-i18n';
import { useUiStore } from '@/stores/ui-store';
import { useWorkspaceStore } from '@/stores/workspace-store';

export function TabsBar() {
  const { t } = useI18n();
  const tabs = useUiStore((state) => state.tabs);
  const activeNoteId = useUiStore((state) => state.activeNoteId);
  const setActiveNote = useUiStore((state) => state.setActiveNote);
  const closeTab = useUiStore((state) => state.closeTab);
  const notes = useWorkspaceStore((state) => state.snapshot?.notes);

  if (tabs.length === 0) return null;

  return (
    <div
      className="no-print flex h-11 shrink-0 items-end gap-1 overflow-x-auto border-b border-line bg-surface-2/70 px-2 pt-2 sm:px-3"
      role="tablist"
      aria-label={t('appName')}
    >
      {tabs.map((tab) => {
        const summary = notes?.find((note) => note.id === tab.noteId);
        const title = summary?.title || t('untitled');
        const isActive = tab.noteId === activeNoteId;
        return (
          <div
            key={tab.noteId}
            className={`group flex h-9 max-w-[220px] min-w-[140px] shrink-0 items-center gap-1 rounded-t-xl border border-b-0 px-1 transition-colors ${
              isActive
                ? 'border-line bg-surface text-ink'
                : 'border-transparent bg-transparent text-muted hover:bg-surface/60 hover:text-ink'
            }`}
          >
            <button
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveNote(tab.noteId)}
              className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg px-2 py-1.5 text-start text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-primary/20"
              title={title}
            >
              {summary?.dailyDate ? (
                <CalendarDays className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
              ) : (
                <FileText className={`h-3.5 w-3.5 shrink-0 ${isActive ? 'text-primary' : ''}`} aria-hidden />
              )}
              <span className="truncate">{title}</span>
            </button>
            <button
              type="button"
              onClick={() => closeTab(tab.noteId)}
              aria-label={`${t('tabClose')}: ${title}`}
              title={t('tabClose')}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted opacity-60 transition hover:bg-surface-2 hover:text-ink hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 group-hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          </div>
        );
      })}
    </div>
  );
}
