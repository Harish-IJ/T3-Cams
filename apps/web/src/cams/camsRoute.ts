import type { ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { buildThreadRouteParams } from "../threadRoutes";
import { type Cams, firstThreadOf, useCamsStore } from "./camsStore";
import { findCamByThread, listCams } from "./camsTree";

export const CAM_MIN_WIDTH_PX = 320;

export interface CamsSearch {
  readonly cams?: string;
}

export function parseCamsSearch(raw: Record<string, unknown>): CamsSearch {
  const value = raw.cams;
  if (typeof value !== "string") {
    return {};
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? { cams: trimmed } : {};
}

export function useOpenCamsId(): string | null {
  const search = useSearch({ strict: false }) as Record<string, unknown>;
  return parseCamsSearch(search).cams ?? null;
}

export function resolveOpenCams(
  cams: Cams | undefined,
  routeThreadKey: string,
): { cams: Cams; focusedCamId: string } | null {
  if (!cams) {
    return null;
  }
  const cam = findCamByThread(cams.root, routeThreadKey);
  if (!cam) {
    return null;
  }
  return { cams, focusedCamId: cam.id };
}

export function camThreadLink(
  threadRef: ScopedThreadRef,
  camsId: string | null,
): {
  to: "/$environmentId/$threadId";
  params: ReturnType<typeof buildThreadRouteParams>;
  search: CamsSearch;
} {
  return {
    to: "/$environmentId/$threadId",
    params: buildThreadRouteParams(threadRef),
    search: camsId ? { cams: camsId } : {},
  };
}

export function useOpenCam(): (camsId: string, camId?: string) => Promise<void> {
  const navigate = useNavigate();
  return (camsId, camId) => {
    const store = useCamsStore.getState();
    const entry = store.cams[camsId];
    if (!entry) {
      return Promise.resolve();
    }
    const targetId = camId ?? entry.lastFocusedCamId;
    const cams = listCams(entry.root);
    const targetCam = cams.find((cam) => cam.id === targetId) ?? null;
    const resolvedCam =
      targetCam && targetCam.threadRef !== null
        ? targetCam
        : (cams.find((cam) => cam.threadRef !== null) ?? null);
    const targetRef = resolvedCam?.threadRef ?? firstThreadOf(entry);
    if (!targetRef) {
      return Promise.resolve();
    }
    if (resolvedCam && entry.lastFocusedCamId !== resolvedCam.id) {
      store.focusCam(camsId, resolvedCam.id);
    }
    return Promise.resolve(navigate(camThreadLink(targetRef, camsId))).then(() => undefined);
  };
}
