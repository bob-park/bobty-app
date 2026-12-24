import type { Edge } from '@/utils/splitTree';
import type { Pane, PaneTask, Workspace } from '@/utils/workspace';

/** Where a drag would drop: next to a pane, or on the top bar. */
export interface DragOver {
  paneId?: string;
  edge?: Edge;
  topBar?: boolean;
}

export interface Drag {
  kind: 'tab' | 'pane';
  id: string;
  over?: DragOver;
}

export interface SshState extends Workspace {
  drag?: Drag;
  setDrag: (drag?: Drag) => void;
  showTab: (tabId: string) => void;
  openTab: (hostId: string) => void;
  closeTab: (tabId: string) => void;
  splitPane: (paneId: string, edge: Edge, task?: PaneTask) => void;
  closePane: (paneId: string) => void;
  focusPane: (paneId: string) => void;
  updatePane: (paneId: string, change: Partial<Pick<Pane, 'sessionId' | 'server' | 'status' | 'code'>>) => void;
  moveTab: (tabId: string, paneId: string, edge: Edge) => void;
  detachPane: (paneId: string) => void;
  joinTab: () => void;
  focusStep: (by: 1 | -1) => void;
  tabStep: (by: 1 | -1) => void;
  setSplitRatio: (splitId: string, ratio: number) => void;
}
