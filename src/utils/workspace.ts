import type { Edge, Layout } from './splitTree.ts';
import { insertAt, paneIds, removePane } from './splitTree.ts';

export type PaneStatus = 'connecting' | 'connected' | 'closed';

/** What a pane runs instead of a shell. */
export interface PaneTask {
  kind: 'dockerLogs' | 'dockerShell';
  id: string;
  /** The container's. */
  name: string;
}

export interface Pane {
  id: string;
  hostId: string;
  task?: PaneTask;
  /** `user@address:port` when it connected. The host may be edited afterwards. */
  server?: string;
  sessionId?: number;
  status: PaneStatus;
  /** Why it closed, as an `AppError` code. Empty when the shell exited. */
  code?: string;
}

export interface Tab {
  id: string;
  layout: Layout;
  activePaneId: string;
}

/** Open tabs and panes. The functions below change it in place, so they also work on an immer draft. */
export interface Workspace {
  activeTab: 'vault' | 'sftp' | (string & {});
  tabs: Tab[];
  panes: Record<string, Pane>;
}

function addPane(w: Workspace, hostId: string, task?: PaneTask): Pane {
  const pane: Pane = { id: crypto.randomUUID(), hostId, task, status: 'connecting' };

  w.panes[pane.id] = pane;

  return pane;
}

export function tabOf(w: Workspace, paneId: string) {
  return w.tabs.find((t) => paneIds(t.layout).includes(paneId));
}

export function openTab(w: Workspace, hostId: string) {
  const { id } = addPane(w, hostId);
  const tab: Tab = { id: crypto.randomUUID(), layout: { type: 'pane', id }, activePaneId: id };

  w.tabs.push(tab);
  w.activeTab = tab.id;
}

type Address = { username: string; address: string; port: number };

export function serverOf({ username, address, port }: Address) {
  return `${username}@${address}:${port}`;
}

/** The host was edited after the pane connected: a new connection would reach another server. */
export function isEdited({ server }: Pick<Pane, 'server'>, host?: Address) {
  return !!server && !!host && server !== serverOf(host);
}

/**
 * The session the tools ask about a pane's server. Panes of one server give the same one, so
 * moving between them, or opening a log, keeps the panel as it is.
 */
export function toolSession(panes: Record<string, Pane>, { hostId, server }: Pane) {
  const ids = Object.values(panes)
    .filter((p) => p.status === 'connected' && p.hostId === hostId && p.server === server)
    .flatMap((p) => p.sessionId ?? []);

  return ids.length ? Math.min(...ids) : undefined;
}

/** Opens another terminal on the pane's host. */
export function splitPane(w: Workspace, paneId: string, edge: Edge, task?: PaneTask) {
  const tab = tabOf(w, paneId);

  if (!tab) {
    return;
  }

  const { id } = addPane(w, w.panes[paneId].hostId, task);

  tab.layout = insertAt(tab.layout, paneId, edge, { type: 'pane', id }, crypto.randomUUID());
  tab.activePaneId = id;
}

/** Takes a pane out of its tab. The tab goes with its last pane. */
function takeOut(w: Workspace, paneId: string) {
  const index = w.tabs.findIndex((t) => paneIds(t.layout).includes(paneId));

  if (index < 0) {
    return;
  }

  const tab = w.tabs[index];
  const order = paneIds(tab.layout);
  const layout = removePane(tab.layout, paneId);

  if (!layout) {
    w.tabs.splice(index, 1);

    if (w.activeTab === tab.id) {
      w.activeTab = (w.tabs[index] ?? w.tabs[index - 1])?.id ?? 'vault';
    }

    return;
  }

  tab.layout = layout;

  if (tab.activePaneId === paneId) {
    const at = order.indexOf(paneId);

    tab.activePaneId = order[at - 1] ?? order[at + 1];
  }
}

export function closePane(w: Workspace, paneId: string) {
  takeOut(w, paneId);
  delete w.panes[paneId];
}

/** Moves a whole tab next to a pane of another tab. */
export function moveTab(w: Workspace, tabId: string, paneId: string, edge: Edge) {
  const source = w.tabs.find((t) => t.id === tabId);
  const target = tabOf(w, paneId);

  if (!source || !target || source.id === target.id) {
    return;
  }

  target.layout = insertAt(target.layout, paneId, edge, source.layout, crypto.randomUUID());
  target.activePaneId = source.activePaneId;
  w.tabs = w.tabs.filter((t) => t.id !== tabId);
  w.activeTab = target.id;
}

/** Moves the shown tab to the right of the previous tab, or the first tab next to the second. */
export function joinTab(w: Workspace) {
  const index = w.tabs.findIndex((t) => t.id === w.activeTab);
  const target = index > 0 ? w.tabs[index - 1] : w.tabs[1];

  if (index >= 0 && target) {
    moveTab(w, w.activeTab, target.activePaneId, 'right');
  }
}

/** Turns a pane of a split into its own tab. */
export function detachPane(w: Workspace, paneId: string) {
  const tab = tabOf(w, paneId);

  if (!tab || tab.layout.type === 'pane') {
    return;
  }

  takeOut(w, paneId);

  const added: Tab = { id: crypto.randomUUID(), layout: { type: 'pane', id: paneId }, activePaneId: paneId };

  w.tabs.splice(w.tabs.indexOf(tab) + 1, 0, added);
  w.activeTab = added.id;
}

function step<T>(list: T[], current: T, by: 1 | -1) {
  return list[(list.indexOf(current) + by + list.length) % list.length];
}

export function focusStep(w: Workspace, by: 1 | -1) {
  const tab = w.tabs.find((t) => t.id === w.activeTab);

  if (tab) {
    tab.activePaneId = step(paneIds(tab.layout), tab.activePaneId, by);
  }
}

export function tabStep(w: Workspace, by: 1 | -1) {
  w.activeTab = step(['vault', 'sftp', ...w.tabs.map((t) => t.id)], w.activeTab, by);
}
