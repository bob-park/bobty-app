import type { Folder } from '@/domain/files/apis/files.dto';
import type { SessionEvent } from '@/domain/ssh/apis/terminal.dto';
import call from '@/shared/api';

import { Channel } from '@tauri-apps/api/core';

/** Keeps a file connection open until `closeFiles`. Returns a view id at once. */
export async function openFiles(hostId: string, onMessage: (event: SessionEvent) => void) {
  return call<number>('open_files', { hostId, onEvent: new Channel<SessionEvent>(onMessage) });
}

export async function closeFiles(viewId: number) {
  return call<void>('close_files', { viewId });
}

// Without a `hostId`: this computer.

/** Without a path: the home folder. */
export async function listFolder(hostId?: string, path?: string) {
  return hostId ? call<Folder>('list_remote', { hostId, path }) : call<Folder>('list_local', { path });
}

/** The path to open for what the user typed while `folder` was shown. */
export async function findFolder({ hostId, folder, text }: { hostId?: string; folder: string; text: string }) {
  return hostId
    ? call<string>('find_remote_folder', { hostId, folder, text })
    : call<string>('find_local_folder', { folder, text });
}

export async function createFolder({ hostId, folder, name }: { hostId?: string; folder: string; name: string }) {
  return hostId
    ? call<void>('create_remote_folder', { hostId, folder, name })
    : call<void>('create_local_folder', { folder, name });
}

export async function createRemoteFile(file: { hostId: string; folder: string; name: string }) {
  return call<void>('create_remote_file', file);
}

/** `null` when the user cancels. */
export async function pickUploadFiles() {
  return call<string[] | null>('pick_upload_files');
}

/** The system's own. */
export async function getDownloadsFolder() {
  return call<string>('get_downloads_folder');
}

export async function renameFile({ hostId, path, name }: { hostId?: string; path: string; name: string }) {
  return hostId ? call<void>('rename_remote', { hostId, path, name }) : call<void>('rename_local', { path, name });
}

export async function deleteRemote({ hostId, paths }: { hostId: string; paths: string[] }) {
  return call<void>('delete_remote', { hostId, paths });
}
