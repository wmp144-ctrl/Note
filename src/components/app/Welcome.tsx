'use client';

import { useState } from 'react';
import { CalendarDays, FilePlus2, Keyboard, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useI18n } from '@/hooks/use-i18n';
import { useNoteActions } from '@/hooks/use-note-actions';
import { errorMessage } from '@/lib/api-client';
import { localToday } from '@/lib/calendar';
import { toast } from '@/stores/toast-store';

export function Welcome() {
  const { t, locale } = useI18n();
  const { createNote, openDaily } = useNoteActions();
  const [busy, setBusy] = useState<'note' | 'daily' | null>(null);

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

  return (
    <div className="canvas-dots flex h-full items-center justify-center overflow-y-auto bg-surface px-5 py-10">
      <div className="w-full max-w-lg text-center">
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-[1.4rem] bg-gradient-to-br from-primary to-[#0b5d57] text-white shadow-lg shadow-primary/20">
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
        </div>

        <div className="mx-auto mt-8 flex max-w-md items-start gap-2.5 rounded-2xl border border-line bg-surface/90 px-4 py-3 text-start text-[11px] leading-6 text-muted shadow-sm backdrop-blur">
          <Keyboard className="mt-1 h-4 w-4 shrink-0 text-primary" aria-hidden />
          <p>{t('welcomeTip')}</p>
        </div>
      </div>
    </div>
  );
}
