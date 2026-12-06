import { useAtomValue } from "@effect/atom-react";
import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import * as Option from "effect/Option";
import { Atom } from "effect/reactivity";
import { useEffect, useState } from "react";

import { useStableCallback } from "../hooks/useStableCallback";
import { useThreadRouteRef } from "../hooks/useThreadRouteTarget";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { useQuietThreadShell } from "../state/entities";
import { environmentShell, liveShellEnvironmentIdsAtom } from "../state/shell";
import { environmentThreadShells, useEnvironmentThread } from "../state/threads";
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
  onRemovableChange,
}: {
  readonly threadKey: string;
  readonly threadRef: ScopedThreadRef;
  readonly isLive: boolean;
  readonly onRemovableChange: (threadKey: string, removable: boolean) => void;
}) {
  // Unfiltered point read: tag-hidden threads still resolve here so they are never mistaken for deleted.
  const shell = useQuietThreadShell(threadRef);
  const removedInShell = useAtomValue(threadRemovedInShellAtom(threadKey));
  const [confirmedAlive, setConfirmedAlive] = useState(false);
  const [confirmedRemoved, setConfirmedRemoved] = useState(false);

  if (confirmedAlive && (!isLive || shell !== null || removedInShell)) {
    setConfirmedAlive(false);
  }
  if (
    confirmedRemoved &&
    (!isLive || (shell !== null && shell.archivedAt === null && shell.deletedAt == null))
  ) {
    setConfirmedRemoved(false);
  }

  const shouldPruneDirect =
    isLive &&
    (shell !== null ? shell.archivedAt !== null || shell.deletedAt != null : removedInShell);
  const removable = shouldPruneDirect || (isLive && shell === null && confirmedRemoved);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reports live per-thread removability to the coordinated batch pruner
  useEffect(() => {
    onRemovableChange(threadKey, removable);
    return () => {
      onRemovableChange(threadKey, false);
    };
  }, [onRemovableChange, removable, threadKey]);

  const shouldProbeAbsent =
    isLive && shell === null && !removedInShell && !confirmedAlive && !confirmedRemoved;
  return shouldProbeAbsent ? (
    <AbsentCamThreadProbe
      threadRef={threadRef}
      onConfirmedRemoved={() => setConfirmedRemoved(true)}
      onConfirmedAlive={() => setConfirmedAlive(true)}
    />
  ) : null;
}

function isThreadRestoredInLiveShell(threadKey: string): boolean {
  const ref = parseScopedThreadKey(threadKey);
  if (ref === null) return false;
  const shell = appAtomRegistry.get(environmentThreadShells.quietThreadShellAtom(ref));
  return shell !== null && shell.archivedAt === null && shell.deletedAt == null;
}

function isThreadCurrentlyRemovable(threadKey: string): boolean {
  const ref = parseScopedThreadKey(threadKey);
  if (ref === null) return false;
  const shell = appAtomRegistry.get(environmentThreadShells.quietThreadShellAtom(ref));
  if (shell !== null) {
    return shell.archivedAt !== null || shell.deletedAt != null;
  }
  return appAtomRegistry.get(threadRemovedInShellAtom(threadKey));
}

