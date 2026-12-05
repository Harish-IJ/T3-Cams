import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { ScopedThreadRef } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import type { SidebarThreadStatus } from "../components/Sidebar.logic";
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
  removeThreadEverywhere(threadKey: string, now: number): void;
  dissolveStale(now: number): ReadonlyArray<string>;
}

type PersistedCamsState = Pick<CamsStoreState, "cams" | "order">;

const isThreadRef = Schema.is(ScopedThreadRef);

function sanitizeCamNode(value: unknown): CamNode | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Record<string, unknown>;

  if (candidate.kind === "cam") {
    if (
      typeof candidate.id !== "string" ||
      candidate.id.length === 0 ||
      (candidate.threadRef !== null && !isThreadRef(candidate.threadRef))
    ) {
      return null;
    }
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
      const sanitized = sanitizeCamNode(child);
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

  const root = sanitizeCamNode(candidate.root);
  if (root === null) return null;

  const cams = listCams(root);
  const firstThreaded = cams.find((cam) => cam.threadRef !== null);
  if (!firstThreaded) return null;

  const hasFocused = cams.some((cam) => cam.id === candidate.lastFocusedCamId);
  const maximizedCamId =
    typeof candidate.maximizedCamId === "string" &&
    cams.some((cam) => cam.id === candidate.maximizedCamId)
      ? candidate.maximizedCamId
      : null;

  return {
    id: candidate.id,
    name: candidate.name,
    root,
    lastFocusedCamId: hasFocused ? candidate.lastFocusedCamId : firstThreaded.id,
    maximizedCamId,
    createdAt: candidate.createdAt,
    singleSince: candidate.singleSince,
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

export function combineCamsStatus(statuses: ReadonlyArray<SidebarThreadStatus>): CamsStatus {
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

  const remaining = listCams(nextRoot);
  const firstThreaded = remaining.find((cam) => cam.threadRef !== null);
  if (!firstThreaded) return null;

  const lastFocusedCamId =
    current.lastFocusedCamId === camId ? firstThreaded.id : current.lastFocusedCamId;
  const maximizedCamId = current.maximizedCamId === camId ? null : current.maximizedCamId;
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

export const useCamsStore = create<CamsStoreState>()(
  persist(
    (set, get) => ({
      cams: {},
      order: [],

      createCams: (threadRef, name, now) => {
        const camsId = randomUUID();
        const leaf = newCamLeaf(threadRef, pickRandomCamColor());
        const resolvedName = name?.trim() || nextDefaultCamsName(get().cams);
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
        set((state) => ({
          cams: { ...state.cams, [camsId]: next },
          order: [...state.order, camsId],
        }));
        return { camsId, camId: leaf.id };
      },

      addCam: (camsId, input, now) => {
        const current = get().cams[camsId];
        if (!current) {
          return { camId: "", existed: false };
        }

        if (input.threadRef !== null) {
          const existing = findCamByThread(current.root, scopedThreadKey(input.threadRef));
          if (existing !== null) {
            if (current.lastFocusedCamId !== existing.id || current.maximizedCamId !== null) {
              set((state) => {
                const latest = state.cams[camsId];
                if (!latest) return state;
                return {
                  cams: {
                    ...state.cams,
                    [camsId]: {
                      ...latest,
                      lastFocusedCamId: existing.id,
                      maximizedCamId: null,
                    },
                  },
                };
              });
            }
            return { camId: existing.id, existed: true };
          }
        }

        const color =
          input.color ?? pickRandomCamColor(listCams(current.root).map((cam) => cam.color));
        const leaf = newCamLeaf(input.threadRef, color);
        const nextRoot = splitCam(current.root, input.nextTo, input.side, leaf);
        const nextCams = listCams(nextRoot);
        if (!nextCams.some((cam) => cam.id === leaf.id)) {
          return { camId: "", existed: false };
        }

        const nextEntry: Cams = {
          ...current,
          root: nextRoot,
          lastFocusedCamId: input.threadRef !== null ? leaf.id : current.lastFocusedCamId,
          maximizedCamId: null,
          singleSince: nextCams.length > 1 ? null : (current.singleSince ?? now),
        };
        set((state) => ({
          cams: { ...state.cams, [camsId]: nextEntry },
        }));
        return { camId: leaf.id, existed: false };
      },

      setCamThread: (camsId, camId, threadRef) => {
        set((state) => {
          const current = state.cams[camsId];
          if (!current) return state;

          const existing = findCamByThread(current.root, scopedThreadKey(threadRef));
          if (existing !== null) {
            if (current.lastFocusedCamId === existing.id) return state;
            return {
              cams: {
                ...state.cams,
                [camsId]: { ...current, lastFocusedCamId: existing.id },
              },
            };
          }

          if (!listCams(current.root).some((cam) => cam.id === camId)) {
            return state;
          }

          return {
            cams: {
              ...state.cams,
              [camsId]: {
                ...current,
                root: updateCam(current.root, camId, { threadRef }),
                lastFocusedCamId: camId,
              },
            },
          };
        });
      },

      closeCam: (camsId, camId, now) => {
        const current = get().cams[camsId];
        if (!current) {
          return { deleted: false };
        }

        const nextEntry = closeCamInEntry(current, camId, now);
        if (nextEntry === null) {
          set((state) => removeCamsEntry(state, camsId));
          return { deleted: true };
        }

        set((state) => ({
          cams: { ...state.cams, [camsId]: nextEntry },
        }));
        return { deleted: false };
      },

      focusCam: (camsId, camId) => {
        set((state) => {
          const current = state.cams[camsId];
          if (!current) return state;
          const shouldClearMaximized =
            current.maximizedCamId !== null && current.maximizedCamId !== camId;
          if (current.lastFocusedCamId === camId && !shouldClearMaximized) return state;
          if (!listCams(current.root).some((cam) => cam.id === camId)) return state;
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
          return {
            cams: {
              ...state.cams,
              [camsId]: { ...current, root: updateCam(current.root, camId, { color }) },
            },
          };
        });
      },

      toggleCamMaximized: (camsId, camId) => {
        set((state) => {
          const current = state.cams[camsId];
          if (!current) return state;
          const target = listCams(current.root).find((cam) => cam.id === camId);
          if (!target) return state;
          if (current.maximizedCamId === camId) {
            return {
              cams: {
                ...state.cams,
                [camsId]: { ...current, maximizedCamId: null },
              },
            };
          }
          return {
            cams: {
              ...state.cams,
              [camsId]: {
                ...current,
                maximizedCamId: camId,
                lastFocusedCamId: target.threadRef !== null ? camId : current.lastFocusedCamId,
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
          return {
            cams: {
              ...state.cams,
              [camsId]: { ...current, root: setSplitSizesInTree(current.root, splitId, sizes) },
            },
          };
        });
      },

      renameCams: (camsId, name) => {
        set((state) => {
          const current = state.cams[camsId];
          if (!current || current.name === name) return state;
          return {
            cams: {
              ...state.cams,
              [camsId]: { ...current, name },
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

      dissolveStale: (now) => {
        const state = get();
        const removed: Array<string> = [];
        for (const id of state.order) {
          const entry = state.cams[id];
          if (
            entry &&
            listCams(entry.root).length === 1 &&
            entry.singleSince !== null &&
            now - entry.singleSince >= CAMS_SINGLE_DISSOLVE_MS
          ) {
            removed.push(id);
          }
        }
        if (removed.length === 0) {
          return removed;
        }
        const removedSet = new Set(removed);
        set((current) => {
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
        resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined),
      ),
      partialize: ({ cams, order }) => ({ cams, order }),
      migrate: migrateCamsState,
    },
  ),
);
