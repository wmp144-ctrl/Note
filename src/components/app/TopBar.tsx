'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  CalendarDays,
  Command,
  FileText,
  Languages,
  LayoutTemplate,
  Monitor,
  Moon,
  MoreHorizontal,
  NotebookPen,
  PanelLeft,
  PanelRight,
  Search,
  Settings,
  Sun,
  Table2,
  Tags,
  Trash2,
  Workflow,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/Dropdown';
import { Tip } from '@/components/ui/Tooltip';
import { useI18n } from '@/hooks/use-i18n';
import { apiFetch, errorMessage } from '@/lib/api-client';
import { applySettingsToDocument, nextThemeMode, resolveTheme } from '@/lib/apply-settings';
import { cn, withViewTransition } from '@/lib/utils';
import { toast } from '@/stores/toast-store';
import { useUiStore } from '@/stores/ui-store';
import { useWorkspaceStore } from '@/stores/workspace-store';
import type { ReminderDTO, ThemeKind, UserSettingsDTO } from '@/lib/types';

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function ReminderBell() {
  const { t, locale } = useI18n();
  const [reminders, setReminders] = useState<ReminderDTO[]>([]);
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());

  const keyFor = (item: ReminderDTO) => `${item.noteId}:${item.kind}:${item.label}`;

  const load = useCallback(async () => {
    try {
      const result = await apiFetch<{ reminders: ReminderDTO[] }>('/api/reminders');
      let stored: string[] = [];
      try {
        const raw = window.localStorage.getItem(`negar-reminders-${todayKey()}`);
        stored = raw ? (JSON.parse(raw) as string[]) : [];
      } catch {
        stored = [];
      }
      const set = new Set(stored);
      setDismissed(set);
      const active = result.reminders;
      setReminders(active);
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        for (const item of active) {
          if (!set.has(keyFor(item)) && !localStorage.getItem(`negar-reminder-shown-${todayKey()}-${keyFor(item)}`)) {
            try {
              new Notification(`${t('reminderTitle')}: ${item.title}`, {
                body: item.kind === 'property' ? item.label : t('reminderDue'),
              });
              localStorage.setItem(`negar-reminder-shown-${todayKey()}-${keyFor(item)}`, '1');
            } catch {
              // Browser notification is optional.
            }
          }
        }
      }
    } catch {
      // Non-critical background poll.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 60_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const visible = reminders.filter((item) => !dismissed.has(keyFor(item)));

  const dismiss = (item: ReminderDTO) => {
    const next = new Set(dismissed);
    next.add(keyFor(item));
    setDismissed(next);
    try {
      window.localStorage.setItem(`negar-reminders-${todayKey()}`, JSON.stringify([...next]));
    } catch {
      // Ignore storage errors.
    }
  };

  return (
    <div className="relative">
      <Tip label={t('reminderTitle')}>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-label={t('reminderTitle')}
          aria-expanded={open}
          className="relative flex h-9 w-9 items-center justify-center rounded-xl text-muted transition hover:bg-surface-2 hover:text-ink"
        >
          <Bell className="h-4.5 w-4.5" aria-hidden />
          {visible.length > 0 ? (
            <span className="absolute -end-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[11px] font-bold leading-none text-white">
              {visible.length > 99 ? '99+' : visible.length}
            </span>
          ) : null}
        </button>
      </Tip>
      {open ? (
        <>
          <button type="button" className="fixed inset-0 z-40 cursor-default" aria-label={t('close')} onClick={() => setOpen(false)} />
          <div className="absolute end-0 top-11 z-50 w-80 rounded-2xl border border-line bg-surface p-2 shadow-2xl">
            <p className="px-2 py-1.5 text-xs font-bold text-ink">{t('reminderTitle')}</p>
            {visible.length === 0 ? (
              <p className="px-2 py-4 text-center text-[12px] text-muted">{t('reminderEmpty')}</p>
            ) : (
              <ul className="scrollbar-thin max-h-72 space-y-1 overflow-y-auto">
                {visible.map((item) => (
                  <li key={keyFor(item)} className="flex items-start gap-1.5 rounded-xl bg-surface-2/60 p-2">
                    <button
                      type="button"
                      onClick={() => {
                        useUiStore.getState().openNote(item.noteId);
                        useUiStore.getState().setMobilePanel('none');
                        setOpen(false);
                      }}
                      className="min-w-0 flex-1 text-start"
                    >
                      <span className="block truncate text-xs font-semibold text-ink">{item.title || t('untitled')}</span>
                      <span className="mt-0.5 block text-[12px] text-muted">
                        {item.kind === 'property' ? `${t('reminderProperty')} · ${item.label}` : t('reminderDue')}
                        {item.dueAt
                          ? ` · ${new Date(item.dueAt).toLocaleString(locale === 'fa' ? 'fa-IR' : 'en-US', { dateStyle: 'short', timeStyle: 'short' })}`
                          : ''}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => dismiss(item)}
                      className="shrink-0 rounded-lg px-1.5 py-0.5 text-[11px] text-muted hover:bg-surface hover:text-ink"
                    >
                      {t('reminderDismiss')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}

export type AppDialogKind = 'daily' | 'trash' | 'settings' | 'tags' | 'bases' | 'canvas' | 'search' | 'templates' | 'palette';

interface TopBarProps {
  dialog: AppDialogKind | null;
  onDialogChange: (dialog: AppDialogKind | null) => void;
}

type SectionKind = 'notes' | 'bases' | 'canvas';

export function TopBar({ dialog, onDialogChange }: TopBarProps) {
  const { t, locale } = useI18n();
  const trashCount = useWorkspaceStore((state) => state.snapshot?.trashCount ?? 0);
  const workspaceName = useWorkspaceStore((state) => state.snapshot?.workspace.name ?? '');
  const theme = useWorkspaceStore((state) => state.snapshot?.settings.theme ?? 'system');
  const treeVisible = useUiStore((state) => state.treeVisible);
  const infoVisible = useUiStore((state) => state.infoVisible);
  const mobilePanel = useUiStore((state) => state.mobilePanel);
  const [switchingLocale, setSwitchingLocale] = useState(false);
  const [switchingTheme, setSwitchingTheme] = useState(false);

  const openDialog = (next: AppDialogKind | null) => {
    withViewTransition(() => onDialogChange(next));
  };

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
    const nextTheme: ThemeKind = nextThemeMode(current.theme);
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
  const activeSection: SectionKind = dialog === 'bases' ? 'bases' : dialog === 'canvas' ? 'canvas' : 'notes';

  const iconButton =
    'relative flex h-9 w-9 items-center justify-center rounded-xl text-muted transition hover:bg-surface-2 hover:text-ink';
  const sectionItem =
    'flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-medium transition';

  const sections: Array<{ id: SectionKind; label: string; icon: React.ReactNode; dialog: AppDialogKind | null }> = [
    { id: 'notes', label: t('sectionNotes'), icon: <FileText className="h-4 w-4" aria-hidden />, dialog: null },
    { id: 'bases', label: t('sectionBases'), icon: <Table2 className="h-4 w-4" aria-hidden />, dialog: 'bases' },
    { id: 'canvas', label: t('sectionCanvas'), icon: <Workflow className="h-4 w-4" aria-hidden />, dialog: 'canvas' },
  ];

  const themeIcon =
    theme === 'system' ? (
      <Monitor className="h-4.5 w-4.5" aria-hidden />
    ) : resolveTheme(theme) === 'dark' ? (
      <Sun className="h-4.5 w-4.5" aria-hidden />
    ) : (
      <Moon className="h-4.5 w-4.5" aria-hidden />
    );

  const themeLabel =
    theme === 'system' ? t('themeSystem') : theme === 'dark' ? t('settingsThemeDark') : t('settingsThemeLight');

  return (
    <header className="no-print relative z-30 flex h-[52px] shrink-0 items-center gap-1 border-b border-line bg-surface px-2 sm:gap-1.5 sm:px-4">
      <Tip label={t('toggleTree')}>
        <button
          type="button"
          onClick={handleTreeToggle}
          aria-label={t('toggleTree')}
          aria-pressed={treeActive}
          className={cn(iconButton, treeActive && 'bg-primary-soft text-primary-strong')}
        >
          <PanelRight className="h-4.5 w-4.5 rtl:block ltr:hidden" aria-hidden />
          <PanelLeft className="hidden h-4.5 w-4.5 ltr:block" aria-hidden />
        </button>
      </Tip>

      <div className="mx-0.5 flex min-w-0 items-center gap-2 sm:mx-1">
        <span className="flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-primary-strong text-white shadow-sm">
          <NotebookPen className="h-4.5 w-4.5" aria-hidden />
        </span>
        <div className="hidden min-w-0 sm:block">
          <div className="flex items-center gap-2">
            <span className="text-[15px] font-extrabold leading-5 tracking-tight text-ink">{t('appName')}</span>
            {workspaceName ? (
              <span className="hidden max-w-[160px] truncate rounded-full bg-surface-2 px-2 py-0.5 text-[12px] font-medium text-muted xl:inline-block">
                {workspaceName}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      {/* Section switcher */}
      <nav
        aria-label={t('appName')}
        className="ms-1 hidden items-center gap-0.5 rounded-xl bg-surface-2 p-1 sm:flex"
      >
        {sections.map((section) => {
          const active = activeSection === section.id;
          return (
            <button
              key={section.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => openDialog(section.id === 'notes' && !['bases', 'canvas'].includes(dialog ?? '') ? dialog : section.dialog)}
              className={cn(
                sectionItem,
                active ? 'bg-surface text-primary-strong shadow-sm' : 'text-muted hover:text-ink',
              )}
            >
              {section.icon}
              <span className="hidden md:inline">{section.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="ms-auto flex items-center gap-0.5 sm:gap-1">
        {/* Search bar */}
        <button
          type="button"
          onClick={() => openDialog('search')}
          aria-label={t('searchButton')}
          className="group flex h-9 items-center gap-2 rounded-xl border border-line bg-surface-2/60 px-2.5 text-[12.5px] text-muted transition hover:border-primary/40 hover:bg-surface hover:text-ink sm:w-48 lg:w-60"
        >
          <Search className="h-4 w-4 shrink-0" aria-hidden />
          <span className="hidden flex-1 truncate text-start sm:inline">{t('searchButton')}</span>
          <kbd className="hidden shrink-0 rounded-md border border-line bg-surface px-1.5 py-0.5 font-mono text-[11px] text-muted lg:inline">
            ⌘⇧F
          </kbd>
        </button>

        <ReminderBell />

        <Tip label={t('commandPalette')}>
          <button
            type="button"
            onClick={() => openDialog('palette')}
            aria-label={t('commandPalette')}
            className={cn(iconButton, 'hidden sm:flex')}
          >
            <Command className="h-4.5 w-4.5" aria-hidden />
          </button>
        </Tip>

        <Tip label={`${t('toggleTheme')} — ${themeLabel}`}>
          <button
            type="button"
            onClick={() => void toggleTheme()}
            disabled={switchingTheme}
            aria-label={t('toggleTheme')}
            aria-pressed={resolveTheme(theme) === 'dark'}
            className={iconButton}
          >
            {themeIcon}
          </button>
        </Tip>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={t('moreMenu')}
              className={iconButton}
            >
              <MoreHorizontal className="h-4.5 w-4.5" aria-hidden />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem icon={<LayoutTemplate className="h-4 w-4" />} onSelect={() => openDialog('templates')}>
              {t('templates')}
            </DropdownMenuItem>
            <DropdownMenuItem icon={<CalendarDays className="h-4 w-4" />} onSelect={() => openDialog('daily')}>
              {t('dailyNotes')}
            </DropdownMenuItem>
            <DropdownMenuItem icon={<Tags className="h-4 w-4" />} onSelect={() => openDialog('tags')}>
              {t('tagsManager')}
            </DropdownMenuItem>
            <DropdownMenuItem icon={<Trash2 className="h-4 w-4" />} onSelect={() => openDialog('trash')}>
              {t('trash')}
              {trashCount > 0 ? <span className="ms-1 text-[12px] text-muted">({trashCount})</span> : null}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem icon={<Command className="h-4 w-4" />} onSelect={() => openDialog('palette')}>
              {t('commandPalette')}
            </DropdownMenuItem>
            <DropdownMenuItem
              icon={<Languages className="h-4 w-4" />}
              disabled={switchingLocale}
              onSelect={() => void toggleLocale()}
            >
              {locale === 'fa' ? 'English' : 'فارسی'}
            </DropdownMenuItem>
            <DropdownMenuItem icon={<Settings className="h-4 w-4" />} onSelect={() => openDialog('settings')}>
              {t('settings')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <span className="mx-0.5 hidden h-5 w-px bg-line sm:block" aria-hidden />

        <Tip label={t('toggleInfo')}>
          <button
            type="button"
            onClick={handleInfoToggle}
            aria-label={t('toggleInfo')}
            aria-pressed={infoActive}
            className={cn(iconButton, infoActive && 'bg-primary-soft text-primary-strong')}
          >
            <PanelLeft className="h-4.5 w-4.5 rtl:block ltr:hidden" aria-hidden />
            <PanelRight className="hidden h-4.5 w-4.5 ltr:block" aria-hidden />
          </button>
        </Tip>
      </div>
    </header>
  );
}
