import type { Tool, ToolsState } from '@/domain/tools/store/tools.state';
import { TOOLS } from '@/domain/tools/store/tools.state';
import type { BoundState } from '@/shared/store/rootStore';
import { sidebarWidth } from '@/utils/sidebar';

import type { SlicePattern } from 'zustand';

export const TOOLS_WIDTH = { min: 300, initial: 380, max: 560 };

const stored = localStorage.getItem('tools.tool') as Tool;

// View choices of this window, kept in localStorage like the vault's sidebar.
const createToolsSlice: SlicePattern<ToolsState, BoundState> = (set) => ({
  isToolsOpen: localStorage.getItem('tools.sidebar') !== 'hidden',
  toolsWidth: sidebarWidth(TOOLS_WIDTH, Number(localStorage.getItem('tools.width'))),
  // Not the files at first: they open a second login.
  tool: TOOLS.includes(stored) ? stored : 'stats',
  toggleTools: () =>
    set(
      (state) => {
        state.isToolsOpen = !state.isToolsOpen;
        localStorage.setItem('tools.sidebar', state.isToolsOpen ? 'shown' : 'hidden');
      },
      false,
      'tools/toggleTools',
    ),
  setToolsWidth: (width) =>
    set(
      (state) => {
        state.toolsWidth = sidebarWidth(TOOLS_WIDTH, width);
        localStorage.setItem('tools.width', String(state.toolsWidth));
      },
      false,
      'tools/setToolsWidth',
    ),
  showTool: (tool) =>
    set(
      (state) => {
        state.tool = tool;
        localStorage.setItem('tools.tool', tool);
      },
      false,
      'tools/showTool',
    ),
});

export default createToolsSlice;
