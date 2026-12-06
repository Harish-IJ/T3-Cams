import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { ScopedThreadRef } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { msg } from "gt-react";
import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";

import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import { toastManager } from "../components/ui/toast";
import { m } from "../i18n/messages";
import { resolveStorage } from "../lib/storage";
import { randomUUID } from "../lib/utils";
import { type CamColor, isCamColor, pickRandomCamColor } from "./camColors";
import {
  type CamDropPosition,
  type CamDropSide,
  type CamLeaf,
  type CamNode,
  type CamSplit,
  type SplitSide,
  closeCam as closeCamInTree,
  findCamByThread,
  listCams,
  moveCam as moveCamInTree,
  moveCamToEdge as moveCamToEdgeInTree,
  newCamLeaf,
  normalizeNode,
  setSplitSizes as setSplitSizesInTree,
  splitCam,
  updateCam,
} from "./camsTree";

export const CAMS_SOFT_LIMIT = 9;
export const CAMS_SINGLE_DISSOLVE_MS = 30 * 60_000;

export interface Cams {
  readonly id: string;
  readonly name: string;
  readonly root: CamNode;
  readonly lastFocusedCamId: string;
  readonly maximizedCamId: string | null;
  readonly createdAt: number;
  readonly singleSince: number | null;
  readonly expanded: boolean;
}

export type CamsStatus = "needs-you" | "working" | "settled";

export interface CamsStoreState {
  cams: Record<string, Cams>;
  order: ReadonlyArray<string>;
  createCams(
    threadRef: ScopedThreadRef,
    name: string | null | undefined,
    now: number,
  ): { camsId: string; camId: string };
  addCam(
    camsId: string,
    input: {
      threadRef: ScopedThreadRef | null;
      nextTo: string;
      side: SplitSide;
      color?: CamColor;
    },
    now: number,
  ): { camId: string; existed: boolean };
  setCamThread(camsId: string, camId: string, threadRef: ScopedThreadRef): void;
  closeCam(camsId: string, camId: string, now: number): { deleted: boolean };
  focusCam(camsId: string, camId: string): void;
  setCamColor(camsId: string, camId: string, color: CamColor): void;
  toggleCamMaximized(camsId: string, camId: string): void;
  moveCam(
    camsId: string,
    sourceCamId: string,
    targetCamId: string,
    position: CamDropPosition,
  ): void;
  moveCamToEdge(camsId: string, sourceCamId: string, side: CamDropSide): void;
  setSplitSizes(camsId: string, splitId: string, sizes: ReadonlyArray<number>): void;
  renameCams(camsId: string, name: string): void;
  setExpanded(camsId: string, expanded: boolean): void;
  deleteCams(camsId: string): void;
  restoreCams(entry: Cams, index?: number, now?: number): void;
  removeThreadEverywhere(threadKey: string, now: number): void;
  dissolveStale(now: number, activeCamsId?: string | null): ReadonlyArray<string>;
}

type PersistedCamsState = Pick<CamsStoreState, "cams" | "order">;

const isThreadRef = Schema.is(ScopedThreadRef);

function sanitizeCamNode(
  value: unknown,
  seenCamIds: Set<string>,
  seenThreadKeys: Set<string>,
): CamNode | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Record<string, unknown>;

  if (candidate.kind === "cam") {
    if (
      typeof candidate.id !== "string" ||
      candidate.id.length === 0 ||
      seenCamIds.has(candidate.id) ||
      (candidate.threadRef !== null && !isThreadRef(candidate.threadRef))
    ) {
      return null;
    }
    if (candidate.threadRef !== null) {
      const key = scopedThreadKey(candidate.threadRef);
      if (seenThreadKeys.has(key)) {
        return null;
      }
      seenThreadKeys.add(key);
    }
    seenCamIds.add(candidate.id);
    const leaf: CamLeaf = {
      kind: "cam",
      id: candidate.id,
      threadRef: candidate.threadRef,
      color: isCamColor(candidate.color) ? candidate.color : pickRandomCamColor(),
    };
    return leaf;
  }

  if (candidate.kind === "split") {
    if (
      typeof candidate.id !== "string" ||
      candidate.id.length === 0 ||
      (candidate.direction !== "row" && candidate.direction !== "column") ||
      !Array.isArray(candidate.children) ||
      candidate.children.length < 2 ||
      !Array.isArray(candidate.sizes) ||
      candidate.sizes.length !== candidate.children.length ||
      !candidate.sizes.every(
        (size) => typeof size === "number" && Number.isFinite(size) && size > 0,
      )
    ) {
      return null;
    }
    const children: Array<CamNode> = [];
    for (const child of candidate.children) {
      const sanitized = sanitizeCamNode(child, seenCamIds, seenThreadKeys);
      if (sanitized === null) return null;
      children.push(sanitized);
    }
    const split: CamSplit = {
      kind: "split",
      id: candidate.id,
      direction: candidate.direction,
      children,
      sizes: [...candidate.sizes],
    };
    return split;
  }

  return null;
}

