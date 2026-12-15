'use client';

import { create } from 'zustand';
import { apiFetch } from '@/lib/api-client';
import type {
  FolderDTO,
  NoteSummaryDTO,
  UserSettingsDTO,
  WorkspaceSnapshotDTO,
} from '@/lib/types';

interface WorkspaceState {
  snapshot: WorkspaceSnapshotDTO | null;
  hydrate: (snapshot: WorkspaceSnapshotDTO) => void;
  refresh: () => Promise<WorkspaceSnapshotDTO>;
  setSettings: (settings: UserSettingsDTO) => void;
  updateNoteSummary: (noteId: string, patch: Partial<NoteSummaryDTO>) => void;
  updateFolder: (folderId: string, patch: Partial<FolderDTO>) => void;
  removeFolderLocal: (folderId: string) => void;
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  snapshot: null,
  hydrate: (snapshot) => set({ snapshot }),
  refresh: async () => {
    const snapshot = await apiFetch<WorkspaceSnapshotDTO>('/api/bootstrap');
    set({ snapshot });
    return snapshot;
  },
  setSettings: (settings) => {
    const snapshot = get().snapshot;
    if (!snapshot) return;
    set({ snapshot: { ...snapshot, settings } });
  },
  updateNoteSummary: (noteId, patch) => {
    const snapshot = get().snapshot;
    if (!snapshot) return;
    set({
      snapshot: {
        ...snapshot,
        notes: snapshot.notes.map((note) => (note.id === noteId ? { ...note, ...patch } : note)),
      },
    });
  },
  updateFolder: (folderId, patch) => {
    const snapshot = get().snapshot;
    if (!snapshot) return;
    set({
      snapshot: {
        ...snapshot,
        folders: snapshot.folders.map((folder) => (folder.id === folderId ? { ...folder, ...patch } : folder)),
      },
    });
  },
  removeFolderLocal: (folderId) => {
    const snapshot = get().snapshot;
    if (!snapshot) return;
    set({
      snapshot: { ...snapshot, folders: snapshot.folders.filter((folder) => folder.id !== folderId) },
    });
  },
}));
