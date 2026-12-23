import type { ThemePref } from '@/domain/settings/apis/settings.dto';
import { useThemePref, useThemeUpdate } from '@/domain/settings/queries/settings';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { arrowStep } from '@/utils/radio';

import cx from 'classnames';

const THEMES: ThemePref[] = ['system', 'light', 'dark'];

// Fixed per depicted theme, so a preview looks the same in either app theme.
// The gradient is laid out over the border box: from the padding box it would repeat under the 2px
// transparent border and edge the tile with a strip of the opposite half.
const PREVIEW: Record<ThemePref, string> = {
  system: 'bg-linear-135 from-preview-light from-50% to-preview-dark to-50% bg-origin-border',
  light: 'bg-preview-light',
  dark: 'bg-preview-dark',
};

// The bar in the depicted theme's accent: the dark accent is the dark tile's own color, so dark surfaces take the ink.
// The System bar switches at 40%, where the tile's diagonal crosses it (fixed 74×48 tile).
const BAR: Record<ThemePref, string> = {
  system: 'bg-linear-135 from-preview-accent/35 from-40% to-preview-ink/35 to-40%',
  light: 'bg-preview-accent/35',
  dark: 'bg-preview-ink/35',
};

const MOTION = 'ease-spring duration-[450ms] motion-reduce:transition-none';

/** Theme choice as preview tiles (vee-app `ThemePicker`); the selected one lifts with a primary border. */
export default function ThemeSwitcher() {
  // hooks
  const { t } = useI18n();

  // queries
  const { theme: value } = useThemePref();
  const { updateTheme, isLoading } = useThemeUpdate();

  const index = THEMES.indexOf(value);

  // handle
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const next = arrowStep(e.key, Math.max(index, 0), THEMES.length);

    if (next === undefined) {
      return;
    }

    e.preventDefault();
    updateTheme(THEMES[next]);
    e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus();
  };

  return (
    <div className="flex shrink-0 gap-2" role="radiogroup" aria-label={t.settings.theme} onKeyDown={handleKeyDown}>
      {THEMES.map((theme) => {
        const on = theme === value;

        return (
          <button
            key={theme}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            disabled={isLoading}
            className={cx(
              'flex w-[74px] shrink-0 cursor-pointer flex-col gap-1 text-[11px] transition-transform',
              MOTION,
              on ? 'text-primary -translate-y-0.5 font-semibold' : 'text-muted',
            )}
            onClick={() => updateTheme(theme)}
          >
            <span
              aria-hidden
              className={cx(
                'shadow-seg relative block h-12 w-full overflow-hidden rounded-xl border-2 transition-colors',
                MOTION,
                PREVIEW[theme],
                on ? 'border-primary' : 'border-transparent',
              )}
            >
              <span className="bg-preview-ink/50 absolute top-2 left-2 h-[5px] w-[26px] rounded-[3px]" />
              <span className={cx('absolute inset-x-2 bottom-2 h-3.5 rounded', BAR[theme])} />
            </span>
            {t.settings[theme]}
          </button>
        );
      })}
    </div>
  );
}
