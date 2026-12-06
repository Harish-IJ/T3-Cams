import type { ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { buildThreadRouteParams } from "../threadRoutes";
import { type Cams, useCamsStore } from "./camsStore";
import { findCamByThread, listCams } from "./camsTree";
import { isCamsViewportSupported } from "./camsViewport";

interface CamsSearch {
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
  return useSearch({
    strict: false,
    select: (search) => parseCamsSearch(search as Record<string, unknown>).cams ?? null,
  });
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

let openCamNavigationGeneration = 0;

export function openCamWithNavigate(
  navigate: (options: ReturnType<typeof camThreadLink>) => unknown,
  camsId: string,
  camId?: string,
): Promise<void> {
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
  const targetRef = resolvedCam?.threadRef ?? null;
  if (!targetRef) {
    return Promise.resolve();
  }
  const openInCams = isCamsViewportSupported();
  const generation = ++openCamNavigationGeneration;
  return Promise.resolve()
    .then(() => navigate(camThreadLink(targetRef, openInCams ? camsId : null)))
    .then(() => {
      if (openInCams && resolvedCam && generation === openCamNavigationGeneration) {
        useCamsStore.getState().focusCam(camsId, resolvedCam.id);
      }
    });
}

export function useOpenCam(): (camsId: string, camId?: string) => Promise<void> {
  const navigate = useNavigate();
  return (camsId, camId) => openCamWithNavigate(navigate, camsId, camId);
}
