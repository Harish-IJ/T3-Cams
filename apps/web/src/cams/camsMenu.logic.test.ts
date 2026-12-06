import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId, type ScopedThreadRef, ThreadId } from "@t3tools/contracts";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import {
  camsCombinedStatus,
  camsCoveredThreadKeys,
  camsSidebarRows,
  partitionSidebarCams,
  threadClickCamsId,
  workingShelfCams,
} from "./camsMenu.logic";
import type { ThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import { useCamsStore } from "./camsStore";

const ENV_ID = EnvironmentId.make("env-1");

function ref(id: string): ScopedThreadRef {
  return { environmentId: ENV_ID, threadId: ThreadId.make(id) };
}

describe("camsMenu.logic", () => {
  beforeEach(() => {
    useCamsStore.setState({ cams: {}, order: [] });
  });

  it("camsSidebarRows puts a Cams in the section of its first thread only", () => {
    const threadA = ref("thread-a");
    const threadB = ref("thread-b");
    const { camsId, camId } = useCamsStore.getState().createCams(threadA, "Alpha", 1_000);
    useCamsStore
      .getState()
      .addCam(camsId, { threadRef: threadB, nextTo: camId, side: "right" }, 2_000);

    const state = useCamsStore.getState();
    const activeKeys = new Set([scopedThreadKey(threadA)]);
    const settledKeys = new Set([scopedThreadKey(threadB)]);

    expect(camsSidebarRows(state, activeKeys).map((c) => c.id)).toEqual([camsId]);
    expect(camsSidebarRows(state, settledKeys)).toEqual([]);
  });

  it("a Cams moves section when its first thread leaves", () => {
    const threadA = ref("thread-a");
    const threadB = ref("thread-b");
    const { camsId, camId } = useCamsStore.getState().createCams(threadA, "Alpha", 1_000);
    useCamsStore
      .getState()
      .addCam(camsId, { threadRef: threadB, nextTo: camId, side: "right" }, 2_000);

    const activeKeys = new Set([scopedThreadKey(threadA)]);
    const settledKeys = new Set([scopedThreadKey(threadB)]);

    expect(camsSidebarRows(useCamsStore.getState(), activeKeys).map((c) => c.id)).toEqual([camsId]);
    expect(camsSidebarRows(useCamsStore.getState(), settledKeys)).toEqual([]);

    useCamsStore.getState().closeCam(camsId, camId, 3_000);

    expect(camsSidebarRows(useCamsStore.getState(), activeKeys)).toEqual([]);
    expect(camsSidebarRows(useCamsStore.getState(), settledKeys).map((c) => c.id)).toEqual([
      camsId,
    ]);
  });

  it("camsCoveredThreadKeys collects all threaded cams across given Cams rows and skips empty cams", () => {
    const threadA = ref("thread-a");
    const threadB = ref("thread-b");
    const threadC = ref("thread-c");
    const store = useCamsStore.getState();
    const first = store.createCams(threadA, "Alpha", 1_000);
    store.addCam(first.camsId, { threadRef: threadB, nextTo: first.camId, side: "right" }, 2_000);
    store.addCam(first.camsId, { threadRef: null, nextTo: first.camId, side: "down" }, 2_500);
    const second = store.createCams(threadC, "Beta", 3_000);

    const state = useCamsStore.getState();
    const covered = camsCoveredThreadKeys([state.cams[first.camsId]!, state.cams[second.camsId]!]);

    expect([...covered]).toEqual([
      scopedThreadKey(threadA),
      scopedThreadKey(threadB),
      scopedThreadKey(threadC),
    ]);
  });

  it("threadClickCamsId keeps the open Cams when it holds the thread", () => {
    const threadA = ref("thread-a");
    const threadB = ref("thread-b");
    const { camsId, camId } = useCamsStore.getState().createCams(threadA, "Alpha", 1_000);
    useCamsStore
      .getState()
      .addCam(camsId, { threadRef: threadB, nextTo: camId, side: "right" }, 2_000);
    const openCams = useCamsStore.getState().cams[camsId]!;

    expect(
      threadClickCamsId({
        openCams,
        threadKey: scopedThreadKey(threadB),
      }),
    ).toBe(camsId);
  });

  it("threadClickCamsId opens alone when the open Cams lacks the thread", () => {
    const threadA = ref("thread-a");
    const threadC = ref("thread-c");
    const { camsId } = useCamsStore.getState().createCams(threadA, "Alpha", 1_000);
    const openCams = useCamsStore.getState().cams[camsId]!;

    expect(
      threadClickCamsId({
        openCams,
        threadKey: scopedThreadKey(threadC),
      }),
    ).toBeNull();
  });

  it("workingShelfCams selects Cams whose combined status is working and excludes them from normal sections", () => {
    const threadA = ref("thread-a");
    const threadB = ref("thread-b");
    const threadC = ref("thread-c");
    const store = useCamsStore.getState();
    const { camsId, camId } = store.createCams(threadA, "Alpha", 1_000);
    store.addCam(camsId, { threadRef: threadB, nextTo: camId, side: "right" }, 2_000);
    const settled = store.createCams(threadC, "Beta", 3_000);

    const statusByKey = new Map<string, ThreadListStatus>([
      [scopedThreadKey(threadA), "ready"],
      [scopedThreadKey(threadB), "working"],
      [scopedThreadKey(threadC), "ready"],
    ]);
    const resolveStatus = (threadRef: ScopedThreadRef) =>
      statusByKey.get(scopedThreadKey(threadRef)) ?? null;

    const state = useCamsStore.getState();
    const activeKeys = new Set([scopedThreadKey(threadA), scopedThreadKey(threadC)]);
    const workingKeys = new Set([scopedThreadKey(threadB)]);
    const candidateKeys = new Set([...activeKeys, ...workingKeys]);

    const working = workingShelfCams(state, candidateKeys, resolveStatus);
    expect(working.map((c) => c.id)).toEqual([camsId]);
    expect(camsCombinedStatus(state.cams[camsId]!, resolveStatus)).toBe("working");

    const workingIds = new Set(working.map((c) => c.id));
    expect(
      camsSidebarRows(state, activeKeys, {
        excludeIds: workingIds,
        skipAnchorThreadKeys: workingKeys,
      }).map((c) => c.id),
    ).toEqual([settled.camsId]);

    const covered = camsCoveredThreadKeys(working);
    expect(covered.has(scopedThreadKey(threadA))).toBe(true);
    expect(covered.has(scopedThreadKey(threadB))).toBe(true);
  });

  it("a working Cams returns to its normal section when its status becomes needs-you or settled", () => {
    const threadA = ref("thread-a");
    const threadB = ref("thread-b");
    const store = useCamsStore.getState();
    const { camsId, camId } = store.createCams(threadA, "Alpha", 1_000);
    store.addCam(camsId, { threadRef: threadB, nextTo: camId, side: "right" }, 2_000);
    const state = useCamsStore.getState();

    // Thread A is working (in workingThreads), Thread B needs approval (in activeThreads).
    const needsYouStatus = new Map<string, ThreadListStatus>([
      [scopedThreadKey(threadA), "working"],
      [scopedThreadKey(threadB), "approval"],
    ]);
    const activeKeys = new Set([scopedThreadKey(threadB)]);
    const workingKeys = new Set([scopedThreadKey(threadA)]);
    const candidateKeys = new Set([...activeKeys, ...workingKeys]);

    const workingWhenNeedsYou = workingShelfCams(
      state,
      candidateKeys,
      (threadRef) => needsYouStatus.get(scopedThreadKey(threadRef)) ?? null,
    );
    expect(workingWhenNeedsYou).toEqual([]);
    expect(
      camsSidebarRows(state, activeKeys, {
        excludeIds: new Set(),
        skipAnchorThreadKeys: workingKeys,
      }).map((c) => c.id),
    ).toEqual([camsId]);

    // Both threads finish -> settled -> stays in active section.
    const settledStatus = new Map<string, ThreadListStatus>([
      [scopedThreadKey(threadA), "ready"],
      [scopedThreadKey(threadB), "ready"],
    ]);
    const allActiveKeys = new Set([scopedThreadKey(threadA), scopedThreadKey(threadB)]);
    expect(
      workingShelfCams(
        state,
        allActiveKeys,
        (threadRef) => settledStatus.get(scopedThreadKey(threadRef)) ?? null,
      ),
    ).toEqual([]);
    expect(camsSidebarRows(state, allActiveKeys).map((c) => c.id)).toEqual([camsId]);
  });

  it("keeps a 2-cam Cams in active/working when its first cam is settled or snoozed", () => {
    const threadA = ref("thread-a");
    const threadB = ref("thread-b");
    const store = useCamsStore.getState();
    const { camsId, camId } = store.createCams(threadA, "Pair", 1_000);
    store.addCam(camsId, { threadRef: threadB, nextTo: camId, side: "right" }, 2_000);
    const state = useCamsStore.getState();

    // First cam is settled, second cam is active -> Cams stays in Active, not Settled.
    const activeKeys = new Set([scopedThreadKey(threadB)]);
    const settledKeys = new Set([scopedThreadKey(threadA)]);
    const activeRows = camsSidebarRows(state, activeKeys, {
      skipAnchorThreadKeys: settledKeys,
    });
    expect(activeRows.map((c) => c.id)).toEqual([camsId]);

    const activeIds = new Set(activeRows.map((c) => c.id));
    expect(camsSidebarRows(state, settledKeys, { excludeIds: activeIds })).toEqual([]);
    expect(camsCoveredThreadKeys(activeRows).has(scopedThreadKey(threadA))).toBe(true);
    expect(camsCoveredThreadKeys(activeRows).has(scopedThreadKey(threadB))).toBe(true);

    // First cam is settled, second cam is working -> Cams appears in Working shelf.
    const workingKeys = new Set([scopedThreadKey(threadB)]);
    const statusByKey = new Map<string, ThreadListStatus>([
      [scopedThreadKey(threadA), "ready"],
      [scopedThreadKey(threadB), "working"],
    ]);
    expect(
      workingShelfCams(
        state,
        workingKeys,
        (threadRef) => statusByKey.get(scopedThreadKey(threadRef)) ?? null,
      ).map((c) => c.id),
    ).toEqual([camsId]);
  });

  it("partitionSidebarCams disables Cams completely on mobile, rescues collapsed folders, and reconciles shelf counts", () => {
    const threadA = ref("thread-a");
    const threadB = ref("thread-b");
    const threadC = ref("thread-c");
    const shell = (threadRef: ScopedThreadRef) =>
      ({
        environmentId: threadRef.environmentId,
        id: threadRef.threadId,
      }) as EnvironmentThreadShell;

    const store = useCamsStore.getState();
    const { camsId, camId } = store.createCams(threadA, "Cams 1", 1_000);
    store.addCam(camsId, { threadRef: threadB, nextTo: camId, side: "right" }, 2_000);
    const state = useCamsStore.getState();

    // Disabled (mobile viewport): zero Cams rows and zero covered threads.
    const mobile = partitionSidebarCams({
      enabled: false,
      state,
      workingShelfEnabled: false,
      workingShelfExpanded: true,
      snoozedShelfExpanded: true,
      settledShelfExpanded: true,
      pinnedThreads: [],
      activeThreads: [shell(threadA), shell(threadB), shell(threadC)],
      workingThreads: [],
      snoozedThreads: [],
      renderedSettledThreads: [],
      pinnedKeys: [],
      activeKeys: [scopedThreadKey(threadA), scopedThreadKey(threadB), scopedThreadKey(threadC)],
      snoozedThreadKeys: new Set(),
      settledThreadKeys: new Set(),
      projectFolders: null,
      resolveStatus: () => "ready",
    });
    expect(mobile.activeCams).toEqual([]);
    expect(mobile.coveredThreadKeys.size).toBe(0);

    // Desktop project folders: anchor thread A is in collapsed folder 1, thread B is in expanded folder 2 -> Cams renders in folder 2 rather than disappearing.
    const desktopFolders = partitionSidebarCams({
      enabled: true,
      state,
      workingShelfEnabled: false,
      workingShelfExpanded: true,
      snoozedShelfExpanded: true,
      settledShelfExpanded: true,
      pinnedThreads: [],
      activeThreads: [shell(threadA), shell(threadB)],
      workingThreads: [],
      snoozedThreads: [shell(threadC)],
      renderedSettledThreads: [],
      pinnedKeys: [],
      activeKeys: [scopedThreadKey(threadA), scopedThreadKey(threadB)],
      snoozedThreadKeys: new Set([scopedThreadKey(threadC)]),
      settledThreadKeys: new Set(),
      projectFolders: [
        { group: { projectKey: "proj-1" }, collapsed: true, threads: [shell(threadA)] },
        { group: { projectKey: "proj-2" }, collapsed: false, threads: [shell(threadB)] },
      ],
      resolveStatus: () => "ready",
    });
    expect(desktopFolders.folderCamsByKey.get("proj-2")?.map((c) => c.id)).toEqual([camsId]);
    expect(desktopFolders.coveredThreadKeys.has(scopedThreadKey(threadA))).toBe(true);
    expect(desktopFolders.coveredThreadKeys.has(scopedThreadKey(threadB))).toBe(true);
    expect(desktopFolders.snoozedShelfCount).toBe(1);

    // When both folders are expanded (even if non-anchor folder proj-2 comes first), Cams stays in anchor folder proj-1.
    const bothExpanded = partitionSidebarCams({
      enabled: true,
      state,
      workingShelfEnabled: false,
      workingShelfExpanded: true,
      snoozedShelfExpanded: true,
      settledShelfExpanded: true,
      pinnedThreads: [],
      activeThreads: [shell(threadA), shell(threadB)],
      workingThreads: [],
      snoozedThreads: [],
      renderedSettledThreads: [],
      pinnedKeys: [],
      activeKeys: [scopedThreadKey(threadA), scopedThreadKey(threadB)],
      snoozedThreadKeys: new Set(),
      settledThreadKeys: new Set(),
      projectFolders: [
        { group: { projectKey: "proj-2" }, collapsed: false, threads: [shell(threadB)] },
        { group: { projectKey: "proj-1" }, collapsed: false, threads: [shell(threadA)] },
      ],
      resolveStatus: () => "ready",
    });
    expect(bothExpanded.folderCamsByKey.get("proj-2")).toBeUndefined();
    expect(bothExpanded.folderCamsByKey.get("proj-1")?.map((c) => c.id)).toEqual([camsId]);

    // Collapsed Snoozed / Settled shelves: keep accurate badge counts over settledThreadKeys while
    // leaving collapsed-shelf threads uncovered so routeThreadOnly remains visible.
    const collapsedShelves = partitionSidebarCams({
      enabled: true,
      state,
      workingShelfEnabled: false,
      workingShelfExpanded: false,
      snoozedShelfExpanded: false,
      settledShelfExpanded: false,
      pinnedThreads: [],
      activeThreads: [],
      workingThreads: [],
      snoozedThreads: [],
      renderedSettledThreads: [shell(threadA)],
      pinnedKeys: [],
      activeKeys: [],
      snoozedThreadKeys: new Set(),
      settledThreadKeys: new Set([
        scopedThreadKey(threadA),
        scopedThreadKey(threadB),
        scopedThreadKey(threadC),
      ]),
      projectFolders: null,
      resolveStatus: () => "ready",
    });
    expect(collapsedShelves.settledCams).toEqual([]);
    expect(collapsedShelves.coveredThreadKeys.has(scopedThreadKey(threadA))).toBe(false);
    // 3 loaded settled threads (A, B in 1 Cams + standalone C) -> delta = 1 - 2 = -1 -> display count 2.
    expect(collapsedShelves.settledShelfCountDelta).toBe(-1);

    // Expanded Settled shelf: only render Cams whose settled threads fall on the rendered page,
    // while keeping settledShelfCountDelta accurate across all loaded settledThreadKeys.
    const threadD = ref("d");
    const { camsId: cams2Id, camId: cam2Id } = store.createCams(threadC, "Cams 2", 3_000);
    store.addCam(cams2Id, { threadRef: threadD, nextTo: cam2Id, side: "right" }, 4_000);
    const expandedPagedSettled = partitionSidebarCams({
      enabled: true,
      state: useCamsStore.getState(),
      workingShelfEnabled: false,
      workingShelfExpanded: true,
      snoozedShelfExpanded: true,
      settledShelfExpanded: true,
      pinnedThreads: [],
      activeThreads: [],
      workingThreads: [],
      snoozedThreads: [],
      renderedSettledThreads: [shell(threadA), shell(threadB)],
      pinnedKeys: [],
      activeKeys: [],
      snoozedThreadKeys: new Set(),
      settledThreadKeys: new Set([
        scopedThreadKey(threadA),
        scopedThreadKey(threadB),
        scopedThreadKey(threadC),
        scopedThreadKey(threadD),
      ]),
      projectFolders: null,
      resolveStatus: () => "ready",
    });
    expect(expandedPagedSettled.settledCams.map((c) => c.id)).toEqual([camsId]);
    expect(expandedPagedSettled.allSettledCams.map((c) => c.id)).toEqual([camsId, cams2Id]);
    // 4 settled threads grouped into 2 Cams -> delta = 2 - 4 = -2.
    expect(expandedPagedSettled.settledShelfCountDelta).toBe(-2);
    expect(expandedPagedSettled.coveredThreadKeys.has(scopedThreadKey(threadC))).toBe(false);
  });
});
