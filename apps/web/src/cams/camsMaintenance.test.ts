import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import type { Cams } from "./camsStore";
import { newCamLeaf, splitCam } from "./camsTree";
import { nextFocusedThreadAfterPrune, threadsToPrune } from "./useCamsMaintenance";

const ENV_ID = EnvironmentId.make("env-1");

function makeRef(id: string) {
  return scopeThreadRef(ENV_ID, ThreadId.make(id));
}

function makeCams(id: string, threadIds: ReadonlyArray<string | null>): Cams {
  const first = newCamLeaf(threadIds[0] === null ? null : makeRef(threadIds[0]!), "sky");
  let root = first as Cams["root"];
  let anchorId = first.id;
  for (let i = 1; i < threadIds.length; i++) {
    const ref = threadIds[i] === null ? null : makeRef(threadIds[i]!);
    const leaf = newCamLeaf(ref, "emerald");
    root = splitCam(root, anchorId, "right", leaf);
    anchorId = leaf.id;
  }
  return {
    id,
    name: `Cams ${id}`,
    root,
    lastFocusedCamId: first.id,
    maximizedCamId: null,
    createdAt: 1_000,
    singleSince: threadIds.length === 1 ? 1_000 : null,
    expanded: true,
  };
}

describe("threadsToPrune", () => {
  it("nothing is pruned before all environments bootstrap", () => {
    const cams = [makeCams("c1", ["thread-1", "thread-2"])];
    const result = threadsToPrune({
      cams,
      shells: new Map(),
      bootstrapped: false,
    });
    expect(result).toEqual([]);
  });

  it("a missing thread is pruned after bootstrap", () => {
    const liveRef = makeRef("thread-live");
    const missingRef = makeRef("thread-missing");
    const cams = [makeCams("c1", ["thread-live", "thread-missing", null])];
    const shells = new Map([[scopedThreadKey(liveRef), { archivedAt: null, deletedAt: null }]]);

    const result = threadsToPrune({
      cams,
      shells,
      bootstrapped: true,
    });
    expect(result).toEqual([scopedThreadKey(missingRef)]);
  });

  it("an archived thread is pruned", () => {
    const archivedRef = makeRef("thread-archived");
    const cams = [makeCams("c1", ["thread-archived"])];
    const shells = new Map([
      [scopedThreadKey(archivedRef), { archivedAt: "2026-01-01T00:00:00.000Z", deletedAt: null }],
    ]);

    const result = threadsToPrune({
      cams,
      shells,
      bootstrapped: true,
    });
    expect(result).toEqual([scopedThreadKey(archivedRef)]);
  });

  it("a deleted thread is pruned", () => {
    const deletedRef = makeRef("thread-deleted");
    const cams = [makeCams("c1", ["thread-deleted"])];
    const shells = new Map([
      [scopedThreadKey(deletedRef), { archivedAt: null, deletedAt: "2026-01-02T00:00:00.000Z" }],
    ]);

    const result = threadsToPrune({
      cams,
      shells,
      bootstrapped: true,
    });
    expect(result).toEqual([scopedThreadKey(deletedRef)]);
  });

  it("a live thread is kept", () => {
    const liveRef = makeRef("thread-live");
    const cams = [makeCams("c1", ["thread-live"])];
    const shells = new Map([[scopedThreadKey(liveRef), { archivedAt: null, deletedAt: null }]]);

    const result = threadsToPrune({
      cams,
      shells,
      bootstrapped: true,
    });
    expect(result).toEqual([]);
  });
});

describe("nextFocusedThreadAfterPrune", () => {
  it("focuses the next surviving threaded cam when the focused thread is pruned", () => {
    const refA = makeRef("thread-a");
    const refB = makeRef("thread-b");
    const cams = makeCams("c1", ["thread-a", null, "thread-b"]);

    expect(
      nextFocusedThreadAfterPrune({
        openCams: cams,
        routeThreadKey: scopedThreadKey(refA),
        prunedThreadKeys: new Set([scopedThreadKey(refA)]),
      }),
    ).toEqual(refB);
  });

  it("returns null when a non-focused thread is pruned", () => {
    const refA = makeRef("thread-a");
    const refB = makeRef("thread-b");
    const cams = makeCams("c1", ["thread-a", "thread-b"]);

    expect(
      nextFocusedThreadAfterPrune({
        openCams: cams,
        routeThreadKey: scopedThreadKey(refA),
        prunedThreadKeys: new Set([scopedThreadKey(refB)]),
      }),
    ).toBeNull();
  });

  it("returns null when every threaded cam in the open Cams is pruned", () => {
    const refA = makeRef("thread-a");
    const cams = makeCams("c1", ["thread-a", null]);

    expect(
      nextFocusedThreadAfterPrune({
        openCams: cams,
        routeThreadKey: scopedThreadKey(refA),
        prunedThreadKeys: new Set([scopedThreadKey(refA)]),
      }),
    ).toBeNull();
  });
});
