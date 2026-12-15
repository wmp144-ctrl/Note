'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface Tab {
  noteId: string;
}

export type MobilePanel = 'none' | 'tree' | 'info';

interface UiState {
  tabs: Tab[];
  activeNoteId: string | null;
  treeVisible: boolean;
  infoVisible: boolean;
  treeWidth: number;
  infoWidth: number;
  selectedFolderId: string | null;
  collapsedFolders: Record<string, boolean>;
  mobilePanel: MobilePanel;

  openNote: (noteId: string, options?: { newTab?: boolean }) => void;
  closeTab: (noteId: string) => void;
  setActiveNote: (noteId: string | null) => void;
  pruneTabs: (validIds: string[]) => void;
  toggleTree: () => void;
  toggleInfo: () => void;
  setMobilePanel: (panel: MobilePanel) => void;
  setTreeWidth: (width: number) => void;
  setInfoWidth: (width: number) => void;
  selectFolder: (folderId: string | null) => void;
  toggleCollapsed: (folderId: string) => void;
  setCollapsed: (folderId: string, collapsed: boolean) => void;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(value)));

export const useUiStore = create<UiState>()(
  persist(
    (set, get) => ({
      tabs: [],
      activeNoteId: null,
      treeVisible: true,
      infoVisible: true,
      treeWidth: 292,
      infoWidth: 304,
      selectedFolderId: null,
      collapsedFolders: {},
      mobilePanel: 'none',

      openNote: (noteId, options) => {
        const { tabs } = get();
        const exists = tabs.some((tab) => tab.noteId === noteId);
        const nextTabs = exists ? tabs : [...tabs, { noteId }];
        set({ tabs: nextTabs, activeNoteId: noteId });
      },
      closeTab: (noteId) => {
        const { tabs, activeNoteId } = get();
        const index = tabs.findIndex((tab) => tab.noteId === noteId);
        if (index < 0) return;
        const nextTabs = tabs.filter((tab) => tab.noteId !== noteId);
        let nextActive = activeNoteId;
        if (activeNoteId === noteId) {
          const neighbour = nextTabs[index] ?? nextTabs[index - 1] ?? null;
          nextActive = neighbour?.noteId ?? null;
        }
        set({ tabs: nextTabs, activeNoteId: nextActive });
      },
      setActiveNote: (noteId) => set({ activeNoteId: noteId }),
      pruneTabs: (validIds) => {
        const valid = new Set(validIds);
        const { tabs, activeNoteId } = get();
        const nextTabs = tabs.filter((tab) => valid.has(tab.noteId));
        const nextActive =
          activeNoteId && valid.has(activeNoteId) ? activeNoteId : (nextTabs[0]?.noteId ?? null);
        if (nextTabs.length !== tabs.length || nextActive !== activeNoteId) {
          set({ tabs: nextTabs, activeNoteId: nextActive });
        }
      },
      toggleTree: () => set((state) => ({ treeVisible: !state.treeVisible })),
      toggleInfo: () => set((state) => ({ infoVisible: !state.infoVisible })),
      setMobilePanel: (panel) => set({ mobilePanel: panel }),
      setTreeWidth: (width) => set({ treeWidth: clamp(width, 232, 460) }),
      setInfoWidth: (width) => set({ infoWidth: clamp(width, 264, 440) }),
      selectFolder: (folderId) => set({ selectedFolderId: folderId }),
      toggleCollapsed: (folderId) =>
        set((state) => ({
          collapsedFolders: {
            ...state.collapsedFolders,
            [folderId]: !state.collapsedFolders[folderId],
          },
        })),
      setCollapsed: (folderId, collapsed) =>
        set((state) => ({
          collapsedFolders: { ...state.collapsedFolders, [folderId]: collapsed },
        })),
    }),
    {
      name: 'negar-ui-v1',
      partialize: (state) => ({
        tabs: state.tabs,
        activeNoteId: state.activeNoteId,
        treeVisible: state.treeVisible,
        infoVisible: state.infoVisible,
        treeWidth: state.treeWidth,
        infoWidth: state.infoWidth,
        selectedFolderId: state.selectedFolderId,
        collapsedFolders: state.collapsedFolders,
      }),
    },
  ),
);
