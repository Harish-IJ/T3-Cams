import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";

import { type CommandHandler, registerCommands } from "../shortcuts/dispatcher";
import { CAMS_SOFT_LIMIT, useCamsStore } from "./camsStore";
import {
  type FocusDirection,
  type SplitSide,
  findCamByThread,
  listCams,
  neighborCam,
} from "./camsTree";

export function splitFromThread(input: {
  readonly threadRef: ScopedThreadRef;
  readonly title: string;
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

  const { camsId, camId } = store.createCams(input.threadRef, input.title, input.now);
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
  readonly getActiveThread: () => { threadRef: ScopedThreadRef; title: string } | null;
  readonly openCam: (camsId: string, camId?: string) => void | Promise<void>;
  readonly exitCams: (threadRef: ScopedThreadRef) => void;
  readonly onSoftLimit?: (count: number) => void;
}

export function registerCamsCommands(options: RegisterCamsCommandsOptions): () => void {
  const split =
    (side: SplitSide): CommandHandler =>
    (event) => {
      const active = options.getActiveThread();
      if (!active) return false;
      event.preventDefault();
      const open = options.getOpen();
      const result = splitFromThread({
        threadRef: active.threadRef,
        title: active.title,
        openCamsId: open?.camsId ?? null,
        side,
        now: Date.now(),
      });
      if (result.camCount > CAMS_SOFT_LIMIT) {
        options.onSoftLimit?.(result.camCount);
      }
      options.openCam(result.camsId, result.focusCamId);
    };

  const focusDirection =
    (direction: FocusDirection): CommandHandler =>
    (event) => {
      const open = options.getOpen();
      if (!open) return false;
      const entry = useCamsStore.getState().cams[open.camsId];
      if (!entry) return false;
      event.preventDefault();
      const camsById = new Map(listCams(entry.root).map((cam) => [cam.id, cam]));
      const visited = new Set<string>([open.focusedCamId]);
      let cursor = open.focusedCamId;
      while (true) {
        const nextCamId = neighborCam(entry.root, cursor, direction);
        if (nextCamId === null || visited.has(nextCamId)) {
          return;
        }
        visited.add(nextCamId);
        const nextCam = camsById.get(nextCamId);
        if (nextCam && nextCam.threadRef !== null) {
          options.openCam(open.camsId, nextCamId);
          return;
        }
        cursor = nextCamId;
      }
    };

  const focusCycle =
    (step: 1 | -1): CommandHandler =>
    (event) => {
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
        options.openCam(open.camsId, nextCam.id);
      }
    };

  const closeFocusedCam: CommandHandler = (event) => {
    const open = options.getOpen();
    if (!open) return false;
    const beforeEntry = useCamsStore.getState().cams[open.camsId];
    if (!beforeEntry) return false;
    event.preventDefault();
    const allCams = listCams(beforeEntry.root);
    const beforeCam = allCams.find((cam) => cam.id === open.focusedCamId);
    const nextThreaded =
      allCams.find((cam) => cam.id !== open.focusedCamId && cam.threadRef !== null) ?? null;
    const active = options.getActiveThread();
    if (nextThreaded === null) {
      useCamsStore.getState().closeCam(open.camsId, open.focusedCamId, Date.now());
      const fallbackRef = beforeCam?.threadRef ?? active?.threadRef ?? null;
      if (fallbackRef) {
        options.exitCams(fallbackRef);
      }
      return;
    }
    void Promise.resolve(options.openCam(open.camsId, nextThreaded.id)).then(() => {
      useCamsStore.getState().closeCam(open.camsId, open.focusedCamId, Date.now());
    });
  };

  const toggleMaximize: CommandHandler = (event) => {
    const open = options.getOpen();
    if (!open) return false;
    const entry = useCamsStore.getState().cams[open.camsId];
    if (!entry) return false;
    const cam = listCams(entry.root).find((candidate) => candidate.id === open.focusedCamId);
    if (!cam) return false;
    event.preventDefault();
    useCamsStore.getState().toggleCamMaximized(open.camsId, open.focusedCamId);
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
