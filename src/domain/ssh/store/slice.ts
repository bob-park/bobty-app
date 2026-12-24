import type { SshState } from '@/domain/ssh/store/ssh.state';
import type { BoundState } from '@/shared/store/rootStore';
import { paneIds, setRatio } from '@/utils/splitTree';
import * as workspace from '@/utils/workspace';

import type { SlicePattern } from 'zustand';

const createSshSlice: SlicePattern<SshState, BoundState> = (set) => {
  const change = (action: string, update: (state: workspace.Workspace) => void) =>
    set((state) => update(state), false, `ssh/${action}`);

  return {
    activeTab: 'vault',
    tabs: [],
    panes: {},
    drag: undefined,
    setDrag: (drag) =>
      set(
        (state) => {
          state.drag = drag;
        },
        false,
        'ssh/setDrag',
      ),
    showTab: (tabId) =>
      change('showTab', (w) => {
        w.activeTab = tabId;
      }),
    openTab: (hostId) => change('openTab', (w) => workspace.openTab(w, hostId)),
    closeTab: (tabId) =>
      change('closeTab', (w) => {
        const tab = w.tabs.find((t) => t.id === tabId);

        paneIds(tab?.layout ?? { type: 'pane', id: '' }).forEach((id) => workspace.closePane(w, id));
      }),
    splitPane: (paneId, edge, task) => change('splitPane', (w) => workspace.splitPane(w, paneId, edge, task)),
    closePane: (paneId) => change('closePane', (w) => workspace.closePane(w, paneId)),
    focusPane: (paneId) =>
      change('focusPane', (w) => {
        const tab = workspace.tabOf(w, paneId);

        if (tab) {
          tab.activePaneId = paneId;
        }
      }),
    updatePane: (paneId, update) =>
      change('updatePane', (w) => {
        if (w.panes[paneId]) {
          Object.assign(w.panes[paneId], update);
        }
      }),
    moveTab: (tabId, paneId, edge) => change('moveTab', (w) => workspace.moveTab(w, tabId, paneId, edge)),
    detachPane: (paneId) => change('detachPane', (w) => workspace.detachPane(w, paneId)),
    joinTab: () => change('joinTab', (w) => workspace.joinTab(w)),
    focusStep: (by) => change('focusStep', (w) => workspace.focusStep(w, by)),
    tabStep: (by) => change('tabStep', (w) => workspace.tabStep(w, by)),
    setSplitRatio: (splitId, ratio) =>
      change('setSplitRatio', (w) => {
        for (const tab of w.tabs) {
          tab.layout = setRatio(tab.layout, splitId, ratio);
        }
      }),
  };
};

export default createSshSlice;
