'use client';

import { useEffect, useState } from 'react';
import {
  CalendarDays,
  Clock3,
  FilePlus2,
  Keyboard,
  LayoutTemplate,
  Search,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useI18n } from '@/hooks/use-i18n';
import { useNoteActions } from '@/hooks/use-note-actions';
import { apiFetch, errorMessage } from '@/lib/api-client';
import { formatDateTime } from '@/lib/calendar';
import { localToday } from '@/lib/calendar';
import { toast } from '@/stores/toast-store';
import { useUiStore } from '@/stores/ui-store';
import { useWorkspaceStore } from '@/stores/workspace-store';
import type { AppDialogKind } from './TopBar';
import type { NoteTemplateDTO } from '@/lib/types';

interface WelcomeProps {
  onOpenDialog: (dialog: AppDialogKind | null) => void;
}

export function Welcome({ onOpenDialog }: WelcomeProps) {
  const { t, locale, calendar } = useI18n();
  const { createNote, openDaily } = useNoteActions();
  const notes = useWorkspaceStore((state) => state.snapshot?.notes ?? []);
  const openNote = useUiStore((state) => state.openNote);
  const [busy, setBusy] = useState<'note' | 'daily' | string | null>(null);
  const [templates, setTemplates] = useState<NoteTemplateDTO[]>([]);

  useEffect(() => {
    let active = true;
    apiFetch<{ templates: NoteTemplateDTO[] }>('/api/templates')
      .then((result) => {
        if (active) setTemplates(result.templates.slice(0, 4));
      })
      .catch(() => {
        // Templates are optional on the welcome screen.
      });
    return () => {
      active = false;
    };
  }, []);

  const startNote = async () => {
    if (busy) return;
    setBusy('note');
    try {
      await createNote(null);
    } catch (error) {
      toast.error(errorMessage(error, locale));
    } finally {
      setBusy(null);
    }
  };

  const startDaily = async () => {
    if (busy) return;
    setBusy('daily');
    try {
      await openDaily(localToday().date);
    } catch (error) {
      toast.error(errorMessage(error, locale));
    } finally {
      setBusy(null);
    }
  };

  const startFromTemplate = async (templateId: string) => {
    if (busy) return;
    setBusy(`template:${templateId}`);
    try {
      await createNote(null, { templateId });
    } catch (error) {
      toast.error(errorMessage(error, locale));
    } finally {
      setBusy(null);
    }
  };

  const recent = [...notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6);

  return (
    <div className="canvas-dots scrollbar-thin h-full overflow-y-auto bg-surface px-5 py-10">
      <div className="mx-auto w-full max-w-3xl">
        <div className="text-center">
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-[1.4rem] bg-gradient-to-br from-primary to-primary-strong text-white shadow-lg shadow-primary/20">
            <Sparkles className="h-7 w-7" aria-hidden />
          </span>
          <h1 className="mt-5 text-2xl font-extrabold leading-[1.6] text-ink sm:text-3xl">
            {t('welcomeTitle')}
          </h1>
          <p className="mx-auto mt-2.5 max-w-md text-sm leading-8 text-muted">{t('welcomeBody')}</p>

          <div className="mt-6 flex flex-col items-stretch justify-center gap-2.5 sm:flex-row">
            <Button variant="primary" size="md" onClick={() => void startNote()} loading={busy === 'note'}>
              {busy === 'note' ? null : <FilePlus2 className="h-4 w-4" aria-hidden />}
              {t('welcomeCreateNote')}
            </Button>
            <Button variant="secondary" size="md" onClick={() => void startDaily()} loading={busy === 'daily'}>
              {busy === 'daily' ? null : <CalendarDays className="h-4 w-4 text-primary" aria-hidden />}
              {t('welcomeOpenDaily')}
            </Button>
            <Button variant="ghost" size="md" onClick={() => onOpenDialog('search')}>
              <Search className="h-4 w-4 text-primary" aria-hidden />
              {t('welcomeQuickSearch')}
            </Button>
          </div>
        </div>

        <div className="mt-8 grid gap-4 md:grid-cols-2">
          <section className="rounded-2xl border border-line bg-surface/90 p-3 shadow-sm backdrop-blur">
            <div className="mb-2 flex items-center gap-2 px-1">
              <Clock3 className="h-4 w-4 text-primary" aria-hidden />
              <h2 className="text-[13px] font-bold text-ink">{t('welcomeRecent')}</h2>
            </div>
            {recent.length === 0 ? (
              <p className="px-1.5 py-4 text-[12.5px] leading-6 text-muted">{t('welcomeNoRecent')}</p>
            ) : (
              <ul className="space-y-0.5">
                {recent.map((note) => (
                  <li key={note.id}>
                    <button
                      type="button"
                      onClick={() => openNote(note.id)}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-start transition hover:bg-surface-2"
                    >
                      {note.icon ? (
                        <span className="text-[15px] leading-none">{note.icon}</span>
                      ) : note.dailyDate ? (
                        <CalendarDays className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden />
                      )}
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">
                        {note.title || t('untitled')}
                      </span>
                      <span className="shrink-0 text-[11.5px] text-muted tabular-nums">
                        {formatDateTime(note.updatedAt, locale, calendar)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-line bg-surface/90 p-3 shadow-sm backdrop-blur">
            <div className="mb-2 flex items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2">
                <LayoutTemplate className="h-4 w-4 text-primary" aria-hidden />
                <h2 className="text-[13px] font-bold text-ink">{t('welcomeTemplates')}</h2>
              </div>
              <button
                type="button"
                onClick={() => onOpenDialog('templates')}
                className="rounded-lg px-2 py-1 text-[12px] font-medium text-primary hover:bg-primary-soft"
              >
                {t('welcomeManageTemplates')}
              </button>
            </div>
            {templates.length === 0 ? (
              <p className="px-1.5 py-4 text-[12.5px] leading-6 text-muted">{t('templateEmptyTitle')}</p>
            ) : (
              <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {templates.map((template) => (
                  <li key={template.id}>
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void startFromTemplate(template.id)}
                      className="w-full rounded-xl border border-line bg-surface p-2.5 text-start transition hover:border-primary/40 hover:bg-surface-2 disabled:opacity-50"
                    >
                      <span className="block truncate text-[12.5px] font-semibold text-ink">{template.name}</span>
                      <span className="mt-0.5 line-clamp-2 block text-[11.5px] leading-5 text-muted">
                        {template.description || t('templateDefaultName')}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="mx-auto mt-6 flex max-w-md items-start gap-2.5 rounded-2xl border border-line bg-surface/90 px-4 py-3 text-start text-[12px] leading-6 text-muted shadow-sm backdrop-blur">
          <Keyboard className="mt-1 h-4 w-4 shrink-0 text-primary" aria-hidden />
          <p>{t('welcomeTip')}</p>
        </div>
      </div>
    </div>
  );
}
