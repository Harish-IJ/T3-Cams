import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

import { useThreadRouteRef } from "../hooks/useThreadRouteTarget";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { useQuietThreadShells } from "../state/entities";
import { liveShellEnvironmentIdsAtom } from "../state/shell";
import { olderSettledThreads } from "../state/threads";
import { camThreadLink, useOpenCamsId } from "./camsRoute";
import { type Cams, useCamsStore } from "./camsStore";
import { listCams } from "./camsTree";

const CAMS_DISSOLVE_INTERVAL_MS = 60_000;

export function threadsToPrune(input: {
  readonly cams: ReadonlyArray<Cams>;
  readonly shells: ReadonlyMap<string, { archivedAt: string | null; deletedAt?: string | null }>;
  readonly liveEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly hasOlderSettled?: (environmentId: EnvironmentId) => boolean;
}): ReadonlyArray<string> {
  if (input.liveEnvironmentIds.size === 0) {
    return [];
  }
  const seen = new Set<string>();
  const keys: Array<string> = [];
  for (const entry of input.cams) {
    for (const cam of listCams(entry.root)) {
      if (cam.threadRef === null) continue;
      if (!input.liveEnvironmentIds.has(cam.threadRef.environmentId)) continue;
      const key = scopedThreadKey(cam.threadRef);
      if (seen.has(key)) continue;
      const shell = input.shells.get(key);
      if (shell !== undefined) {
        if (shell.archivedAt !== null || shell.deletedAt != null) {
          seen.add(key);
          keys.push(key);
        }
        continue;
      }
      // If the server's shell window omits older settled threads, absence does not prove deletion.
      if (input.hasOlderSettled?.(cam.threadRef.environmentId)) {
        continue;
      }
      seen.add(key);
      keys.push(key);
    }
  }
  return keys;
}

export function nextFocusedThreadAfterPrune(input: {
  readonly openCams: Cams | undefined;
  readonly routeThreadKey: string | null;
  readonly prunedThreadKeys: ReadonlySet<string>;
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

function ActiveCamsMaintenance() {
  const liveEnvironmentIds = useAtomValue(liveShellEnvironmentIdsAtom);
  const threadShells = useQuietThreadShells();
  const camsById = useCamsStore((state) => state.cams);
  const openCamsId = useOpenCamsId();
  const routeThreadRef = useThreadRouteRef();
  const navigate = useNavigate();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- prunes archived, deleted, or missing thread cams once their environment shell is live
  useEffect(() => {
    if (liveEnvironmentIds.size === 0) return;
    const camsList = Object.values(camsById);
    if (camsList.length === 0) return;

    const shells = new Map<string, { archivedAt: string | null; deletedAt: string | null }>();
    for (const shell of threadShells) {
      shells.set(scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id)), shell);
    }

    const keys = threadsToPrune({
      cams: camsList,
      shells,
      liveEnvironmentIds,
      hasOlderSettled: (environmentId) =>
        appAtomRegistry.get(olderSettledThreads.olderSettledAtom(environmentId)) !== null,
    });
    if (keys.length === 0) return;

    let cancelled = false;
    const pruneNow = () => {
      if (cancelled) return;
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
      )
        .then(pruneNow)
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }

    pruneNow();

    if (
      openCamsId !== null &&
      routeThreadRef !== null &&
      !Object.hasOwn(useCamsStore.getState().cams, openCamsId)
    ) {
      void navigate({ ...camThreadLink(routeThreadRef, null), replace: true });
    }
    return () => {
      cancelled = true;
    };
  }, [camsById, liveEnvironmentIds, navigate, openCamsId, routeThreadRef, threadShells]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- dissolves stale inactive single-cam groups on mount and on a 60-second interval
  useEffect(() => {
    const run = () => {
      useCamsStore.getState().dissolveStale(Date.now(), openCamsId);
    };
    run();
    const timer = window.setInterval(run, CAMS_DISSOLVE_INTERVAL_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [openCamsId]);

  return null;
}

export function CamsMaintenance() {
  const hasCams = useCamsStore((state) => state.order.length > 0);
  return hasCams ? <ActiveCamsMaintenance /> : null;
}
