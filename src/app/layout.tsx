import type { Metadata, Viewport } from 'next';
import type { CSSProperties } from 'react';
import '@fontsource-variable/vazirmatn';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './globals.css';
import { FONT_STACKS } from '@/lib/apply-settings';
import { getDefaultSettings } from '@/lib/services/workspace';
import { DEFAULT_SETTINGS } from '@/lib/services/shared';
import type { UserSettingsDTO } from '@/lib/types';

// Settings come from the database, so the root attributes reflect the persisted language,
// direction, theme and font on the first server-rendered paint (no RTL/theme flash).
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'نگار | یادداشت و مستندسازی',
  description: 'Negar — a bilingual, modular note-taking and documentation workspace with Markdown, internal links, tags, properties and daily notes.',
  applicationName: 'Negar',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0f766e',
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  let settings: UserSettingsDTO = DEFAULT_SETTINGS;
  try {
    settings = await getDefaultSettings();
  } catch {
    // Render with defaults when the database is temporarily unavailable; page.tsx shows the error.
  }
  const dir = settings.locale === 'fa' ? 'rtl' : 'ltr';
  const style = {
    '--font-app': FONT_STACKS[settings.fontFamily] ?? FONT_STACKS.vazirmatn,
    '--editor-font-size': `${settings.fontSize}px`,
    '--content-max-width': `${settings.contentWidth}px`,
  } as CSSProperties;
  return (
    <html
      lang={settings.locale}
      dir={dir}
      data-theme={settings.theme}
      style={style}
      suppressHydrationWarning
    >
      <body className="min-h-screen bg-canvas font-sans text-ink antialiased">{children}</body>
    </html>
  );
}
