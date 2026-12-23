export interface VaultState {
  isSidebarOpen: boolean;
  /** In pixels. */
  sidebarWidth: number;
  toggleSidebar: () => void;
  /** Kept between `SIDEBAR.min` and `SIDEBAR.max`. */
  setSidebarWidth: (width: number) => void;
}
