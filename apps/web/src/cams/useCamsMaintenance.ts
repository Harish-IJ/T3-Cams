import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

import { useThreadRouteRef } from "../hooks/useThreadRouteTarget";
import { useAllEnvironmentShellsBootstrapped, useThreadShells } from "../state/entities";
import { camThreadLink, useOpenCamsId } from "./camsRoute";
import { type Cams, useCamsStore } from "./camsStore";
import { listCams } from "./camsTree";

const CAMS_DISSOLVE_INTERVAL_MS = 60_000;

export function threadsToPrune(input: {
  cams: ReadonlyArray<Cams>;
  shells: ReadonlyMap<string, { archivedAt: string | null; deletedAt?: string | null }>;
  bootstrapped: boolean;
}): ReadonlyArray<string> {
  if (!input.bootstrapped) {
    return [];
  }
  const seen = new Set<string>();
  const keys: Array<string> = [];
  for (const entry of input.cams) {
    for (const cam of listCams(entry.root)) {
      if (cam.threadRef === null) continue;
      const key = scopedThreadKey(cam.threadRef);
      if (seen.has(key)) continue;
      const shell = input.shells.get(key);
      if (shell === undefined || shell.archivedAt !== null || shell.deletedAt != null) {
        seen.add(key);
        keys.push(key);
      }
    }
  }
  return keys;
}

export function nextFocusedThreadAfterPrune(input: {
  openCams: Cams | undefined;
  routeThreadKey: string | null;
  prunedThreadKeys: ReadonlySet<string>;
}): ScopedThreadRef | null {
  if (
    !input.openCams ||
    input.routeThreadKey === null ||
    !input.prunedThreadKeys.has(input.routeThreadKey)
  ) {
    return null;
  }
  for (const cam of listCams(input.openCams.root)) {
    if (cam.threadRef !== null && !input.prunedThreadKeys.has(scopedThreadKey(cam.threadRef))) {
      return cam.threadRef;
    }
  }
  return null;
}

export function useCamsMaintenance(): void {
  const bootstrapped = useAllEnvironmentShellsBootstrapped();
  const threadShells = useThreadShells();
  const camsById = useCamsStore((state) => state.cams);
  const openCamsId = useOpenCamsId();
  const routeThreadRef = useThreadRouteRef();
  const navigate = useNavigate();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- prunes archived, deleted, or missing thread cams from the persisted store
  useEffect(() => {
    if (!bootstrapped) return;
    const camsList = Object.values(camsById);
    if (camsList.length === 0) return;

    const shells = new Map<string, { archivedAt: string | null; deletedAt: string | null }>();
    for (const shell of threadShells) {
      shells.set(scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id)), shell);
    }

    const keys = threadsToPrune({ cams: camsList, shells, bootstrapped });
    if (keys.length === 0) return;

    const pruneNow = () => {
      const now = Date.now();
      const store = useCamsStore.getState();
      for (const key of keys) {
        store.removeThreadEverywhere(key, now);
      }
    };

    const nextFocusedRef =
      openCamsId !== null
        ? nextFocusedThreadAfterPrune({
            openCams: camsById[openCamsId],
            routeThreadKey: routeThreadRef !== null ? scopedThreadKey(routeThreadRef) : null,
            prunedThreadKeys: new Set(keys),
          })
        : null;

    if (openCamsId !== null && nextFocusedRef !== null) {
      // Navigate to the surviving cam first so CamsFrameProvider never strips ?cams mid-prune.
      void Promise.resolve(
        navigate({ ...camThreadLink(nextFocusedRef, openCamsId), replace: true }),
      ).then(pruneNow);
      return;
    }

    pruneNow();

    if (openCamsId !== null && !Object.hasOwn(useCamsStore.getState().cams, openCamsId)) {
      void navigate({ to: ".", search: {}, replace: true });
    }
  }, [bootstrapped, camsById, navigate, openCamsId, routeThreadRef, threadShells]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- dissolves stale single-cam groups on mount and on a 60-second interval
  useEffect(() => {
    const run = () => {
      const removed = useCamsStore.getState().dissolveStale(Date.now());
      if (openCamsId !== null && removed.includes(openCamsId)) {
        void navigate({ to: ".", search: {}, replace: true });
      }
    };
    run();
    const timer = window.setInterval(run, CAMS_DISSOLVE_INTERVAL_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [navigate, openCamsId]);
}