function sanitizeCams(key: string, value: unknown): Cams | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Record<string, unknown>;
  if (
    typeof candidate.id !== "string" ||
    candidate.id.length === 0 ||
    candidate.id !== key ||
    typeof candidate.name !== "string" ||
    typeof candidate.lastFocusedCamId !== "string" ||
    typeof candidate.createdAt !== "number" ||
    !Number.isFinite(candidate.createdAt) ||
    (candidate.singleSince !== null &&
      (typeof candidate.singleSince !== "number" || !Number.isFinite(candidate.singleSince))) ||
    typeof candidate.expanded !== "boolean"
  ) {
    return null;
  }

  const rawRoot = sanitizeCamNode(candidate.root, new Set(), new Set());
  if (rawRoot === null) return null;
  const root = normalizeNode(rawRoot);

  const cams = listCams(root);
  const firstThreaded = cams.find((cam) => cam.threadRef !== null);
  if (!firstThreaded) return null;

  const focusedCam = cams.find(
    (cam) => cam.id === candidate.lastFocusedCamId && cam.threadRef !== null,
  );
  const maximizedCamId =
    cams.length > 1 &&
    typeof candidate.maximizedCamId === "string" &&
    cams.some((cam) => cam.id === candidate.maximizedCamId && cam.threadRef !== null)
      ? candidate.maximizedCamId
      : null;

  return {
    id: candidate.id,
    name: candidate.name.trim() || candidate.name,
    root,
    lastFocusedCamId: focusedCam ? focusedCam.id : firstThreaded.id,
    maximizedCamId,
    createdAt: candidate.createdAt,
    singleSince: cams.length === 1 ? (candidate.singleSince ?? candidate.createdAt) : null,
    expanded: candidate.expanded,
  };
}

function migrateCamsState(persisted: unknown): PersistedCamsState {
  if (!persisted || typeof persisted !== "object") {
    return { cams: {}, order: [] };
  }
  const record = persisted as Record<string, unknown>;
  const rawCams = record.cams;
  if (!rawCams || typeof rawCams !== "object" || Array.isArray(rawCams)) {
    return { cams: {}, order: [] };
  }

  const cams: Record<string, Cams> = {};
  for (const [key, value] of Object.entries(rawCams as Record<string, unknown>)) {
    const sanitized = sanitizeCams(key, value);
    if (sanitized !== null) {
      cams[key] = sanitized;
    }
  }

  const seen = new Set<string>();
  const order: Array<string> = [];
  if (Array.isArray(record.order)) {
    for (const id of record.order) {
      if (typeof id === "string" && Object.hasOwn(cams, id) && !seen.has(id)) {
        seen.add(id);
        order.push(id);
      }
    }
  }
  for (const id of Object.keys(cams)) {
    if (!seen.has(id)) {
      seen.add(id);
      order.push(id);
    }
  }

  return { cams, order };
}

export function firstThreadOf(cams: Cams): ScopedThreadRef | null {
  for (const cam of listCams(cams.root)) {
    if (cam.threadRef !== null) {
      return cam.threadRef;
    }
  }
  return null;
}

export function camsForThread(
  state: Pick<CamsStoreState, "cams" | "order">,
  threadKey: string,
): ReadonlyArray<Cams> {
  const result: Array<Cams> = [];
  for (const id of state.order) {
    const entry = state.cams[id];
    if (entry && findCamByThread(entry.root, threadKey) !== null) {
      result.push(entry);
    }
  }
  return result;
}

