import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { type EnvironmentId, ThreadId } from "@t3tools/contracts";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import { CAM_COLORS, isCamColor } from "./camColors";
import {
  __resetCamsStorageWarningForTests,
  CAMS_SINGLE_DISSOLVE_MS,
  CAMS_SOFT_LIMIT,
  camsForThread,
  combineCamsStatus,
  createSafeCamsStorage,
  firstThreadOf,
  useCamsStore,
} from "./camsStore";
import { type CamSplit, listCams } from "./camsTree";

const refA = scopeThreadRef("env-1" as EnvironmentId, ThreadId.make("thread-A"));
const refB = scopeThreadRef("env-1" as EnvironmentId, ThreadId.make("thread-B"));
const refC = scopeThreadRef("env-2" as EnvironmentId, ThreadId.make("thread-C"));

beforeEach(() => {
  useCamsStore.setState({ cams: {}, order: [] });
});

describe("camsStore", () => {
  it("exports expected constants", () => {
    expect(CAMS_SOFT_LIMIT).toBe(9);
    expect(CAMS_SINGLE_DISSOLVE_MS).toBe(1_800_000);
  });

  it("createCams initializes a single-cam Cams with singleSince and a palette color", () => {
    const { camsId, camId } = useCamsStore.getState().createCams(refA, "API refactor", 1_000);
    const state = useCamsStore.getState();
    const entry = state.cams[camsId];

    expect(state.order).toEqual([camsId]);
    expect(entry).toBeDefined();
    expect(entry!.name).toBe("API refactor");
    expect(entry!.createdAt).toBe(1_000);
    expect(entry!.singleSince).toBe(1_000);
    expect(entry!.lastFocusedCamId).toBe(camId);
    expect(entry!.maximizedCamId).toBeNull();
    expect(entry!.expanded).toBe(true);
    expect(entry!.root.kind).toBe("cam");
    if (entry!.root.kind === "cam") {
      expect(entry!.root.id).toBe(camId);
      expect(entry!.root.threadRef).toEqual(refA);
      expect(isCamColor(entry!.root.color)).toBe(true);
    }
  });

  it("createCams assigns Cams 1, Cams 2, ... by default when name is omitted", () => {
    const store = useCamsStore.getState();
    const first = store.createCams(refA, undefined, 1_000);
    const second = store.createCams(refB, undefined, 2_000);
    const third = store.createCams(refC, "", 3_000);

    expect(useCamsStore.getState().cams[first.camsId]?.name).toBe("Cams 1");
    expect(useCamsStore.getState().cams[second.camsId]?.name).toBe("Cams 2");
    expect(useCamsStore.getState().cams[third.camsId]?.name).toBe("Cams 3");

    useCamsStore.getState().deleteCams(second.camsId);
    const replacement = useCamsStore.getState().createCams(refB, undefined, 4_000);
    expect(useCamsStore.getState().cams[replacement.camsId]?.name).toBe("Cams 2");
  });

  it("addCam splits the tree, clears singleSince, and focuses the new threaded cam", () => {
    const store = useCamsStore.getState();
    const { camsId, camId: firstId } = store.createCams(refA, "Pair", 1_000);
    const added = store.addCam(camsId, { threadRef: refB, nextTo: firstId, side: "right" }, 2_000);

    expect(added.existed).toBe(false);
    const entry = useCamsStore.getState().cams[camsId]!;
    expect(entry.singleSince).toBeNull();
    expect(entry.lastFocusedCamId).toBe(added.camId);
    expect(listCams(entry.root).map((c) => c.id)).toEqual([firstId, added.camId]);
  });

  it("addCam with an existing thread focuses it without duplicating", () => {
    const store = useCamsStore.getState();
    const { camsId, camId: firstId } = store.createCams(refA, "Pair", 1_000);
    const second = store.addCam(camsId, { threadRef: refB, nextTo: firstId, side: "right" }, 2_000);
    expect(useCamsStore.getState().cams[camsId]!.lastFocusedCamId).toBe(second.camId);

    const dup = store.addCam(
      camsId,
      { threadRef: refA, nextTo: second.camId, side: "down" },
      3_000,
    );
    expect(dup).toEqual({ camId: firstId, existed: true });

    const entry = useCamsStore.getState().cams[camsId]!;
    expect(listCams(entry.root)).toHaveLength(2);
    expect(entry.lastFocusedCamId).toBe(firstId);
  });

  it("addCam with null threadRef creates an empty cam without moving lastFocusedCamId", () => {
    const store = useCamsStore.getState();
    const { camsId, camId: firstId } = store.createCams(refA, "Pair", 1_000);
    const empty = store.addCam(camsId, { threadRef: null, nextTo: firstId, side: "down" }, 2_000);

    expect(empty.existed).toBe(false);
    const entry = useCamsStore.getState().cams[camsId]!;
    expect(entry.lastFocusedCamId).toBe(firstId);
    expect(entry.singleSince).toBeNull();
    const leaves = listCams(entry.root);
    expect(leaves).toHaveLength(2);
    expect(leaves[1]!.threadRef).toBeNull();
  });

  it("addCam automatically assigns a random unused color on first addition", () => {
    const store = useCamsStore.getState();
    const { camsId, camId: firstId } = store.createCams(refA, "Palette", 1_000);
    let lastId = firstId;

    // Fill up to the entire palette size; every cam should receive a distinct unused color.
    for (let i = 1; i < CAM_COLORS.length; i++) {
      const ref = scopeThreadRef("env-1" as EnvironmentId, ThreadId.make(`thread-${i}`));
      const added = store.addCam(
        camsId,
        { threadRef: ref, nextTo: lastId, side: "right" },
        1_000 + i,
      );
      lastId = added.camId;
    }

    const leaves = listCams(useCamsStore.getState().cams[camsId]!.root);
    const colors = leaves.map((cam) => cam.color);
    expect(new Set(colors).size).toBe(CAM_COLORS.length);
  });

  it("setCamColor updates the color of a specific cam", () => {
    const store = useCamsStore.getState();
    const { camsId, camId: firstId } = store.createCams(refA, "Colors", 1_000);
    const second = store.addCam(
      camsId,
      { threadRef: refB, nextTo: firstId, side: "right", color: "sky" },
      2_000,
    );

    store.setCamColor(camsId, firstId, "lime");
    store.setCamColor(camsId, second.camId, "emerald");

    const leaves = listCams(useCamsStore.getState().cams[camsId]!.root);
    expect(leaves.find((c) => c.id === firstId)?.color).toBe("lime");
    expect(leaves.find((c) => c.id === second.camId)?.color).toBe("emerald");
  });

  it("setCamThread fills an empty cam and avoids duplicating an already-present thread", () => {
    const store = useCamsStore.getState();
    const { camsId, camId: firstId } = store.createCams(refA, "Fill", 1_000);
    const empty = store.addCam(camsId, { threadRef: null, nextTo: firstId, side: "right" }, 2_000);

    // Assigning refA (already in firstId) focuses firstId instead of duplicating.
    store.setCamThread(camsId, empty.camId, refA);
    let entry = useCamsStore.getState().cams[camsId]!;
    expect(entry.lastFocusedCamId).toBe(firstId);
    expect(listCams(entry.root).find((c) => c.id === empty.camId)?.threadRef).toBeNull();

    // Assigning refB fills the empty cam and focuses it.
    store.setCamThread(camsId, empty.camId, refB);
    entry = useCamsStore.getState().cams[camsId]!;
    expect(entry.lastFocusedCamId).toBe(empty.camId);
    expect(listCams(entry.root).find((c) => c.id === empty.camId)?.threadRef).toEqual(refB);
  });

  it("closeCam sets singleSince when reduced to one cam and moves focus away from closed cam", () => {
    const store = useCamsStore.getState();
    const { camsId, camId: firstId } = store.createCams(refA, "Pair", 1_000);
    const second = store.addCam(camsId, { threadRef: refB, nextTo: firstId, side: "right" }, 2_000);
    expect(useCamsStore.getState().cams[camsId]!.lastFocusedCamId).toBe(second.camId);

    const res = store.closeCam(camsId, second.camId, 5_000);
    expect(res).toEqual({ deleted: false });

    const entry = useCamsStore.getState().cams[camsId]!;
    expect(entry.singleSince).toBe(5_000);
    expect(entry.lastFocusedCamId).toBe(firstId);
    expect(listCams(entry.root)).toHaveLength(1);
  });

  it("closeCam deletes the Cams when closing the last cam", () => {
    const store = useCamsStore.getState();
    const { camsId, camId } = store.createCams(refA, "Solo", 1_000);

    const res = store.closeCam(camsId, camId, 2_000);
    expect(res).toEqual({ deleted: true });
    expect(useCamsStore.getState().cams[camsId]).toBeUndefined();
    expect(useCamsStore.getState().order).toEqual([]);
  });

  it("closeCam deletes the Cams when closing the last threaded cam even if empty cams remain", () => {
    const store = useCamsStore.getState();
    const { camsId, camId: threadedId } = store.createCams(refA, "With Empty", 1_000);
    store.addCam(camsId, { threadRef: null, nextTo: threadedId, side: "right" }, 2_000);

    const res = store.closeCam(camsId, threadedId, 3_000);
    expect(res).toEqual({ deleted: true });
    expect(useCamsStore.getState().cams[camsId]).toBeUndefined();
    expect(useCamsStore.getState().order).toEqual([]);
  });

  it("supports focusCam, toggleCamMaximized, setSplitSizes, renameCams, setExpanded, and deleteCams", () => {
    const store = useCamsStore.getState();
    const { camsId, camId: firstId } = store.createCams(refA, "Initial", 1_000);
    const second = store.addCam(camsId, { threadRef: refB, nextTo: firstId, side: "right" }, 2_000);

    store.focusCam(camsId, firstId);
    expect(useCamsStore.getState().cams[camsId]!.lastFocusedCamId).toBe(firstId);

    store.toggleCamMaximized(camsId, second.camId);
    expect(useCamsStore.getState().cams[camsId]!.maximizedCamId).toBe(second.camId);
    expect(useCamsStore.getState().cams[camsId]!.lastFocusedCamId).toBe(second.camId);

    store.toggleCamMaximized(camsId, second.camId);
    expect(useCamsStore.getState().cams[camsId]!.maximizedCamId).toBeNull();

    const root = useCamsStore.getState().cams[camsId]!.root;
    expect(root.kind).toBe("split");
    if (root.kind === "split") {
      store.setSplitSizes(camsId, root.id, [30, 70]);
      const resized = useCamsStore.getState().cams[camsId]!.root;
      expect(resized.kind === "split" ? resized.sizes : []).toEqual([30, 70]);
    }

    store.renameCams(camsId, "Renamed");
    expect(useCamsStore.getState().cams[camsId]!.name).toBe("Renamed");

    store.setExpanded(camsId, false);
    expect(useCamsStore.getState().cams[camsId]!.expanded).toBe(false);

    store.deleteCams(camsId);
    expect(useCamsStore.getState().cams[camsId]).toBeUndefined();
    expect(useCamsStore.getState().order).toEqual([]);
  });

  it("clears maximizedCamId when focusing another cam, closing the maximized cam, or adding a cam", () => {
    const store = useCamsStore.getState();
    const { camsId, camId: firstId } = store.createCams(refA, "Max", 1_000);
    const second = store.addCam(camsId, { threadRef: refB, nextTo: firstId, side: "right" }, 2_000);

    // focusCam on another cam clears maximizedCamId
    store.toggleCamMaximized(camsId, firstId);
    expect(useCamsStore.getState().cams[camsId]!.maximizedCamId).toBe(firstId);
    store.focusCam(camsId, second.camId);
    expect(useCamsStore.getState().cams[camsId]!.maximizedCamId).toBeNull();

    // addCam clears maximizedCamId so the new split is visible immediately
    store.toggleCamMaximized(camsId, second.camId);
    expect(useCamsStore.getState().cams[camsId]!.maximizedCamId).toBe(second.camId);
    const third = store.addCam(
      camsId,
      { threadRef: refC, nextTo: second.camId, side: "down" },
      3_000,
    );
    expect(useCamsStore.getState().cams[camsId]!.maximizedCamId).toBeNull();

    // closeCam on the maximized cam clears maximizedCamId
    store.toggleCamMaximized(camsId, third.camId);
    expect(useCamsStore.getState().cams[camsId]!.maximizedCamId).toBe(third.camId);
    store.closeCam(camsId, third.camId, 4_000);
    expect(useCamsStore.getState().cams[camsId]!.maximizedCamId).toBeNull();
  });

  it("moveCam and moveCamToEdge rearrange the tree and clear maximizedCamId", () => {
    const store = useCamsStore.getState();
    const { camsId, camId: firstId } = store.createCams(refA, "Rearrange", 1_000);
    const second = store.addCam(camsId, { threadRef: refB, nextTo: firstId, side: "right" }, 2_000);
    const third = store.addCam(
      camsId,
      { threadRef: refC, nextTo: second.camId, side: "right" },
      3_000,
    );

    store.toggleCamMaximized(camsId, firstId);
    expect(useCamsStore.getState().cams[camsId]!.maximizedCamId).toBe(firstId);

    store.moveCam(camsId, firstId, third.camId, "center");
    let entry = useCamsStore.getState().cams[camsId]!;
    expect(entry.maximizedCamId).toBeNull();
    expect(listCams(entry.root).map((cam) => cam.id)).toEqual([third.camId, second.camId, firstId]);

    store.toggleCamMaximized(camsId, second.camId);
    expect(useCamsStore.getState().cams[camsId]!.maximizedCamId).toBe(second.camId);

    store.moveCamToEdge(camsId, firstId, "bottom");
    entry = useCamsStore.getState().cams[camsId]!;
    expect(entry.maximizedCamId).toBeNull();
    expect(entry.root.kind).toBe("split");
    const rootSplit = entry.root as CamSplit;
    expect(rootSplit.direction).toBe("column");
    expect(rootSplit.children[1]?.kind).toBe("cam");
    if (rootSplit.children[1]?.kind === "cam") {
      expect(rootSplit.children[1].id).toBe(firstId);
    }
  });

  it("removeThreadEverywhere removes a thread across all Cams and deletes empty ones", () => {
    const store = useCamsStore.getState();
    const solo = store.createCams(refA, "Solo A", 1_000);
    const pair = store.createCams(refA, "Pair A+B", 1_000);
    store.addCam(pair.camsId, { threadRef: refB, nextTo: pair.camId, side: "right" }, 2_000);
    const other = store.createCams(refC, "Solo C", 1_000);

    store.removeThreadEverywhere(scopedThreadKey(refA), 5_000);

    const state = useCamsStore.getState();
    expect(state.cams[solo.camsId]).toBeUndefined();
    expect(state.order).toEqual([pair.camsId, other.camsId]);
    expect(state.cams[pair.camsId]!.singleSince).toBe(5_000);
    expect(firstThreadOf(state.cams[pair.camsId]!)).toEqual(refB);
    expect(state.cams[other.camsId]!.singleSince).toBe(1_000);
  });

  it("dissolveStale removes only single-cam Cams past CAMS_SINGLE_DISSOLVE_MS", () => {
    const store = useCamsStore.getState();
    const stale = store.createCams(refA, "Stale", 1_000);
    const fresh = store.createCams(refB, "Fresh", 1_000 + CAMS_SINGLE_DISSOLVE_MS - 1_000);
    const multi = store.createCams(refA, "Multi", 1_000);
    store.addCam(multi.camsId, { threadRef: refC, nextTo: multi.camId, side: "right" }, 2_000);

    const now = 1_000 + CAMS_SINGLE_DISSOLVE_MS;
    const dissolved = store.dissolveStale(now);

    expect(dissolved).toEqual([stale.camsId]);
    expect(useCamsStore.getState().order).toEqual([fresh.camsId, multi.camsId]);
  });

  it("camsForThread and firstThreadOf resolve memberships and first threaded cam", () => {
    const store = useCamsStore.getState();
    const first = store.createCams(refA, "First", 1_000);
    const second = store.createCams(refB, "Second", 1_000);
    store.addCam(second.camsId, { threadRef: refA, nextTo: second.camId, side: "right" }, 2_000);

    const matches = camsForThread(useCamsStore.getState(), scopedThreadKey(refA));
    expect(matches.map((c) => c.id)).toEqual([first.camsId, second.camsId]);
    expect(firstThreadOf(useCamsStore.getState().cams[second.camsId]!)).toEqual(refB);
  });

  it("combineCamsStatus prioritizes needs-you over working over settled", () => {
    expect(combineCamsStatus([])).toBe("settled");
    expect(combineCamsStatus(["ready", "failed", "limited", "offline"])).toBe("settled");
    expect(combineCamsStatus(["ready", "working"])).toBe("working");
    expect(combineCamsStatus(["ready", "preparing"])).toBe("working");
    expect(combineCamsStatus(["ready", "waiting"])).toBe("working");
    expect(combineCamsStatus(["working", "approval"])).toBe("needs-you");
    expect(combineCamsStatus(["preparing", "input"])).toBe("needs-you");
    expect(combineCamsStatus(["ready", "request"])).toBe("needs-you");
  });

  it("persists and migrates valid state, defaults missing/invalid cam colors, and discards malformed entries", async () => {
    const store = useCamsStore.getState();
    const { camsId, camId } = store.createCams(refA, "Persisted", 1_000);
    const valid = useCamsStore.getState().cams[camsId]!;

    const { storage, name } = useCamsStore.persist.getOptions();

    // Legacy v1 leaf with old mode/minimized fields and missing color should migrate cleanly.
    const legacyV1 = {
      id: valid.id,
      name: valid.name,
      lastFocusedCamId: valid.lastFocusedCamId,
      createdAt: valid.createdAt,
      singleSince: valid.singleSince,
      expanded: valid.expanded,
      root: {
        kind: "cam",
        id: camId,
        threadRef: refA,
        mode: "live",
        minimized: true,
      },
    };

    await storage!.setItem(name!, {
      state: {
        cams: {
          [camsId]: legacyV1,
          broken: { id: "broken", name: "Bad", root: { kind: "unknown" } },
          emptyOnly: {
            id: "emptyOnly",
            name: "No thread",
            root: {
              kind: "cam",
              id: "c1",
              threadRef: null,
              mode: "full",
              minimized: false,
              color: "sky",
            },
            lastFocusedCamId: "c1",
            createdAt: 1,
            singleSince: 1,
            expanded: true,
          },
        },
        order: [camsId, "broken", "missing", "emptyOnly"],
      } as never,
      version: 1,
    });

    await useCamsStore.persist.rehydrate();
    const rehydrated = useCamsStore.getState();
    expect(rehydrated.order).toEqual([camsId]);
    expect(rehydrated.cams[camsId]?.name).toBe("Persisted");
    expect(rehydrated.cams[camsId]?.maximizedCamId).toBeNull();
    const rehydratedRoot = rehydrated.cams[camsId]?.root;
    expect(rehydratedRoot?.kind).toBe("cam");
    if (rehydratedRoot?.kind === "cam") {
      expect(isCamColor(rehydratedRoot.color)).toBe(true);
      expect("mode" in rehydratedRoot).toBe(false);
      expect("minimized" in rehydratedRoot).toBe(false);
    }

    // Completely invalid top-level shape migrates cleanly to empty state.
    await storage!.setItem(name!, {
      state: "corrupted" as never,
      version: 0,
    });
    await useCamsStore.persist.rehydrate();
    expect(useCamsStore.getState().cams).toEqual({});
    expect(useCamsStore.getState().order).toEqual([]);

    // Corrupted v3 persistence is sanitized via merge on rehydration too.
    await storage!.setItem(name!, {
      state: {
        cams: {
          [camsId]: {
            ...valid,
            maximizedCamId: camId,
            singleSince: null,
          },
          dup: {
            id: "dup",
            name: "Duplicate",
            root: {
              kind: "split",
              id: "s1",
              direction: "row",
              sizes: [50, 50],
              children: [
                { kind: "cam", id: "same-id", threadRef: refA, color: "sky" },
                { kind: "cam", id: "same-id", threadRef: refB, color: "emerald" },
              ],
            },
            lastFocusedCamId: "same-id",
            maximizedCamId: null,
            createdAt: 100,
            singleSince: null,
            expanded: true,
          },
        },
        order: [camsId, "dup"],
      } as never,
      version: 3,
    });
    await useCamsStore.persist.rehydrate();
    expect(useCamsStore.getState().order).toEqual([camsId]);
    expect(useCamsStore.getState().cams[camsId]?.maximizedCamId).toBeNull();
    expect(useCamsStore.getState().cams[camsId]?.singleSince).toBe(valid.createdAt);
  });

  it("hardens maximize, closeCam, renameCams, restoreCams, and active dissolveStale invariants", () => {
    const store = useCamsStore.getState();
    const { camsId, camId: camA } = store.createCams(refA, "Pair", 1_000);

    // Lone cam cannot be maximized.
    store.toggleCamMaximized(camsId, camA);
    expect(useCamsStore.getState().cams[camsId]?.maximizedCamId).toBeNull();

    // Empty cam cannot be maximized; closing sibling clears maximizedCamId.
    const { camId: emptyId } = store.addCam(
      camsId,
      { threadRef: null, nextTo: camA, side: "right" },
      1_500,
    );
    store.toggleCamMaximized(camsId, emptyId);
    expect(useCamsStore.getState().cams[camsId]?.maximizedCamId).toBeNull();

    store.toggleCamMaximized(camsId, camA);
    expect(useCamsStore.getState().cams[camsId]?.maximizedCamId).toBe(camA);
    store.closeCam(camsId, emptyId, 2_000);
    expect(useCamsStore.getState().cams[camsId]?.maximizedCamId).toBeNull();

    // renameCams trims and rejects blank names.
    store.renameCams(camsId, "   ");
    expect(useCamsStore.getState().cams[camsId]?.name).toBe("Pair");
    store.renameCams(camsId, "  Renamed  ");
    expect(useCamsStore.getState().cams[camsId]?.name).toBe("Renamed");

    // dissolveStale does not dissolve the active open Cams.
    const removed = store.dissolveStale(2_000 + CAMS_SINGLE_DISSOLVE_MS + 1, camsId);
    expect(removed).toEqual([]);
    expect(useCamsStore.getState().cams[camsId]).toBeDefined();

    // deleteCams + restoreCams preserves original order index and restarts singleton dissolve timer.
    const snapshot = useCamsStore.getState().cams[camsId]!;
    const other = store.createCams(refB, "Second", 3_000);
    store.deleteCams(camsId);
    expect(useCamsStore.getState().order).toEqual([other.camsId]);
    const restoredAt = 2_000 + CAMS_SINGLE_DISSOLVE_MS + 10_000;
    store.restoreCams(snapshot, 0, restoredAt);
    expect(useCamsStore.getState().order).toEqual([camsId, other.camsId]);
    expect(useCamsStore.getState().cams[camsId]?.singleSince).toBe(restoredAt);
    // Restored singleton survives dissolveStale while the older untouched singleton dissolves.
    expect(store.dissolveStale(restoredAt + 1_000)).toEqual([other.camsId]);
    expect(useCamsStore.getState().cams[camsId]).toBeDefined();
  });

  it("rejects zero-width splits and round-trips valid resizes through persistence sanitization", async () => {
    const store = useCamsStore.getState();
    const { camsId, camId: camA } = store.createCams(refA, "Resize", 1_000);
    store.addCam(camsId, { threadRef: refB, nextTo: camA, side: "right" }, 2_000);
    const rootBefore = useCamsStore.getState().cams[camsId]!.root;
    expect(rootBefore.kind).toBe("split");
    if (rootBefore.kind !== "split") return;

    // Zero or negative sizes are ignored so reload sanitization never discards the workspace.
    store.setSplitSizes(camsId, rootBefore.id, [100, 0]);
    expect(useCamsStore.getState().cams[camsId]!.root).toBe(rootBefore);

    // Valid positive sizes persist and survive rehydration intact.
    store.setSplitSizes(camsId, rootBefore.id, [30, 70]);
    const resizedEntry = useCamsStore.getState().cams[camsId]!;
    useCamsStore.persist.getOptions().storage?.setItem("t3code:cams:v1", {
      state: { cams: { [camsId]: resizedEntry }, order: [camsId] },
      version: 3,
    });
    await useCamsStore.persist.rehydrate();
    expect(useCamsStore.getState().order).toEqual([camsId]);
    const rehydratedRoot = useCamsStore.getState().cams[camsId]?.root;
    expect(rehydratedRoot?.kind).toBe("split");
    if (rehydratedRoot?.kind === "split") {
      expect(rehydratedRoot.sizes).toEqual([30, 70]);
    }
  });

  it("createSafeCamsStorage swallows quota errors without interrupting in-memory writes", () => {
    __resetCamsStorageWarningForTests();
    const throwingStorage = createSafeCamsStorage({
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => {
        throw new Error("QuotaExceededError");
      },
    });
    expect(() => throwingStorage.setItem("k", "v")).not.toThrow();
    expect(() => throwingStorage.removeItem("k")).not.toThrow();
  });
});
