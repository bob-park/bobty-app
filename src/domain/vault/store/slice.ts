import type { VaultState } from '@/domain/vault/store/vault.state';
import type { BoundState } from '@/shared/store/rootStore';
import { sidebarWidth } from '@/utils/sidebar';

import type { SlicePattern } from 'zustand';

export const SIDEBAR = { min: 140, initial: 180, max: 280 };

// View choices of this window, kept in localStorage like `useStoredState`.
const createVaultSlice: SlicePattern<VaultState, BoundState> = (set) => ({
  vaultSection: 'servers',
  showVault: (section) =>
    set(
      (state) => {
        state.vaultSection = section;
        state.activeTab = 'vault';
      },
      false,
      'vault/showVault',
    ),
  isSidebarOpen: localStorage.getItem('vault.sidebar') !== 'hidden',
  sidebarWidth: sidebarWidth(SIDEBAR, Number(localStorage.getItem('vault.sidebarWidth'))),
  toggleSidebar: () =>
    set(
      (state) => {
        state.isSidebarOpen = !state.isSidebarOpen;
        localStorage.setItem('vault.sidebar', state.isSidebarOpen ? 'shown' : 'hidden');
      },
      false,
      'vault/toggleSidebar',
    ),
  setSidebarWidth: (width) =>
    set(
      (state) => {
        state.sidebarWidth = sidebarWidth(SIDEBAR, width);
        localStorage.setItem('vault.sidebarWidth', String(state.sidebarWidth));
      },
      false,
      'vault/setSidebarWidth',
    ),
});

export default createVaultSlice;
