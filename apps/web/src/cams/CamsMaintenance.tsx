import { useAtomValue } from "@effect/atom-react";
import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import * as Option from "effect/Option";
import { Atom } from "effect/reactivity";
import { useEffect, useRef, useState } from "react";

import { useStableCallback } from "../hooks/useStableCallback";
import { useThreadRouteRef } from "../hooks/useThreadRouteTarget";
import { useQuietThreadShell } from "../state/entities";
import { environmentShell, liveShellEnvironmentIdsAtom } from "../state/shell";
import { useEnvironmentThread } from "../state/threads";
import { camThreadLink, useOpenCamsId } from "./camsRoute";
import { type Cams, useCamsStore } from "./camsStore";
import { listCams } from "./camsTree";
import { isCamsViewportSupported } from "./camsViewport";

const CAMS_DISSOLVE_INTERVAL_MS = 60_000;

export type CamThreadAuthoritativeStatus = "alive" | "removed" | "unknown";

const threadRemovedInShellAtom = Atom.family((key: string) => {
  const ref = parseScopedThreadKey(key);
  return Atom.make((get) =>
    ref === null
      ? false
      : get(environmentShell.stateValueAtom(ref.environmentId)).removedAt.has(ref.threadId),
  ).pipe(Atom.withLabel(`cams-thread-removed:${key}`));
});

export function threadsToPrune(input: {
  readonly cams: ReadonlyArray<Cams>;
  readonly shells: ReadonlyMap<string, { archivedAt: string | null; deletedAt?: string | null }>;
  readonly liveEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly removedInShellKeys?: ReadonlySet<string>;
  readonly authoritativeStatusByKey?: ReadonlyMap<string, CamThreadAuthoritativeStatus>;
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
      if (input.removedInShellKeys?.has(key)) {
        seen.add(key);
        keys.push(key);
        continue;
      }
      // Absence from the shell window can mean a newly created thread or an unpaged settled thread;
      // require authoritative confirmation before permanently pruning saved cams.
      if (input.authoritativeStatusByKey?.get(key) === "removed") {
        seen.add(key);
        keys.push(key);
      }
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

function AbsentCamThreadProbe({
  threadRef,
  onConfirmedRemoved,
  onConfirmedAlive,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly onConfirmedRemoved: () => void;
  readonly onConfirmedAlive: () => void;
}) {
  const detail = useEnvironmentThread(threadRef.environmentId, threadRef.threadId);
  const removed =
    detail.status === "deleted" ||
    (detail.status === "live" &&
      Option.isSome(detail.data) &&
      (detail.data.value.thread.archivedAt !== null ||
        detail.data.value.thread.deletedAt !== null));
  const alive =
    detail.status === "live" &&
    Option.isSome(detail.data) &&
    detail.data.value.thread.archivedAt === null &&
    detail.data.value.thread.deletedAt === null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reports authoritative existence outcome for a cam thread absent from the shell window
  useEffect(() => {
    if (removed) {
      onConfirmedRemoved();
    } else if (alive) {
      onConfirmedAlive();
    }
  }, [alive, onConfirmedAlive, onConfirmedRemoved, removed]);

  return null;
}

function CamThreadPruneWatcher({
  threadKey,
  threadRef,
  isLive,
  onPruneThread,
}: {
  readonly threadKey: string;
  readonly threadRef: ScopedThreadRef;
  readonly isLive: boolean;
  readonly onPruneThread: (threadKey: string) => void;
}) {
  // Unfiltered point read: tag-hidden threads still resolve here so they are never mistaken for deleted.
  const shell = useQuietThreadShell(threadRef);
  const removedInShell = useAtomValue(threadRemovedInShellAtom(threadKey));
  const [confirmedAlive, setConfirmedAlive] = useState(false);

  if (confirmedAlive && (shell !== null || removedInShell)) {
    setConfirmedAlive(false);
  }

  const shouldPruneDirect =
    isLive &&
    (shell !== null ? shell.archivedAt !== null || shell.deletedAt != null : removedInShell);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- prunes a cam thread immediately when its shell marks it archived/deleted or stream removes it
  useEffect(() => {
    if (!shouldPruneDirect) return;
    onPruneThread(threadKey);
  }, [onPruneThread, shouldPruneDirect, threadKey]);

  const shouldProbeAbsent = isLive && shell === null && !removedInShell && !confirmedAlive;
  return shouldProbeAbsent ? (
    <AbsentCamThreadProbe
      threadRef={threadRef}
      onConfirmedRemoved={() => onPruneThread(threadKey)}
      onConfirmedAlive={() => setConfirmedAlive(true)}
    />
  ) : null;
}

function ActiveCamsMaintenance() {
  const liveEnvironmentIds = useAtomValue(liveShellEnvironmentIdsAtom);
  const camsById = useCamsStore((state) => state.cams);
  const openCamsId = useOpenCamsId();
  const routeThreadRef = useThreadRouteRef();
  const navigate = useNavigate();

  const uniqueThreads = new Map<string, ScopedThreadRef>();
  for (const entry of Object.values(camsById)) {
    for (const cam of listCams(entry.root)) {
      if (cam.threadRef === null) continue;
      const key = scopedThreadKey(cam.threadRef);
      if (!uniqueThreads.has(key)) {
        uniqueThreads.set(key, cam.threadRef);
      }
    }
  }

  const mountedRef = useRef(true);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- guards async post-navigation prune callbacks against unmounted maintenance
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const pruneThreadKey = useStableCallback((threadKey: string) => {
    const store = useCamsStore.getState();
    const pruneNow = () => {
      if (!mountedRef.current) return;
      useCamsStore.getState().removeThreadEverywhere(threadKey, Date.now());
    };

    const camsSupported = isCamsViewportSupported();
    const activeOpenCamsId = camsSupported ? openCamsId : null;
    const nextFocusedRef =
      activeOpenCamsId !== null
        ? nextFocusedThreadAfterPrune({
            openCams: store.cams[activeOpenCamsId],
            routeThreadKey: routeThreadRef !== null ? scopedThreadKey(routeThreadRef) : null,
            prunedThreadKeys: new Set([threadKey]),
          })
        : null;

    if (activeOpenCamsId !== null && nextFocusedRef !== null) {
      // Navigate to the surviving cam first so CamsFrameProvider never strips ?cams mid-prune.
      void Promise.resolve(
        navigate({ ...camThreadLink(nextFocusedRef, activeOpenCamsId), replace: true }),
      )
        .then(pruneNow)
        .catch(() => {});
      return;
    }

    pruneNow();

    if (
      activeOpenCamsId !== null &&
      routeThreadRef !== null &&
      !Object.hasOwn(useCamsStore.getState().cams, activeOpenCamsId)
    ) {
      void navigate({ ...camThreadLink(routeThreadRef, null), replace: true });
    }
  });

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

  return (
    <>
      {[...uniqueThreads.entries()].map(([threadKey, threadRef]) => (
        <CamThreadPruneWatcher
          key={threadKey}
          threadKey={threadKey}
          threadRef={threadRef}
          isLive={liveEnvironmentIds.has(threadRef.environmentId)}
          onPruneThread={pruneThreadKey}
        />
      ))}
    </>
  );
}

export function CamsMaintenance() {
  const hasCams = useCamsStore((state) => state.order.length > 0);
  return hasCams ? <ActiveCamsMaintenance /> : null;
}
