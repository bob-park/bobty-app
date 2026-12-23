import { useEffect, useRef } from 'react';

import { useStore } from '@/shared/store/rootStore';
import { isMac } from '@/utils/platform';
import { dropPane } from '@/utils/transfers';

import { getCurrentWebview } from '@tauri-apps/api/webview';

/** Files dropped from Finder or Explorer onto the server pane. Anywhere else nothing happens. */
export default function useFinderDrop(enabled: boolean, onDrop: (sources: string[]) => void) {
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
    // macOS reports points, Windows physical pixels, both as a `PhysicalPosition`.
    const isOverServer = ({ x, y }: { x: number; y: number }) => {
      const panes = [...document.querySelectorAll<HTMLElement>('[data-drop-side]')].map((pane) => {
        const { left, top, right, bottom } = pane.getBoundingClientRect();

        return { side: pane.dataset.dropSide!, left, top, right, bottom };
      });

      return (
        latest.current.enabled &&
        !document.querySelector('dialog[open]') &&
        dropPane(panes, x, y, isMac ? 1 : window.devicePixelRatio) === 'remote'
      );
    };
    const unlisten = getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (payload.type === 'leave') {
        setFileDrag(undefined);

        return;
      }

      const isOver = isOverServer(payload.position);

      if (payload.type === 'drop') {
        setFileDrag(undefined);

        if (isOver) {
          latest.current.onDrop(payload.paths);
        }

        return;
      }

      if (payload.type === 'enter') {
        count = payload.paths.length;
      }

      setFileDrag(isOver ? { count, over: 'remote' } : undefined);
    });

    return () => {
      void unlisten.then((fn) => fn());
    };
  }, [setFileDrag]);
}
