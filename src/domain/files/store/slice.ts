import type { FilesState } from '@/domain/files/store/files.state';
import type { BoundState } from '@/shared/store/rootStore';

import type { SlicePattern } from 'zustand';

const createFilesSlice: SlicePattern<FilesState, BoundState> = (set) => ({
  fileDrag: undefined,
  setFileDrag: (drag) =>
    set(
      (state) => {
        state.fileDrag = drag;
      },
      false,
      'files/setFileDrag',
    ),
  sftpHostId: undefined,
  isChoosingSftpHost: false,
  setChoosingSftpHost: (isChoosing) =>
    set(
      (state) => {
        state.isChoosingSftpHost = isChoosing;
      },
      false,
      'files/setChoosingSftpHost',
    ),
  openFolders: {},
  chooseSftpHost: (hostId) =>
    set(
      (state) => {
        state.sftpHostId = hostId;
        state.isChoosingSftpHost = false;
      },
      false,
      'files/chooseSftpHost',
    ),
  openInSftp: (hostId) =>
    set(
      (state) => {
        state.sftpHostId = hostId;
        state.isChoosingSftpHost = false;
        state.activeTab = 'sftp';
      },
      false,
      'files/openInSftp',
    ),
  openFolder: (side, path) =>
    set(
      (state) => {
        state.openFolders[side] = path;
      },
      false,
      'files/openFolder',
    ),
  isHistoryOpen: localStorage.getItem('files.history') === 'shown',
  toggleHistory: () =>
    set(
      (state) => {
        state.isHistoryOpen = !state.isHistoryOpen;
        localStorage.setItem('files.history', state.isHistoryOpen ? 'shown' : 'hidden');
      },
      false,
      'files/toggleHistory',
    ),
});

export default createFilesSlice;
