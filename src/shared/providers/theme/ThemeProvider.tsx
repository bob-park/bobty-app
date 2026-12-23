import { useEffect } from 'react';

import { useQueryClient } from '@tanstack/react-query';

import type { ThemePref } from '@/domain/settings/apis/settings.dto';
import { THEME_QUERY_KEY, useThemePref } from '@/domain/settings/queries/settings';
import { resolveTheme } from '@/utils/theme';

import { listen } from '@tauri-apps/api/event';

const DARK_QUERY = '(prefers-color-scheme: dark)';

export function applyTheme(pref: ThemePref) {
  const root = document.documentElement;
  const next = resolveTheme(pref, window.matchMedia(DARK_QUERY).matches);

  if (root.dataset.theme === next) {
    return;
  }

  // WebKit keeps the old theme's color on an element that transitions it (switch track, picker tile border),
  // so flip the theme with transitions off, flush, then let them back on.
  const still = document.createElement('style');

  still.textContent = '*,*::before,*::after{transition:none!important}';
  document.head.append(still);
  root.dataset.theme = next;
  void root.offsetHeight;
  requestAnimationFrame(() => requestAnimationFrame(() => still.remove()));
}

export default function ThemeProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  // hooks
  const queryClient = useQueryClient();

  // queries
  const { theme } = useThemePref();

  // useEffect
  useEffect(() => {
    applyTheme(theme);

    if (theme !== 'system') {
      return;
    }

    const media = window.matchMedia(DARK_QUERY);
    const handleChange = () => applyTheme(theme);
    media.addEventListener('change', handleChange);

    return () => media.removeEventListener('change', handleChange);
  }, [theme]);

  useEffect(() => {
    // Another window changed the theme; each window has its own query cache.
    const unlisten = listen<ThemePref>('settings://theme-changed', (e) =>
      queryClient.setQueryData(THEME_QUERY_KEY, e.payload),
    );

    return () => {
      void unlisten.then((fn) => fn());
    };
  }, [queryClient]);

  return children;
}
