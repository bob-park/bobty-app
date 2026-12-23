import { SIDEBAR } from '@/domain/vault/store/slice';
import { useI18n } from '@/shared/providers/i18n/I18nProvider';
import { useStore } from '@/shared/store/rootStore';

/** The sidebar's right edge. Drag it, or focus it and use the arrow keys. Double-click resets it. */
export default function SidebarDivider() {
  // store
  const width = useStore((s) => s.sidebarWidth);
  const setSidebarWidth = useStore((s) => s.setSidebarWidth);

  // hooks
  const { t } = useI18n();

  // handle
  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      setSidebarWidth(e.clientX - e.currentTarget.parentElement!.getBoundingClientRect().left);
    }
  };
  const handleKeyDown = (e: React.KeyboardEvent) => {
    const by = { ArrowLeft: -10, ArrowRight: 10 }[e.key];

    if (by) {
      e.preventDefault();
      setSidebarWidth(width + by);
    }
  };

  return (
    <div
      role="separator"
      data-hover
      tabIndex={0}
      aria-label={t.main.resizeSidebar}
      aria-orientation="vertical"
      aria-valuemin={SIDEBAR.min}
      aria-valuemax={SIDEBAR.max}
      aria-valuenow={width}
      className="hover:bg-base-300 absolute inset-y-0 -right-2 z-10 w-2 cursor-col-resize touch-none rounded-full"
      onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={handlePointerMove}
      onDoubleClick={() => setSidebarWidth(SIDEBAR.initial)}
      onKeyDown={handleKeyDown}
    />
  );
}
