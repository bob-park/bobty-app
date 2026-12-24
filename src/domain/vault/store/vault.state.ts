export type VaultSection = 'servers' | 'keys' | 'snippets' | 'knownHosts';

export interface VaultState {
  vaultSection: VaultSection;
  /** Also brings the vault to the front. */
  showVault: (section: VaultSection) => void;
  isSidebarOpen: boolean;
  /** In pixels. */
  sidebarWidth: number;
  toggleSidebar: () => void;
  /** Kept between `SIDEBAR.min` and `SIDEBAR.max`. */
  setSidebarWidth: (width: number) => void;
  /** Of the folder tree, in pixels. */
  treeWidth: number;
  /** Kept between `FOLDER_TREE.min` and `FOLDER_TREE.max`. */
  setTreeWidth: (width: number) => void;
}
