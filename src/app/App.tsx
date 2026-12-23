import TopBar from '@/app/_components/TopBar';
import ErrorAlert from '@/shared/components/error/ErrorAlert';
import useSettingsShortcut from '@/shared/hooks/useSettingsShortcut';

export default function App() {
  // hooks
  useSettingsShortcut();

  return (
    <div className="flex h-full flex-col">
      <TopBar />
      <div className="px-2">
        <ErrorAlert />
      </div>
    </div>
  );
}
