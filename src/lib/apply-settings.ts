import type { UserSettingsDTO } from '@/lib/types';
import { setDateFormat } from '@/lib/calendar';

export const FONT_STACKS: Record<UserSettingsDTO['fontFamily'], string> = {
  vazirmatn: '"Vazirmatn Variable", "Inter Variable", ui-sans-serif, system-ui, sans-serif',
  inter: '"Inter Variable", "Vazirmatn Variable", ui-sans-serif, system-ui, sans-serif',
  system: 'system-ui, -apple-system, "Segoe UI", Tahoma, sans-serif',
};

/** Applies appearance settings (theme, fonts, sizes, date format) to the document root. */
export function applySettingsToDocument(settings: UserSettingsDTO): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = settings.theme;
  root.style.setProperty('--font-app', FONT_STACKS[settings.fontFamily] ?? FONT_STACKS.vazirmatn);
  root.style.setProperty('--editor-font-size', `${settings.fontSize}px`);
  root.style.setProperty('--content-max-width', `${settings.contentWidth}px`);
  setDateFormat(settings.dateFormat);
}