export async function executeCoordinatedCamPrune(input: {
  readonly removableKeys: ReadonlyArray<string>;
  readonly openCamsId: string | null;
  readonly routeThreadRef: ScopedThreadRef | null;
  readonly isCancelled: () => boolean;
  readonly isRestoredInLiveShell: (threadKey: string) => boolean;
  readonly isCurrentlyRemovable: (threadKey: string) => boolean;
  readonly getCams: (camsId: string) => Cams | undefined;
  readonly navigateTo: (threadRef: ScopedThreadRef, camsId: string | null) => Promise<void> | void;
  readonly removeThreadEverywhere: (threadKey: string, now: number) => void;
  readonly now?: () => number;
}): Promise<void> {
  const pendingKeys = new Set(
    input.removableKeys.filter((key) => !input.isRestoredInLiveShell(key)),
  );
  if (pendingKeys.size === 0) return;

  let currentRouteRef = input.routeThreadRef;
  if (input.openCamsId !== null) {
    const initialOpenCams = input.getCams(input.openCamsId);
    const maxHops = initialOpenCams ? listCams(initialOpenCams.root).length : 0;
    for (let hop = 0; hop < maxHops; hop++) {
      if (input.isCancelled()) return;
      for (const key of pendingKeys) {
        if (input.isRestoredInLiveShell(key)) {
          pendingKeys.delete(key);
        }
      }
      if (pendingKeys.size === 0) break;
      const openCams = input.getCams(input.openCamsId);
      if (!openCams) break;
      for (const cam of listCams(openCams.root)) {
        if (cam.threadRef === null) continue;
        const key = scopedThreadKey(cam.threadRef);
        if (input.isCurrentlyRemovable(key) && !input.isRestoredInLiveShell(key)) {
          pendingKeys.add(key);
        }
      }
      const nextRef = nextFocusedThreadAfterPrune({
        openCams,
        routeThreadKey: currentRouteRef !== null ? scopedThreadKey(currentRouteRef) : null,
        prunedThreadKeys: pendingKeys,
      });
      if (nextRef === null) break;

      // Navigate to the surviving cam first so CamsFrameProvider never strips ?cams mid-prune.
      await Promise.resolve(input.navigateTo(nextRef, input.openCamsId));
      if (input.isCancelled()) return;

      const nextKey = scopedThreadKey(nextRef);
      currentRouteRef = nextRef;
      if (input.isCurrentlyRemovable(nextKey) && !input.isRestoredInLiveShell(nextKey)) {
        pendingKeys.add(nextKey);
        continue;
      }
      break;
    }
  }

  if (input.isCancelled()) return;
  const timestamp = (input.now ?? Date.now)();
  for (const key of pendingKeys) {
    if (input.isRestoredInLiveShell(key)) continue;
    input.removeThreadEverywhere(key, timestamp);
  }

  if (
    !input.isCancelled() &&
    input.openCamsId !== null &&
    currentRouteRef !== null &&
    input.getCams(input.openCamsId) === undefined
  ) {
    await Promise.resolve(input.navigateTo(currentRouteRef, null));
  }
}

function ActiveCamsMaintenance() {
  const liveEnvironmentIds = useAtomValue(liveShellEnvironmentIdsAtom);
  const camsById = useCamsStore((state) => state.cams);
  const openCamsId = useOpenCamsId();
  const routeThreadRef = useThreadRouteRef();
  const navigate = useNavigate();
  const [removableKeys, setRemovableKeys] = useState<ReadonlySet<string>>(() => new Set());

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

  const handleRemovableChange = useStableCallback((threadKey: string, removable: boolean) => {
    setRemovableKeys((current) => {
      const has = current.has(threadKey);
      if (has === removable) return current;
      const next = new Set(current);
      if (removable) {
        next.add(threadKey);
      } else {
        next.delete(threadKey);
      }
      return next;
    });
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- coordinates batched thread pruning and surviving-cam navigation, cancelling stale work if removal evidence changes
  useEffect(() => {
    if (removableKeys.size === 0) return;

    let cancelled = false;
    const activeOpenCamsId = isCamsViewportSupported() ? openCamsId : null;
    void executeCoordinatedCamPrune({
      removableKeys: [...removableKeys],
      openCamsId: activeOpenCamsId,
      routeThreadRef,
      isCancelled: () => cancelled,
      isRestoredInLiveShell: isThreadRestoredInLiveShell,
      isCurrentlyRemovable: isThreadCurrentlyRemovable,
      getCams: (camsId) => useCamsStore.getState().cams[camsId],
      navigateTo: (targetRef, targetCamsId) =>
        Promise.resolve(
          navigate({ ...camThreadLink(targetRef, targetCamsId), replace: true }),
        ).then(() => undefined),
      removeThreadEverywhere: (threadKey, now) => {
        useCamsStore.getState().removeThreadEverywhere(threadKey, now);
      },
    }).catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [navigate, openCamsId, removableKeys, routeThreadRef]);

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
          onRemovableChange={handleRemovableChange}
        />
      ))}
    </>
  );
}

export function CamsMaintenance() {
  const hasCams = useCamsStore((state) => state.order.length > 0);
  return hasCams ? <ActiveCamsMaintenance /> : null;
}
