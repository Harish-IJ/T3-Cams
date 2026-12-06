import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { msg } from "gt-react";

import { toastManager } from "../components/ui/toast";
import { m } from "../i18n/messages";
import { CAMS_SOFT_LIMIT, type Cams, useCamsStore } from "./camsStore";
import { findCamByThread, listCams } from "./camsTree";

const closingCamKeys = new Set<string>();

export function warnIfPastSoftLimit(camCount: number): void {
  if (camCount <= CAMS_SOFT_LIMIT) {
    return;
  }
  toastManager.add({
    type: "warning",
    title: m(msg`Many cams open`),
    description: m(
      msg`You have ${{ count: camCount }} cams open. Consider closing some for smoother performance.`,
    ),
  });
}

export function listCamsMenuTargets(): ReadonlyArray<{
  readonly id: string;
  readonly name: string;
}> {
  const { cams, order } = useCamsStore.getState();
  return order.flatMap((id) => {
    const entry = cams[id];
    return entry ? [{ id: entry.id, name: entry.name }] : [];
  });
}

export function runCamsThreadAction(input: {
  readonly action: string;
  readonly threadRef: ScopedThreadRef;
  readonly openCam: (camsId: string, camId?: string) => void | Promise<void>;
}): boolean {
  if (input.action === "cams-new") {
    const { camsId, camId } = useCamsStore
      .getState()
      .createCams(input.threadRef, undefined, Date.now());
    void input.openCam(camsId, camId);
    return true;
  }

  if (input.action.startsWith("cams-add:")) {
    const targetCamsId = input.action.slice("cams-add:".length);
    const store = useCamsStore.getState();
    const targetCams = store.cams[targetCamsId];
    if (!targetCams) return true;
    const { camId, existed } = store.addCam(
      targetCamsId,
      { threadRef: input.threadRef, nextTo: targetCams.lastFocusedCamId, side: "right" },
      Date.now(),
    );
    if (!camId) return true;
    const updated = useCamsStore.getState().cams[targetCamsId];
    if (!existed && updated) {
      warnIfPastSoftLimit(listCams(updated.root).length);
    }
    void input.openCam(targetCamsId, camId);
    return true;
  }

  return false;
}

export function assignThreadToCam(input: {
  readonly camsId: string;
  readonly camId: string;
  readonly threadRef: ScopedThreadRef;
  readonly openCam: (camsId: string, camId?: string) => void | Promise<void>;
}): void {
  useCamsStore.getState().setCamThread(input.camsId, input.camId, input.threadRef);
  const updated = useCamsStore.getState().cams[input.camsId];
  const targetCamId =
    (updated ? findCamByThread(updated.root, scopedThreadKey(input.threadRef))?.id : null) ??
    input.camId;
  void input.openCam(input.camsId, targetCamId);
}

export function closeCamWithNavigation(input: {
  readonly camsId: string;
  readonly camId: string;
  readonly focused: boolean;
  readonly fallbackRef: ScopedThreadRef | null;
  readonly navigateToCam: (
    threadRef: ScopedThreadRef,
    camsId: string | null,
  ) => void | Promise<void>;
}): void {
  const lockKey = `${input.camsId}:${input.camId}`;
  if (closingCamKeys.has(lockKey)) return;

  const store = useCamsStore.getState();
  const entry = store.cams[input.camsId];
  if (!entry) return;

  const allCams = listCams(entry.root);
  const closingCam = allCams.find((candidate) => candidate.id === input.camId) ?? null;
  const nextThreaded =
    allCams.find((candidate) => candidate.id !== input.camId && candidate.threadRef !== null) ??
    null;

  if (nextThreaded === null) {
    const fallbackRef = closingCam?.threadRef ?? input.fallbackRef;
    store.closeCam(input.camsId, input.camId, Date.now());
    if (fallbackRef) {
      void input.navigateToCam(fallbackRef, null);
    }
    return;
  }

  if (!input.focused) {
    store.closeCam(input.camsId, input.camId, Date.now());
    return;
  }

  closingCamKeys.add(lockKey);
  void Promise.resolve(input.navigateToCam(nextThreaded.threadRef!, input.camsId))
    .then(() => {
      useCamsStore.getState().closeCam(input.camsId, input.camId, Date.now());
    })
    .catch(() => {})
    .finally(() => {
      closingCamKeys.delete(lockKey);
    });
}

export function deleteCamsWithUndo(camsId: string): void {
  const state = useCamsStore.getState();
  const entry: Cams | undefined = state.cams[camsId];
  if (!entry) return;
  const originalIndex = state.order.indexOf(camsId);
  state.deleteCams(camsId);
  toastManager.add({
    type: "info",
    title: m(msg`Deleted ${{ name: entry.name }}`),
    actionProps: {
      children: m(msg`Undo`),
      onClick: () => {
        useCamsStore.getState().restoreCams(entry, originalIndex);
      },
    },
  });
}
