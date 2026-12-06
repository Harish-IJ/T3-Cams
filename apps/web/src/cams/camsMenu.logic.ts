import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";

import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import {
  type Cams,
  type CamsStatus,
  type CamsStoreState,
  combineCamsStatus,
  firstThreadOf,
} from "./camsStore";
import { findCamByThread, listCams } from "./camsTree";

export function camsCombinedStatus(
  cams: Cams,
  resolveStatus: (threadRef: ScopedThreadRef) => ThreadListStatus | null,
): CamsStatus {
  const statuses: Array<ThreadListStatus> = [];
  for (const cam of listCams(cams.root)) {
    if (cam.threadRef === null) continue;
    const status = resolveStatus(cam.threadRef);
    if (status !== null) {
      statuses.push(status);
    }
  }
  return combineCamsStatus(statuses);
}

export function workingShelfCams(
  state: Pick<CamsStoreState, "cams" | "order">,
  candidateThreadKeys: ReadonlySet<string>,
  resolveStatus: (threadRef: ScopedThreadRef) => ThreadListStatus | null,
): ReadonlyArray<Cams> {
  const result: Array<Cams> = [];
  for (const id of state.order) {
    const entry = state.cams[id];
    if (!entry) continue;
    const hasCandidate = listCams(entry.root).some(
      (cam) => cam.threadRef !== null && candidateThreadKeys.has(scopedThreadKey(cam.threadRef)),
    );
    if (!hasCandidate) continue;
    if (camsCombinedStatus(entry, resolveStatus) === "working") {
      result.push(entry);
    }
  }
  return result;
}

function anchorThreadOf(
  cams: Cams,
  skipAnchorThreadKeys: ReadonlySet<string> | undefined,
): ScopedThreadRef | null {
  const first = firstThreadOf(cams);
  if (first === null) return null;
  if (!skipAnchorThreadKeys || !skipAnchorThreadKeys.has(scopedThreadKey(first))) {
    return first;
  }
  for (const cam of listCams(cams.root)) {
    if (cam.threadRef !== null && !skipAnchorThreadKeys.has(scopedThreadKey(cam.threadRef))) {
      return cam.threadRef;
    }
  }
  return first;
}

export function camsSidebarRows(
  state: Pick<CamsStoreState, "cams" | "order">,
  sectionThreadKeys: ReadonlySet<string>,
  options?: {
    readonly excludeIds?: ReadonlySet<string>;
    readonly skipAnchorThreadKeys?: ReadonlySet<string>;
  },
): ReadonlyArray<Cams> {
  const result: Array<Cams> = [];
  for (const id of state.order) {
    if (options?.excludeIds?.has(id)) continue;
    const entry = state.cams[id];
    if (!entry) continue;
    const anchor = anchorThreadOf(entry, options?.skipAnchorThreadKeys);
    if (anchor !== null && sectionThreadKeys.has(scopedThreadKey(anchor))) {
      result.push(entry);
    }
  }
  return result;
}

export function camsCoveredThreadKeys(camsRows: ReadonlyArray<Cams>): ReadonlySet<string> {
  const keys = new Set<string>();
  for (const entry of camsRows) {
    for (const cam of listCams(entry.root)) {
      if (cam.threadRef !== null) {
        keys.add(scopedThreadKey(cam.threadRef));
      }
    }
  }
  return keys;
}

export function threadClickCamsId(input: {
  readonly openCams: Cams | null;
  readonly threadKey: string;
}): string | null {
  if (input.openCams !== null && findCamByThread(input.openCams.root, input.threadKey) !== null) {
    return input.openCams.id;
  }
  return null;
}

const EMPTY_SET: ReadonlySet<string> = new Set();
const EMPTY_MAP: ReadonlyMap<string, ReadonlyArray<Cams>> = new Map();

export interface SidebarCamsPartition {
  readonly allWorkingCams: ReadonlyArray<Cams>;
  readonly workingCams: ReadonlyArray<Cams>;
  readonly pinnedCams: ReadonlyArray<Cams>;
  readonly activeCams: ReadonlyArray<Cams>;
  readonly folderCamsByKey: ReadonlyMap<string, ReadonlyArray<Cams>>;
  readonly allSnoozedCams: ReadonlyArray<Cams>;
  readonly snoozedCams: ReadonlyArray<Cams>;
  readonly allSettledCams: ReadonlyArray<Cams>;
  readonly settledCams: ReadonlyArray<Cams>;
  readonly coveredThreadKeys: ReadonlySet<string>;
  readonly workingShelfCount: number;
  readonly snoozedShelfCount: number;
  readonly settledShelfCountDelta: number;
}

