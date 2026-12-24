import { useEffect, useRef } from 'react';

import type { Side } from '@/domain/files/store/files.state';
import { useStore } from '@/shared/store/rootStore';
import { isMac } from '@/utils/platform';
import { dropPane } from '@/utils/transfers';

import { getCurrentWebview } from '@tauri-apps/api/webview';

/**
 * Files dropped from Finder or Explorer onto one pane. Anywhere else nothing happens. Several panes
 * may listen, so a disabled one touches nothing it didn't set itself.
 */
export default function useFinderDrop(side: Side, enabled: boolean, onDrop: (sources: string[]) => void) {
  // ref
  const latest = useRef({ enabled, onDrop });

  // store
  const setFileDrag = useStore((s) => s.setFileDrag);

  // useEffect
  useEffect(() => {
    latest.current = { enabled, onDrop };
  });

  useEffect(() => {
    let count = 0;
    let isShown = false;
    const show = (isOver: boolean) => {
      if (isOver || isShown) {
        setFileDrag(isOver ? { count, over: side } : undefined);
        isShown = isOver;
      }
    };
    // macOS reports points, Windows physical pixels, both as a `PhysicalPosition`.
    const isOverPane = ({ x, y }: { x: number; y: number }) => {
      const panes = [...document.querySelectorAll<HTMLElement>(`[data-drop-side="${side}"]`)].map((pane) => {
        const { left, top, right, bottom } = pane.getBoundingClientRect();

        return { side: pane.dataset.dropSide!, left, top, right, bottom };
      });

      return (
        latest.current.enabled &&
        !document.querySelector('dialog[open]') &&
        dropPane(panes, x, y, isMac ? 1 : window.devicePixelRatio) === side
      );
    };
    const unlisten = getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (payload.type === 'leave') {
        show(false);

        return;
      }

      const isOver = isOverPane(payload.position);

      if (payload.type === 'drop') {
        show(false);

        if (isOver) {
          latest.current.onDrop(payload.paths);
        }

        return;
      }

      if (payload.type === 'enter') {
        count = payload.paths.length;
      }

      show(isOver);
    });

    return () => {
      show(false);
      void unlisten.then((fn) => fn());
    };
  }, [side, setFileDrag]);
}