export function combineCamsStatus(statuses: ReadonlyArray<ThreadListStatus>): CamsStatus {
  let hasWorking = false;
  for (const status of statuses) {
    if (status === "approval" || status === "input" || status === "request") {
      return "needs-you";
    }
    if (status === "preparing" || status === "working" || status === "waiting") {
      hasWorking = true;
    }
  }
  return hasWorking ? "working" : "settled";
}

function closeCamInEntry(current: Cams, camId: string, now: number): Cams | null {
  const nextRoot = closeCamInTree(current.root, camId);
  if (nextRoot === null) return null;
  if (nextRoot === current.root) return current;

  const remaining = listCams(nextRoot);
  const firstThreaded = remaining.find((cam) => cam.threadRef !== null);
  if (!firstThreaded) return null;

  const lastFocusedCamId =
    current.lastFocusedCamId === camId ? firstThreaded.id : current.lastFocusedCamId;
  const maximizedCamId =
    remaining.length <= 1 || current.maximizedCamId === camId ? null : current.maximizedCamId;
  const singleSince = remaining.length === 1 ? now : null;

  return {
    ...current,
    root: nextRoot,
    lastFocusedCamId,
    maximizedCamId,
    singleSince,
  };
}

function nextDefaultCamsName(existing: Record<string, Cams>): string {
  const used = new Set(Object.values(existing).map((entry) => entry.name.trim()));
  let index = 1;
  while (used.has(`Cams ${index}`)) {
    index += 1;
  }
  // oxlint-disable-next-line t3code/no-untranslated-copy -- persisted default Cams group name
  return `Cams ${index}`;
}

function removeCamsEntry(
  state: Pick<CamsStoreState, "cams" | "order">,
  camsId: string,
): PersistedCamsState {
  if (!Object.hasOwn(state.cams, camsId)) {
    return { cams: state.cams, order: state.order };
  }
  const { [camsId]: _, ...rest } = state.cams;
  return {
    cams: rest,
    order: state.order.filter((id) => id !== camsId),
  };
}

let warnedStorageWriteFailure = false;

export function __resetCamsStorageWarningForTests() {
  warnedStorageWriteFailure = false;
}

export function createSafeCamsStorage(inner: StateStorage): StateStorage {
  const notifyFailure = () => {
    if (warnedStorageWriteFailure) return;
    warnedStorageWriteFailure = true;
    toastManager.add({
      type: "warning",
      title: m(msg("Could not save Cams layout")),
      description: m(msg("Browser storage is full. Changes remain active until reload.")),
    });
  };
  return {
    getItem: (name) => {
      try {
        return inner.getItem(name);
      } catch {
        return null;
      }
    },
    setItem: (name, value) => {
      try {
        inner.setItem(name, value);
      } catch {
        notifyFailure();
      }
    },
    removeItem: (name) => {
      try {
        inner.removeItem(name);
      } catch {
        notifyFailure();
      }
    },
  };
}

