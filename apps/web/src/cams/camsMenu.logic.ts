import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";

import type { SidebarThreadStatus } from "../components/Sidebar.logic";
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
  resolveStatus: (threadRef: ScopedThreadRef) => SidebarThreadStatus | null,
): CamsStatus {
  const statuses: Array<SidebarThreadStatus> = [];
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
  resolveStatus: (threadRef: ScopedThreadRef) => SidebarThreadStatus | null,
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
  readonly explicitCamsId?: string | undefined;
}): string | null {
  if (input.explicitCamsId) {
    return input.explicitCamsId;
  }
  if (input.openCams !== null && findCamByThread(input.openCams.root, input.threadKey) !== null) {
    return input.openCams.id;
  }
  return null;
}
