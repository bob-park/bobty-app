import useSettingsShortcut from '@/shared/hooks/useSettingsShortcut';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';

export default function App() {
  // hooks
  const { t } = useI18n();

  useSettingsShortcut();

  return (
    <main className="bg-base-200 flex h-full items-center justify-center p-6">
      <div className="border-base-300 bg-card w-full max-w-sm rounded-xl border">
        <div className="flex flex-col items-center gap-4 px-4 py-8 text-center">
          <h1 className="text-primary text-2xl font-semibold">{t.app.name}</h1>
        </div>
      </div>
    </main>
  );
}