export const useCamsStore = create<CamsStoreState>()(
  persist(
    (set) => ({
      cams: {},
      order: [],

      createCams: (threadRef, name, now) => {
        const camsId = randomUUID();
        const leaf = newCamLeaf(threadRef, pickRandomCamColor());
        set((state) => {
          const resolvedName = name?.trim() || nextDefaultCamsName(state.cams);
          const next: Cams = {
            id: camsId,
            name: resolvedName,
            root: leaf,
            lastFocusedCamId: leaf.id,
            maximizedCamId: null,
            createdAt: now,
            singleSince: now,
            expanded: true,
          };
          return {
            cams: { ...state.cams, [camsId]: next },
            order: [...state.order, camsId],
          };
        });
        return { camsId, camId: leaf.id };
      },

      addCam: (camsId, input, now) => {
        let result = { camId: "", existed: false };
        set((state) => {
          const current = state.cams[camsId];
          if (!current) return state;

          if (input.threadRef !== null) {
            const existing = findCamByThread(current.root, scopedThreadKey(input.threadRef));
            if (existing !== null) {
              result = { camId: existing.id, existed: true };
              if (current.lastFocusedCamId === existing.id && current.maximizedCamId === null) {
                return state;
              }
              return {
                cams: {
                  ...state.cams,
                  [camsId]: {
                    ...current,
                    lastFocusedCamId: existing.id,
                    maximizedCamId: null,
                  },
                },
              };
            }
          }

          const color =
            input.color ?? pickRandomCamColor(listCams(current.root).map((cam) => cam.color));
          const leaf = newCamLeaf(input.threadRef, color);
          const nextRoot = splitCam(current.root, input.nextTo, input.side, leaf);
          const nextCams = listCams(nextRoot);
          if (!nextCams.some((cam) => cam.id === leaf.id)) {
            return state;
          }

          result = { camId: leaf.id, existed: false };
          return {
            cams: {
              ...state.cams,
              [camsId]: {
                ...current,
                root: nextRoot,
                lastFocusedCamId: input.threadRef !== null ? leaf.id : current.lastFocusedCamId,
                maximizedCamId: null,
                singleSince: nextCams.length > 1 ? null : (current.singleSince ?? now),
              },
            },
          };
        });
        return result;
      },

      setCamThread: (camsId, camId, threadRef) => {
        set((state) => {
          const current = state.cams[camsId];
          if (!current) return state;

          const existing = findCamByThread(current.root, scopedThreadKey(threadRef));
          if (existing !== null) {
            const shouldClearMax =
              current.maximizedCamId !== null && current.maximizedCamId !== existing.id;
            if (current.lastFocusedCamId === existing.id && !shouldClearMax) return state;
            return {
              cams: {
                ...state.cams,
                [camsId]: {
                  ...current,
                  lastFocusedCamId: existing.id,
                  ...(shouldClearMax ? { maximizedCamId: null } : {}),
                },
              },
            };
          }

          const nextRoot = updateCam(current.root, camId, { threadRef });
          if (nextRoot === current.root) {
            return state;
          }

          return {
            cams: {
              ...state.cams,
              [camsId]: {
                ...current,
                root: nextRoot,
                lastFocusedCamId: camId,
                maximizedCamId:
                  current.maximizedCamId !== null && current.maximizedCamId !== camId
                    ? null
                    : current.maximizedCamId,
              },
            },
          };
        });
      },

      closeCam: (camsId, camId, now) => {
        let deleted = false;
        set((state) => {
          const current = state.cams[camsId];
          if (!current) return state;

          const nextEntry = closeCamInEntry(current, camId, now);
          if (nextEntry === null) {
            deleted = true;
            return removeCamsEntry(state, camsId);
          }
          if (nextEntry === current) return state;

          return {
            cams: { ...state.cams, [camsId]: nextEntry },
          };
        });
        return { deleted };
      },

      focusCam: (camsId, camId) => {
        set((state) => {
          const current = state.cams[camsId];
          if (!current) return state;
          const shouldClearMaximized =
            current.maximizedCamId !== null && current.maximizedCamId !== camId;
          if (current.lastFocusedCamId === camId && !shouldClearMaximized) return state;
          const target = listCams(current.root).find((cam) => cam.id === camId);
          if (!target || target.threadRef === null) return state;
          return {
            cams: {
              ...state.cams,
              [camsId]: {
                ...current,
                lastFocusedCamId: camId,
                ...(shouldClearMaximized ? { maximizedCamId: null } : {}),
              },
            },
          };
        });
      },

      setCamColor: (camsId, camId, color) => {
        set((state) => {
          const current = state.cams[camsId];
          if (!current) return state;
          const nextRoot = updateCam(current.root, camId, { color });
          if (nextRoot === current.root) return state;
          return {
            cams: {
              ...state.cams,
              [camsId]: { ...current, root: nextRoot },
            },
          };
        });
      },

      toggleCamMaximized: (camsId, camId) => {
        set((state) => {
          const current = state.cams[camsId];
          if (!current) return state;
          const cams = listCams(current.root);
          const target = cams.find((cam) => cam.id === camId);
          if (!target) return state;
          if (current.maximizedCamId === camId) {
            return {
              cams: {
                ...state.cams,
                [camsId]: { ...current, maximizedCamId: null },
              },
            };
          }
          if (cams.length <= 1 || target.threadRef === null) {
            return state;
          }
          return {
            cams: {
              ...state.cams,
              [camsId]: {
                ...current,
                maximizedCamId: camId,
                lastFocusedCamId: camId,
              },
            },
          };
        });
      },

      moveCam: (camsId, sourceCamId, targetCamId, position) => {
        set((state) => {
          const current = state.cams[camsId];
          if (!current) return state;
          const nextRoot = moveCamInTree(current.root, sourceCamId, targetCamId, position);
          if (nextRoot === current.root) return state;
          return {
            cams: {
              ...state.cams,
              [camsId]: { ...current, root: nextRoot, maximizedCamId: null },
            },
          };
        });
      },

      moveCamToEdge: (camsId, sourceCamId, side) => {
        set((state) => {
          const current = state.cams[camsId];
          if (!current) return state;
          const nextRoot = moveCamToEdgeInTree(current.root, sourceCamId, side);
          if (nextRoot === current.root) return state;
          return {
            cams: {
              ...state.cams,
              [camsId]: { ...current, root: nextRoot, maximizedCamId: null },
            },
          };
        });
      },

      setSplitSizes: (camsId, splitId, sizes) => {
        set((state) => {
          const current = state.cams[camsId];
          if (!current) return state;
          const nextRoot = setSplitSizesInTree(current.root, splitId, sizes);
          if (nextRoot === current.root) return state;
          return {
            cams: {
              ...state.cams,
              [camsId]: { ...current, root: nextRoot },
            },
          };
        });
      },

      renameCams: (camsId, name) => {
        const trimmed = name.trim();
        if (trimmed.length === 0) return;
        set((state) => {
          const current = state.cams[camsId];
          if (!current || current.name === trimmed) return state;
          return {
            cams: {
              ...state.cams,
              [camsId]: { ...current, name: trimmed },
            },
          };
        });
      },

      setExpanded: (camsId, expanded) => {
        set((state) => {
          const current = state.cams[camsId];
          if (!current || current.expanded === expanded) return state;
          return {
            cams: {
              ...state.cams,
              [camsId]: { ...current, expanded },
            },
          };
        });
      },

      deleteCams: (camsId) => {
        set((state) => removeCamsEntry(state, camsId));
      },

      restoreCams: (entry, index, now = Date.now()) => {
        set((state) => {
          if (Object.hasOwn(state.cams, entry.id)) return state;
          const isSingleton = listCams(entry.root).length <= 1;
          const restored: Cams =
            isSingleton && entry.singleSince !== null ? { ...entry, singleSince: now } : entry;
          const nextOrder = [...state.order];
          const insertAt =
            index !== undefined ? Math.max(0, Math.min(index, nextOrder.length)) : nextOrder.length;
          nextOrder.splice(insertAt, 0, restored.id);
          return {
            cams: { ...state.cams, [restored.id]: restored },
            order: nextOrder,
          };
        });
      },

      removeThreadEverywhere: (threadKey, now) => {
        set((state) => {
          let changed = false;
          const nextCams: Record<string, Cams> = {};
          const nextOrder: Array<string> = [];

          for (const id of state.order) {
            const entry = state.cams[id];
            if (!entry) continue;

            let updated: Cams | null = entry;
            while (updated !== null) {
              const match = findCamByThread(updated.root, threadKey);
              if (match === null) break;
              changed = true;
              updated = closeCamInEntry(updated, match.id, now);
            }

            if (updated !== null) {
              nextCams[id] = updated;
              nextOrder.push(id);
            }
          }

          return changed ? { cams: nextCams, order: nextOrder } : state;
        });
      },

      dissolveStale: (now, activeCamsId = null) => {
        const removed: Array<string> = [];
        set((current) => {
          for (const id of current.order) {
            if (id === activeCamsId) continue;
            const entry = current.cams[id];
            if (
              entry &&
              listCams(entry.root).length === 1 &&
              entry.singleSince !== null &&
              now - entry.singleSince >= CAMS_SINGLE_DISSOLVE_MS
            ) {
              removed.push(id);
            }
          }
          if (removed.length === 0) return current;
          const removedSet = new Set(removed);
          const nextCams: Record<string, Cams> = {};
          for (const [id, entry] of Object.entries(current.cams)) {
            if (!removedSet.has(id)) {
              nextCams[id] = entry;
            }
          }
          return {
            cams: nextCams,
            order: current.order.filter((id) => !removedSet.has(id)),
          };
        });
        return removed;
      },
    }),
    {
      name: "t3code:cams:v1",
      version: 3,
      storage: createJSONStorage(() =>
        createSafeCamsStorage(
          resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined),
        ),
      ),
      partialize: ({ cams, order }) => ({ cams, order }),
      migrate: migrateCamsState,
      merge: (persisted, current) => ({
        ...current,
        ...migrateCamsState(persisted),
      }),
    },
  ),
);
