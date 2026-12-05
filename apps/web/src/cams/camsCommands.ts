import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";

import { isCommandPaletteOpen } from "../commandPaletteBus";
import { type CommandHandler, registerCommands } from "../shortcuts/dispatcher";
import { closeCamWithNavigation } from "./camsActions";
import { useCamsStore } from "./camsStore";
import {
  type FocusDirection,
  type SplitSide,
  findCamByThread,
  listCams,
  neighborCam,
} from "./camsTree";
import { isCamsViewportSupported } from "./camsViewport";

export function splitFromThread(input: {
  readonly threadRef: ScopedThreadRef;
  readonly openCamsId: string | null;
  readonly side: SplitSide;
  readonly now: number;
}): { camsId: string; focusCamId: string; camCount: number } {
  const store = useCamsStore.getState();
  const openEntry = input.openCamsId !== null ? store.cams[input.openCamsId] : undefined;
  const currentCam = openEntry
    ? findCamByThread(openEntry.root, scopedThreadKey(input.threadRef))
    : null;

  if (openEntry && currentCam) {
    store.addCam(
      openEntry.id,
      { threadRef: null, nextTo: currentCam.id, side: input.side },
      input.now,
    );
    const updated = useCamsStore.getState().cams[openEntry.id];
    return {
      camsId: openEntry.id,
      focusCamId: currentCam.id,
      camCount: updated ? listCams(updated.root).length : 0,
    };
  }

  const { camsId, camId } = store.createCams(input.threadRef, undefined, input.now);
  store.addCam(camsId, { threadRef: null, nextTo: camId, side: input.side }, input.now);
  const updated = useCamsStore.getState().cams[camsId];
  return {
    camsId,
    focusCamId: camId,
    camCount: updated ? listCams(updated.root).length : 0,
  };
}

export interface RegisterCamsCommandsOptions {
  readonly getOpen: () => { camsId: string; focusedCamId: string } | null;
  readonly getActiveThread: () => ScopedThreadRef | null;
  readonly openCam: (camsId: string, camId?: string) => void | Promise<void>;
  readonly navigateToCam: (
    threadRef: ScopedThreadRef,
    camsId: string | null,
  ) => void | Promise<void>;
  readonly onSoftLimit?: (count: number) => void;
}

export function registerCamsCommands(options: RegisterCamsCommandsOptions): () => void {
  const guard = (): boolean => isCamsViewportSupported() && !isCommandPaletteOpen();

  const split =
    (side: SplitSide): CommandHandler =>
    (event) => {
      if (!guard()) return false;
      const activeThreadRef = options.getActiveThread();
      if (!activeThreadRef) return false;
      event.preventDefault();
      const open = options.getOpen();
      const result = splitFromThread({
        threadRef: activeThreadRef,
        openCamsId: open?.camsId ?? null,
        side,
        now: Date.now(),
      });
      options.onSoftLimit?.(result.camCount);
      void options.openCam(result.camsId, result.focusCamId);
    };

  const focusDirection =
    (direction: FocusDirection): CommandHandler =>
    (event) => {
      if (!guard()) return false;
      const open = options.getOpen();
      if (!open) return false;
      const entry = useCamsStore.getState().cams[open.camsId];
      if (!entry) return false;
      const nextCamId = neighborCam(entry.root, open.focusedCamId, direction, {
        onlyThreaded: true,
      });
      if (nextCamId === null) return false;
      event.preventDefault();
      void options.openCam(open.camsId, nextCamId);
    };

  const focusCycle =
    (step: 1 | -1): CommandHandler =>
    (event) => {
      if (!guard()) return false;
      const open = options.getOpen();
      if (!open) return false;
      const entry = useCamsStore.getState().cams[open.camsId];
      if (!entry) return false;
      const threaded = listCams(entry.root).filter((cam) => cam.threadRef !== null);
      if (threaded.length < 2) return false;
      event.preventDefault();
      const currentIndex = threaded.findIndex((cam) => cam.id === open.focusedCamId);
      const nextIndex =
        currentIndex === -1 ? 0 : (currentIndex + step + threaded.length) % threaded.length;
      const nextCam = threaded[nextIndex];
      if (nextCam) {
        void options.openCam(open.camsId, nextCam.id);
      }
    };

  const closeFocusedCam: CommandHandler = (event) => {
    if (!guard()) return false;
    const open = options.getOpen();
    if (!open) return false;
    const entry = useCamsStore.getState().cams[open.camsId];
    if (!entry) return false;
    event.preventDefault();
    closeCamWithNavigation({
      camsId: open.camsId,
      camId: open.focusedCamId,
      focused: true,
      fallbackRef: options.getActiveThread(),
      navigateToCam: options.navigateToCam,
    });
  };

  const toggleMaximize: CommandHandler = (event) => {
    if (!guard()) return false;
    const open = options.getOpen();
    if (!open) return false;
    const entry = useCamsStore.getState().cams[open.camsId];
    if (!entry) return false;
    const cams = listCams(entry.root);
    if (cams.length <= 1 && entry.maximizedCamId === null) return false;
    const targetCamId = entry.maximizedCamId ?? open.focusedCamId;
    const cam = cams.find((candidate) => candidate.id === targetCamId);
    if (!cam) return false;
    event.preventDefault();
    useCamsStore.getState().toggleCamMaximized(open.camsId, targetCamId);
  };

  return registerCommands({
    "cams.splitRight": split("right"),
    "cams.splitDown": split("down"),
    "cams.focusLeft": focusDirection("left"),
    "cams.focusRight": focusDirection("right"),
    "cams.focusUp": focusDirection("up"),
    "cams.focusDown": focusDirection("down"),
    "cams.focusNext": focusCycle(1),
    "cams.focusPrevious": focusCycle(-1),
    "cams.closeCam": closeFocusedCam,
    "cams.toggleMaximize": toggleMaximize,
  });
}
