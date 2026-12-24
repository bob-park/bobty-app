import type { FilesState } from '@/domain/files/store/files.state';
import createFilesSlice from '@/domain/files/store/slice';
import createSshSlice from '@/domain/ssh/store/slice';
import type { SshState } from '@/domain/ssh/store/ssh.state';
import createToolsSlice from '@/domain/tools/store/slice';
import type { ToolsState } from '@/domain/tools/store/tools.state';
import createVaultSlice from '@/domain/vault/store/slice';
import type { VaultState } from '@/domain/vault/store/vault.state';
import type { ErrorState } from '@/shared/store/error/error.state';
import createErrorSlice from '@/shared/store/error/slice';

import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import { immer } from 'zustand/middleware/immer';

// Register slices here: spread `createXxxSlice(...a)` and add `XxxState` to BoundState.
export const useStore = create<BoundState>()(
  devtools(
    immer((...a) => ({
      ...createErrorSlice(...a),
      ...createFilesSlice(...a),
      ...createSshSlice(...a),
      ...createToolsSlice(...a),
      ...createVaultSlice(...a),
    })),
    { name: 'bobty', enabled: import.meta.env.DEV },
  ),
);

export type BoundState = ErrorState & FilesState & SshState & ToolsState & VaultState;
