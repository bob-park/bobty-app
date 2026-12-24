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
});

export default createFilesSlice;
