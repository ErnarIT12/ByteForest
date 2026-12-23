/**
 * State and flows of the file actions: the context menu, the confirmation dialog and the
 * feedback message. IPC lives here; the menu and dialog components only render it.
 */
import { create } from 'zustand';
import {
  copyNodePath,
  exportReport,
  locateNode,
  moveNodeToTrash,
  nodeDetails,
  openTrash,
  revealNodeInFileManager,
  type NodeDetails,
} from './api';
import type { MenuAction } from './contextMenu';
import { affectsMore } from './discardModel';
import { useDiscardPile } from './discardPile';
import { drivesMayChange, refreshDrives } from './drives';
import { openDupesIn } from './dupesSearch';
import { useSettingsStore } from './hooks/useSettings';
import { canChangeDisk, moveBlockedReason } from './snapshotsModel';
import { useAppStore } from './store';
import { strings } from './strings';

interface MenuState {
  scanId: number;
  details: NodeDetails;
  x: number;
  y: number;
  /** Top of the button that opened it. */
  above?: number;
}

interface ConfirmState {
  scanId: number;
  details: NodeDetails;
  busy: boolean;
}

interface FileActionsState {
  menu: MenuState | null;
  confirm: ConfirmState | null;
  /** A single move is being prepared or runs; further requests are ignored. */
  trashing: boolean;
  /** Feedback line (success or failure) of the last action. */
  notice: string;
  /** Distinguishes overlapping `openMenu` lookups; only the latest one opens. */
  request: number;
  /**
   * Looks the node up and opens the context menu at viewport position (`x`, `y`), or, where it
   * does not fit, above `above`.
   */
  openMenu(scanId: number, id: number, x: number, y: number, above?: number): Promise<void>;
  closeMenu(): void;
  runMenuAction(action: MenuAction): void;
  /**
   * Does `action` with an item of the result `scanId`. With `ask` a move is confirmed even if
   * the settings say that it need not be.
   */
  act(action: MenuAction, scanId: number, details: NodeDetails, ask?: boolean): void;
  /** Shows a node in Finder or File Explorer. */
  reveal(scanId: number, id: number): void;
  /** Opens the confirmation dialog for moving `id` to the Recycle Bin / Trash. */
  requestTrash(scanId: number, id: number): Promise<void>;
  cancelTrash(): void;
  confirmTrash(): Promise<void>;
  setNotice(message: string): void;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const useFileActions = create<FileActionsState>()((set, get) => {
  /** Runs a path based IPC action and reports the outcome in the notice line. */
  const perform = async (
    scanId: number,
    id: number,
    action: (scan: number, node: number) => Promise<void>,
    success = '',
  ) => {
    try {
      await action(scanId, id);
      set({ notice: success });
    } catch (error) {
      set({ notice: message(error) });
    }
  };

  const executeTrash = async (scanId: number, details: NodeDetails) => {
    const bin = strings.trashBinName(useAppStore.getState().isMac);
    try {
      const result = await moveNodeToTrash(scanId, details.node.id);
      if (useAppStore.getState().resultScanId === scanId) {
        useAppStore.getState().applyRemoval(details.node.id, result);
      }
      void refreshDrives();
      set({ notice: strings.movedToTrash(details.node.name, bin) });
    } catch (error) {
      set({ notice: strings.trashFailed(message(error)) });
    }
  };

  /** Runs `job` unless a move is already being prepared, confirmed or carried out. */
  const exclusive = async (job: () => Promise<void>) => {
    if (get().trashing || get().confirm || useDiscardPile.getState().busy) return;
    set({ trashing: true });
    try {
      await job();
    } finally {
      set({ trashing: false });
    }
  };

  const trashOrConfirm = async (scanId: number, details: NodeDetails, ask = false) => {
    const app = useAppStore.getState();
    if (app.resultScanId !== scanId) return;
    const blocked = moveBlockedReason(app);
    if (blocked) {
      set({ notice: blocked });
    } else if (ask || useSettingsStore.getState().settings.confirm_before_trash || affectsMore(details)) {
      set({ confirm: { scanId, details, busy: false } });
    } else {
      await executeTrash(scanId, details);
    }
  };

  return {
    menu: null,
    confirm: null,
    trashing: false,
    notice: '',
    request: 0,

    openMenu: async (scanId, id, x, y, above) => {
      const request = get().request + 1;
      set({ request, notice: '' });
      try {
        const details = await nodeDetails(scanId, id);
        if (get().request !== request || useAppStore.getState().resultScanId !== scanId) return;
        set({ menu: { scanId, details, x, y, above } });
      } catch (error) {
        if (get().request === request) set({ notice: message(error) });
      }
    },

    closeMenu: () => set((s) => ({ menu: null, request: s.request + 1 })),

    runMenuAction: (action) => {
      const menu = get().menu;
      if (!menu) return;
      set({ menu: null });
      get().act(action, menu.scanId, menu.details);
    },

    act: (action, scanId, details, ask) => {
      const id = details.node.id;
      switch (action) {
        case 'open':
          void locateNode(scanId, id).then(
            (steps) => {
              if (useAppStore.getState().resultScanId !== scanId) return;
              useAppStore
                .getState()
                .setFocus(id, steps.map(({ id: stepId, name }) => ({ id: stepId, name })));
            },
            (error: unknown) => set({ notice: message(error) }),
          );
          break;
        case 'findDupes':
          if (!canChangeDisk(useAppStore.getState().resultSource)) {
            set({ notice: strings.snapshotReadOnly });
            break;
          }
          if (useAppStore.getState().resultScanId === scanId) {
            openDupesIn({ id, name: details.node.name });
          }
          break;
        case 'reveal':
          void perform(scanId, id, revealNodeInFileManager);
          break;
        case 'copy':
          void perform(scanId, id, copyNodePath, strings.pathCopied);
          break;
        case 'exportReport':
          void exportReport(scanId, id).then(
            (path) => { if (path) set({ notice: strings.reportExported(path) }); },
            (error: unknown) => set({ notice: `${strings.reportExportFailed}: ${message(error)}` }),
          );
          break;
        case 'discardAdd':
          if (useAppStore.getState().resultScanId === scanId) useDiscardPile.getState().add([id]);
          break;
        case 'discardRemove':
          if (useAppStore.getState().resultScanId === scanId) useDiscardPile.getState().remove(id);
          break;
        case 'trash':
          void exclusive(() => trashOrConfirm(scanId, details, ask));
          break;
      }
    },

    reveal: (scanId, id) => void perform(scanId, id, revealNodeInFileManager),

    requestTrash: async (scanId, id) => {
      const blocked = moveBlockedReason(useAppStore.getState());
      if (blocked) {
        set({ notice: blocked });
        return;
      }
      await exclusive(async () => {
        set({ notice: '' });
        try {
          const details = await nodeDetails(scanId, id);
          set({ menu: null });
          await trashOrConfirm(scanId, details);
        } catch (error) {
          set({ notice: message(error) });
        }
      });
    },

    cancelTrash: () => {
      if (!get().confirm?.busy) set({ confirm: null });
    },

    confirmTrash: async () => {
      const confirm = get().confirm;
      if (!confirm || confirm.busy) return;
      const { scanId, details } = confirm;
      const pending = { ...confirm, busy: true };
      set({ confirm: pending });
      await executeTrash(scanId, details);
      if (get().confirm === pending) set({ confirm: null });
    },

    setNotice: (notice) => set({ notice }),
  };
});

/** Shows the bin in the file manager. Emptying it there changes how much is free. */
export function showTrash(): void {
  drivesMayChange();
  openTrash().catch((error: unknown) => useFileActions.getState().setNotice(message(error)));
}

/** For the `onContextMenu` of a row: opens the menu for the node `id` of the result `scanId`. */
export const openMenuOn = (scanId: number | null, id: number) =>
  (event: { preventDefault(): void; clientX: number; clientY: number }): void => {
    event.preventDefault();
    if (scanId === null) return;
    void useFileActions.getState().openMenu(scanId, id, event.clientX, event.clientY);
  };
