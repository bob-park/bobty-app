export const TOOLS = ['files', 'ports', 'stats', 'docker', 'processes', 'snippets'] as const;

export type Tool = (typeof TOOLS)[number];

/** The sidebar of the server tabs. */
export interface ToolsState {
  isToolsOpen: boolean;
  /** In pixels. */
  toolsWidth: number;
  tool: Tool;
  toggleTools: () => void;
  /** Kept between `TOOLS_WIDTH.min` and `TOOLS_WIDTH.max`. */
  setToolsWidth: (width: number) => void;
  showTool: (tool: Tool) => void;
}
