import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { nextFocusedThreadAfterPrune, threadsToPrune } from "./CamsMaintenance";
import type { Cams } from "./camsStore";
import { newCamLeaf, splitCam } from "./camsTree";

const ENV_ID = EnvironmentId.make("env-1");
const REMOTE_ENV_ID = EnvironmentId.make("env-remote");

function makeRef(id: string, envId: EnvironmentId = ENV_ID) {
  return scopeThreadRef(envId, ThreadId.make(id));
}

function makeCams(
  id: string,
  threadIds: ReadonlyArray<string | null>,
  envId: EnvironmentId = ENV_ID,
): Cams {
  const first = newCamLeaf(threadIds[0] === null ? null : makeRef(threadIds[0]!, envId), "sky");
  let root = first as Cams["root"];
  let anchorId = first.id;
  for (let i = 1; i < threadIds.length; i++) {
    const ref = threadIds[i] === null ? null : makeRef(threadIds[i]!, envId);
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
  it("nothing is pruned when no environments are live", () => {
    const cams = [makeCams("c1", ["thread-1", "thread-2"])];
    const result = threadsToPrune({
      cams,
      shells: new Map(),
      liveEnvironmentIds: new Set(),
    });
    expect(result).toEqual([]);
  });

  it("threads on offline or non-live remote environments are never pruned", () => {
    const cams = [makeCams("c-remote", ["thread-remote"], REMOTE_ENV_ID)];
    const result = threadsToPrune({
      cams,
      shells: new Map(),
      liveEnvironmentIds: new Set([ENV_ID]),
    });
    expect(result).toEqual([]);
  });

  it("does not prune an absent shell row without authoritative removal confirmation (newly created or unpaged settled)", () => {
    const liveRef = makeRef("thread-live");
    const newlyCreatedRef = makeRef("thread-newly-created");
    const olderSettledRef = makeRef("thread-older-settled");
    const cams = [
      makeCams("c1", ["thread-live", "thread-newly-created", "thread-older-settled", null]),
    ];
    const shells = new Map([[scopedThreadKey(liveRef), { archivedAt: null, deletedAt: null }]]);

    const result = threadsToPrune({
      cams,
      shells,
      liveEnvironmentIds: new Set([ENV_ID]),
      authoritativeStatusByKey: new Map([
        [scopedThreadKey(newlyCreatedRef), "unknown"],
        [scopedThreadKey(olderSettledRef), "alive"],
      ]),
    });
    expect(result).toEqual([]);
  });

  it("prunes an absent shell row when the stream emitted thread.removed (archived or deleted)", () => {
    const archivedViaRemoveRef = makeRef("thread-archived-removed");
    const unpagedSettledRef = makeRef("thread-older-settled");
    const cams = [makeCams("c1", ["thread-archived-removed", "thread-older-settled"])];

    const result = threadsToPrune({
      cams,
      shells: new Map(),
      liveEnvironmentIds: new Set([ENV_ID]),
      removedInShellKeys: new Set([scopedThreadKey(archivedViaRemoveRef)]),
      authoritativeStatusByKey: new Map([[scopedThreadKey(unpagedSettledRef), "alive"]]),
    });
    expect(result).toEqual([scopedThreadKey(archivedViaRemoveRef)]);
  });

  it("prunes an absent shell row when authoritative detail confirms removal", () => {
    const deletedRef = makeRef("thread-confirmed-deleted");
    const cams = [makeCams("c1", ["thread-confirmed-deleted"])];

    const result = threadsToPrune({
      cams,
      shells: new Map(),
      liveEnvironmentIds: new Set([ENV_ID]),
      authoritativeStatusByKey: new Map([[scopedThreadKey(deletedRef), "removed"]]),
    });
    expect(result).toEqual([scopedThreadKey(deletedRef)]);
  });

  it("prunes explicitly archived or deleted shell rows", () => {
    const archivedRef = makeRef("thread-archived");
    const deletedRef = makeRef("thread-deleted");
    const cams = [makeCams("c1", ["thread-archived", "thread-deleted"])];
    const shells = new Map([
      [scopedThreadKey(archivedRef), { archivedAt: "2026-01-01T00:00:00.000Z", deletedAt: null }],
      [scopedThreadKey(deletedRef), { archivedAt: null, deletedAt: "2026-01-02T00:00:00.000Z" }],
    ]);

    const result = threadsToPrune({
      cams,
      shells,
      liveEnvironmentIds: new Set([ENV_ID]),
    });
    expect(result).toEqual([scopedThreadKey(archivedRef), scopedThreadKey(deletedRef)]);
  });

  it("keeps live threads including tag-hidden threads present in unfiltered shell reads", () => {
    const liveRef = makeRef("thread-live");
    const tagHiddenRef = makeRef("thread-tag-hidden");
    const cams = [makeCams("c1", ["thread-live", "thread-tag-hidden"])];
    const shells = new Map([
      [scopedThreadKey(liveRef), { archivedAt: null, deletedAt: null }],
      [scopedThreadKey(tagHiddenRef), { archivedAt: null, deletedAt: null }],
    ]);

    const result = threadsToPrune({
      cams,
      shells,
      liveEnvironmentIds: new Set([ENV_ID]),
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

  it("skips every thread in a multi-thread prune batch before selecting the next focused cam", () => {
    const refA = makeRef("thread-a");
    const refB = makeRef("thread-b");
    const refC = makeRef("thread-c");
    const cams = makeCams("c1", ["thread-a", "thread-b", "thread-c"]);

    expect(
      nextFocusedThreadAfterPrune({
        openCams: cams,
        routeThreadKey: scopedThreadKey(refA),
        prunedThreadKeys: new Set([scopedThreadKey(refA), scopedThreadKey(refB)]),
      }),
    ).toEqual(refC);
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