function threadKeysOf(sectionThreads: ReadonlyArray<EnvironmentThreadShell>): Set<string> {
  const keys = new Set<string>();
  for (const thread of sectionThreads) {
    keys.add(scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)));
  }
  return keys;
}

export function partitionSidebarCams(input: {
  readonly enabled: boolean;
  readonly state: Pick<CamsStoreState, "cams" | "order">;
  readonly workingShelfEnabled: boolean;
  readonly workingShelfExpanded: boolean;
  readonly snoozedShelfExpanded: boolean;
  readonly settledShelfExpanded: boolean;
  readonly pinnedThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly activeThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly workingThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly snoozedThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly renderedSettledThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly pinnedKeys: ReadonlyArray<string>;
  readonly activeKeys: ReadonlyArray<string>;
  readonly snoozedThreadKeys: ReadonlySet<string>;
  readonly settledThreadKeys: ReadonlySet<string>;
  readonly projectFolders: ReadonlyArray<{
    readonly group: { readonly projectKey: string };
    readonly collapsed: boolean;
    readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  }> | null;
  readonly resolveStatus: (threadRef: ScopedThreadRef) => ThreadListStatus | null;
}): SidebarCamsPartition {
  if (!input.enabled || input.state.order.length === 0) {
    return {
      allWorkingCams: [],
      workingCams: [],
      pinnedCams: [],
      activeCams: [],
      folderCamsByKey: EMPTY_MAP,
      allSnoozedCams: [],
      snoozedCams: [],
      allSettledCams: [],
      settledCams: [],
      coveredThreadKeys: EMPTY_SET,
      workingShelfCount: input.workingThreads.length,
      snoozedShelfCount: input.snoozedThreads.length,
      settledShelfCountDelta: 0,
    };
  }

  const workingThreadKeys = input.workingShelfEnabled
    ? threadKeysOf(input.workingThreads)
    : undefined;
  const liveSkipAnchorKeys =
    (workingThreadKeys?.size ?? 0) > 0 ||
    input.snoozedThreadKeys.size > 0 ||
    input.settledThreadKeys.size > 0
      ? new Set([
          ...(workingThreadKeys ?? []),
          ...input.snoozedThreadKeys,
          ...input.settledThreadKeys,
        ])
      : undefined;

  const allWorkingCams = input.workingShelfEnabled
    ? workingShelfCams(
        input.state,
        threadKeysOf([...input.pinnedThreads, ...input.activeThreads, ...input.workingThreads]),
        input.resolveStatus,
      )
    : [];

  const workingCamsIds =
    allWorkingCams.length > 0 ? new Set(allWorkingCams.map((entry) => entry.id)) : undefined;

  const pinnedKeySet = new Set(input.pinnedKeys);
  const pinnedCams: Array<Cams> = [];
  if (input.pinnedThreads.length > 0) {
    for (const id of input.state.order) {
      if (workingCamsIds?.has(id)) continue;
      const entry = input.state.cams[id];
      if (!entry) continue;
      const hasPinned = listCams(entry.root).some(
        (cam) => cam.threadRef !== null && pinnedKeySet.has(scopedThreadKey(cam.threadRef)),
      );
      if (hasPinned) {
        pinnedCams.push(entry);
      }
    }
  }

  const excludedFromActive =
    allWorkingCams.length + pinnedCams.length > 0
      ? new Set([
          ...allWorkingCams.map((entry) => entry.id),
          ...pinnedCams.map((entry) => entry.id),
        ])
      : undefined;

  const activeSectionOptions =
    excludedFromActive !== undefined || liveSkipAnchorKeys !== undefined
      ? {
          ...(excludedFromActive !== undefined ? { excludeIds: excludedFromActive } : {}),
          ...(liveSkipAnchorKeys !== undefined ? { skipAnchorThreadKeys: liveSkipAnchorKeys } : {}),
        }
      : undefined;

  const activeCams =
    input.projectFolders === null && input.activeThreads.length > 0
      ? camsSidebarRows(input.state, new Set(input.activeKeys), activeSectionOptions)
      : [];

  const folderCamsByKey = new Map<string, ReadonlyArray<Cams>>();
  const renderedFolderCams: Array<Cams> = [];
  if (input.projectFolders !== null) {
    const expandedFolderThreadKeys = new Set<string>();
    for (const folder of input.projectFolders) {
      if (folder.collapsed || folder.threads.length === 0) continue;
      for (const thread of folder.threads) {
        expandedFolderThreadKeys.add(
          scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
        );
      }
    }
    const claimedFolderCams = new Set<string>(excludedFromActive ?? []);
    for (const folder of input.projectFolders) {
      if (folder.collapsed || folder.threads.length === 0) continue;
      const folderKeys = threadKeysOf(folder.threads);
      const rows: Array<Cams> = [];
      for (const id of input.state.order) {
        if (claimedFolderCams.has(id)) continue;
        const entry = input.state.cams[id];
        if (!entry) continue;
        const anchor = anchorThreadOf(entry, liveSkipAnchorKeys);
        const anchorKey = anchor !== null ? scopedThreadKey(anchor) : null;
        // Only fall back to non-anchor leaf threads when the anchor's own folder is not expanded.
        const anchorInExpandedFolder =
          anchorKey !== null && expandedFolderThreadKeys.has(anchorKey);
        const matchesFolder =
          (anchorKey !== null && folderKeys.has(anchorKey)) ||
          (!anchorInExpandedFolder &&
            listCams(entry.root).some(
              (cam) => cam.threadRef !== null && folderKeys.has(scopedThreadKey(cam.threadRef)),
            ));
        if (matchesFolder) {
          claimedFolderCams.add(id);
          rows.push(entry);
          renderedFolderCams.push(entry);
        }
      }
      if (rows.length > 0) {
        folderCamsByKey.set(folder.group.projectKey, rows);
      }
    }
  }

  const workingCams = input.workingShelfExpanded ? allWorkingCams : [];
  const liveCamsIds =
    allWorkingCams.length + pinnedCams.length + activeCams.length + renderedFolderCams.length > 0
      ? new Set([
          ...allWorkingCams.map((entry) => entry.id),
          ...pinnedCams.map((entry) => entry.id),
          ...activeCams.map((entry) => entry.id),
          ...renderedFolderCams.map((entry) => entry.id),
        ])
      : undefined;

  const allSnoozedCams =
    input.snoozedThreads.length > 0
      ? camsSidebarRows(input.state, input.snoozedThreadKeys, {
          ...(liveCamsIds !== undefined ? { excludeIds: liveCamsIds } : {}),
          ...(input.settledThreadKeys.size > 0
            ? { skipAnchorThreadKeys: input.settledThreadKeys }
            : {}),
        })
      : [];
  const snoozedCams = input.snoozedShelfExpanded ? allSnoozedCams : [];

  const settledExcludeIds =
    (liveCamsIds?.size ?? 0) + allSnoozedCams.length > 0
      ? new Set([...(liveCamsIds ?? []), ...allSnoozedCams.map((entry) => entry.id)])
      : undefined;
  const allSettledCams =
    input.settledThreadKeys.size > 0
      ? camsSidebarRows(
          input.state,
          input.settledThreadKeys,
          settledExcludeIds !== undefined ? { excludeIds: settledExcludeIds } : undefined,
        )
      : [];
  const renderedSettledKeys = threadKeysOf(input.renderedSettledThreads);
  const settledCams =
    input.settledShelfExpanded && renderedSettledKeys.size > 0
      ? camsSidebarRows(
          input.state,
          renderedSettledKeys,
          settledExcludeIds !== undefined ? { excludeIds: settledExcludeIds } : undefined,
        )
      : [];

  // Count ownership covers all shelf groups (even while collapsed), while rendered coverage only
  // hides standalone rows that are actually replaced by a rendered Cams row in the list.
  const countCoveredThreadKeys = camsCoveredThreadKeys([
    ...pinnedCams,
    ...activeCams,
    ...renderedFolderCams,
    ...allWorkingCams,
    ...allSnoozedCams,
    ...allSettledCams,
  ]);
  const coveredThreadKeys = camsCoveredThreadKeys([
    ...pinnedCams,
    ...activeCams,
    ...renderedFolderCams,
    ...workingCams,
    ...snoozedCams,
    ...settledCams,
  ]);

  const countStandalone = (threads: ReadonlyArray<EnvironmentThreadShell>): number => {
    let count = 0;
    for (const thread of threads) {
      if (
        !countCoveredThreadKeys.has(
          scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
        )
      ) {
        count += 1;
      }
    }
    return count;
  };

  const standaloneWorkingCount = countStandalone(input.workingThreads);
  const standaloneSnoozedCount = countStandalone(input.snoozedThreads);
  let coveredSettledCount = 0;
  for (const key of input.settledThreadKeys) {
    if (countCoveredThreadKeys.has(key)) coveredSettledCount += 1;
  }

  return {
    allWorkingCams,
    workingCams,
    pinnedCams,
    activeCams,
    folderCamsByKey,
    allSnoozedCams,
    snoozedCams,
    allSettledCams,
    settledCams,
    coveredThreadKeys,
    workingShelfCount: standaloneWorkingCount + allWorkingCams.length,
    snoozedShelfCount: standaloneSnoozedCount + allSnoozedCams.length,
    settledShelfCountDelta: allSettledCams.length - coveredSettledCount,
  };
}
