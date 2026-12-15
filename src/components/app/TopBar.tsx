'use client';

import { useState } from 'react';
import {
  CalendarDays,
  Languages,
  Moon,
  NotebookPen,
  PanelLeft,
  PanelRight,
  Settings,
  Sun,
  Table2,
  Tags,
  Trash2,
  Workflow,
} from 'lucide-react';
import { Tip } from '@/components/ui/Tooltip';
import { useI18n } from '@/hooks/use-i18n';
import { apiFetch, errorMessage } from '@/lib/api-client';
import { applySettingsToDocument } from '@/lib/apply-settings';
import { toast } from '@/stores/toast-store';
import { useUiStore } from '@/stores/ui-store';
import { useWorkspaceStore } from '@/stores/workspace-store';
import type { ThemeKind, UserSettingsDTO } from '@/lib/types';

export type AppDialogKind = 'daily' | 'trash' | 'settings' | 'tags' | 'bases' | 'canvas';

interface TopBarProps {
  onOpenDialog: (dialog: AppDialogKind) => void;
}

export function TopBar({ onOpenDialog }: TopBarProps) {
  const { t, locale } = useI18n();
  const trashCount = useWorkspaceStore((state) => state.snapshot?.trashCount ?? 0);
  const workspaceName = useWorkspaceStore((state) => state.snapshot?.workspace.name ?? '');
  const theme = useWorkspaceStore((state) => state.snapshot?.settings.theme ?? 'light');
  const treeVisible = useUiStore((state) => state.treeVisible);
  const infoVisible = useUiStore((state) => state.infoVisible);
  const mobilePanel = useUiStore((state) => state.mobilePanel);
  const [switchingLocale, setSwitchingLocale] = useState(false);
  const [switchingTheme, setSwitchingTheme] = useState(false);

  const isDesktop = () => typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches;

  const handleTreeToggle = () => {
    const ui = useUiStore.getState();
    if (isDesktop()) ui.toggleTree();
    else ui.setMobilePanel(ui.mobilePanel === 'tree' ? 'none' : 'tree');
  };

  const handleInfoToggle = () => {
    const ui = useUiStore.getState();
    if (isDesktop()) ui.toggleInfo();
    else ui.setMobilePanel(ui.mobilePanel === 'info' ? 'none' : 'info');
  };

  const toggleLocale = async () => {
    if (switchingLocale) return;
    setSwitchingLocale(true);
    try {
      const next = locale === 'fa' ? 'en' : 'fa';
      const settings = await apiFetch<UserSettingsDTO>('/api/settings', {
        method: 'PUT',
        body: { locale: next },
      });
      useWorkspaceStore.getState().setSettings(settings);
      toast.success(t('settingsSavedToast'));
    } catch (error) {
      toast.error(errorMessage(error, locale));
    } finally {
      setSwitchingLocale(false);
    }
  };

  const toggleTheme = async () => {
    if (switchingTheme) return;
    const current = useWorkspaceStore.getState().snapshot?.settings;
    if (!current) return;
    setSwitchingTheme(true);
    const nextTheme: ThemeKind = current.theme === 'dark' ? 'light' : 'dark';
    const optimistic: UserSettingsDTO = { ...current, theme: nextTheme };
    useWorkspaceStore.getState().setSettings(optimistic);
    applySettingsToDocument(optimistic);
    try {
      const settings = await apiFetch<UserSettingsDTO>('/api/settings', {
        method: 'PUT',
        body: { theme: nextTheme },
      });
      useWorkspaceStore.getState().setSettings(settings);
      applySettingsToDocument(settings);
    } catch (error) {
      useWorkspaceStore.getState().setSettings(current);
      applySettingsToDocument(current);
      toast.error(errorMessage(error, locale));
    } finally {
      setSwitchingTheme(false);
    }
  };

  const treeActive = mobilePanel === 'tree' ? true : treeVisible && mobilePanel === 'none';
  const infoActive = mobilePanel === 'info' ? true : infoVisible && mobilePanel === 'none';

  const iconButton =
    'relative flex h-9 w-9 items-center justify-center rounded-xl text-muted transition hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20';
  const textButton =
    'flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-ink/80 transition hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20';

  return (
    <header className="no-print relative z-30 flex h-[52px] shrink-0 items-center gap-1 border-b border-line bg-surface px-2 sm:gap-1.5 sm:px-4">
      <Tip label={t('toggleTree')}>
        <button
          type="button"
          onClick={handleTreeToggle}
          aria-label={t('toggleTree')}
          aria-pressed={treeActive}
          className={`${iconButton} ${treeActive ? 'bg-primary-soft text-primary-strong' : ''}`}
        >
          <PanelRight className="h-4.5 w-4.5 rtl:block ltr:hidden" aria-hidden />
          <PanelLeft className="hidden h-4.5 w-4.5 ltr:block" aria-hidden />
        </button>
      </Tip>

      <div className="mx-1 flex min-w-0 items-center gap-2.5">
        <span className="flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-[#0b5d57] text-white shadow-sm">
          <NotebookPen className="h-4.5 w-4.5" aria-hidden />
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[15px] font-extrabold leading-5 tracking-tight text-ink">{t('appName')}</span>
            {workspaceName ? (
              <span className="hidden max-w-[180px] truncate rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-medium text-muted xl:inline-block">
                {workspaceName}
              </span>
            ) : null}
          </div>
          <p className="hidden truncate text-[10px] leading-4 text-muted sm:block">{t('appTagline')}</p>
        </div>
      </div>

      <div className="ms-auto flex items-center gap-0.5 sm:gap-1">
        <Tip label={t('bases')}>
          <button
            type="button"
            onClick={() => onOpenDialog('bases')}
            aria-label={t('bases')}
            className={textButton}
          >
            <Table2 className="h-4.5 w-4.5 text-primary" aria-hidden />
            <span className="hidden md:inline">{t('bases')}</span>
          </button>
        </Tip>

        <Tip label={t('canvases')}>
          <button
            type="button"
            onClick={() => onOpenDialog('canvas')}
            aria-label={t('canvases')}
            className={textButton}
          >
            <Workflow className="h-4.5 w-4.5 text-primary" aria-hidden />
            <span className="hidden md:inline">{t('canvases')}</span>
          </button>
        </Tip>

        <span className="mx-0.5 hidden h-5 w-px bg-line sm:block" aria-hidden />

        <Tip label={t('dailyNotes')}>
          <button
            type="button"
            onClick={() => onOpenDialog('daily')}
            aria-label={t('dailyNotes')}
            className="flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-ink/80 transition hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20"
          >
            <CalendarDays className="h-4.5 w-4.5 text-primary" aria-hidden />
            <span className="hidden lg:inline">{t('dailyNotes')}</span>
          </button>
        </Tip>

        <Tip label={t('trash')}>
          <button
            type="button"
            onClick={() => onOpenDialog('trash')}
            aria-label={`${t('trash')}${trashCount > 0 ? ` (${trashCount})` : ''}`}
            className={iconButton}
          >
            <Trash2 className="h-4.5 w-4.5" aria-hidden />
            {trashCount > 0 ? (
              <span className="absolute -end-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[9px] font-bold leading-none text-white">
                {trashCount > 99 ? '99+' : trashCount}
              </span>
            ) : null}
          </button>
        </Tip>

        <Tip label={t('tagsManager')}>
          <button
            type="button"
            onClick={() => onOpenDialog('tags')}
            aria-label={t('tagsManager')}
            className={iconButton}
          >
            <Tags className="h-4.5 w-4.5" aria-hidden />
          </button>
        </Tip>

        <Tip label={t('toggleTheme')}>
          <button
            type="button"
            onClick={() => void toggleTheme()}
            disabled={switchingTheme}
            aria-label={t('toggleTheme')}
            aria-pressed={theme === 'dark'}
            className={iconButton}
          >
            {theme === 'dark' ? <Sun className="h-4.5 w-4.5" aria-hidden /> : <Moon className="h-4.5 w-4.5" aria-hidden />}
          </button>
        </Tip>

        <Tip label={`${t('settingsLanguage')} — ${locale === 'fa' ? 'English' : 'فارسی'}`}>
          <button
            type="button"
            onClick={() => void toggleLocale()}
            disabled={switchingLocale}
            aria-label={t('settingsLanguage')}
            className="flex h-9 min-w-9 items-center justify-center gap-1 rounded-xl px-2 text-[11px] font-bold text-muted transition hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 disabled:opacity-50"
          >
            <Languages className="h-4 w-4" aria-hidden />
            <span>{locale === 'fa' ? 'EN' : 'فا'}</span>
          </button>
        </Tip>

        <Tip label={t('settings')}>
          <button
            type="button"
            onClick={() => onOpenDialog('settings')}
            aria-label={t('settings')}
            className={iconButton}
          >
            <Settings className="h-4.5 w-4.5" aria-hidden />
          </button>
        </Tip>

        <span className="mx-0.5 hidden h-5 w-px bg-line sm:block" aria-hidden />

        <Tip label={t('toggleInfo')}>
          <button
            type="button"
            onClick={handleInfoToggle}
            aria-label={t('toggleInfo')}
            aria-pressed={infoActive}
            className={`${iconButton} ${infoActive ? 'bg-primary-soft text-primary-strong' : ''}`}
          >
            <PanelLeft className="h-4.5 w-4.5 rtl:block ltr:hidden" aria-hidden />
            <PanelRight className="hidden h-4.5 w-4.5 ltr:block" aria-hidden />
          </button>
        </Tip>
      </div>
    </header>
  );
}
