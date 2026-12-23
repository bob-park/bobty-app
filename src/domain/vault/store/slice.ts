import type { VaultState } from '@/domain/vault/store/vault.state';
import type { BoundState } from '@/shared/store/rootStore';

import type { SlicePattern } from 'zustand';

export const SIDEBAR = { min: 140, initial: 180, max: 280 };

const clamp = (width: number) => Math.min(SIDEBAR.max, Math.max(SIDEBAR.min, Math.round(width)));

// View choices of this window, kept in localStorage like `useStoredState`.
const createVaultSlice: SlicePattern<VaultState, BoundState> = (set) => ({
  isSidebarOpen: localStorage.getItem('vault.sidebar') !== 'hidden',
  sidebarWidth: clamp(Number(localStorage.getItem('vault.sidebarWidth')) || SIDEBAR.initial),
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
        state.sidebarWidth = clamp(width);
        localStorage.setItem('vault.sidebarWidth', String(state.sidebarWidth));
      },
      false,
      'vault/setSidebarWidth',
    ),
});

export default createVaultSlice;
