import type { Edge } from '@/utils/splitTree';
import type { Pane, Workspace } from '@/utils/workspace';

export interface SshState extends Workspace {
  showTab: (tabId: string) => void;
  openTab: (hostId: string) => void;
  closeTab: (tabId: string) => void;
  splitPane: (paneId: string, edge: Edge) => void;
  closePane: (paneId: string) => void;
  focusPane: (paneId: string) => void;
  updatePane: (paneId: string, change: Partial<Pick<Pane, 'sessionId' | 'status' | 'code'>>) => void;
  moveTab: (tabId: string, paneId: string, edge: Edge) => void;
  detachPane: (paneId: string) => void;
  focusStep: (by: 1 | -1) => void;
  tabStep: (by: 1 | -1) => void;
  setSplitRatio: (splitId: string, ratio: number) => void;
}
