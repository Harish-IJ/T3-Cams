import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { type EnvironmentId, ThreadId } from "@t3tools/contracts";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { openCamWithNavigate, parseCamsSearch, resolveOpenCams } from "./camsRoute";
import { useCamsStore } from "./camsStore";

const refA = scopeThreadRef("env-1" as EnvironmentId, ThreadId.make("thread-A"));
const refB = scopeThreadRef("env-1" as EnvironmentId, ThreadId.make("thread-B"));
const refC = scopeThreadRef("env-1" as EnvironmentId, ThreadId.make("thread-C"));

beforeEach(() => {
  useCamsStore.setState({ cams: {}, order: [] });
});

describe("parseCamsSearch", () => {
  it("keeps a non-empty string and trims whitespace", () => {
    expect(parseCamsSearch({ cams: "cams-123" })).toEqual({ cams: "cams-123" });
    expect(parseCamsSearch({ cams: "  cams-456  " })).toEqual({ cams: "cams-456" });
  });

  it("drops empty, whitespace-only, missing, and non-string values", () => {
    expect(parseCamsSearch({})).toEqual({});
    expect(parseCamsSearch({ cams: "" })).toEqual({});
    expect(parseCamsSearch({ cams: "   " })).toEqual({});
    expect(parseCamsSearch({ cams: 42 })).toEqual({});
    expect(parseCamsSearch({ cams: null })).toEqual({});
    expect(parseCamsSearch({ cams: ["a"] })).toEqual({});
  });
});

describe("resolveOpenCams", () => {
  it("returns null when the Cams is missing", () => {
    expect(resolveOpenCams(undefined, scopedThreadKey(refA))).toBeNull();
  });

  it("returns null when the route thread is not in the Cams", () => {
    const store = useCamsStore.getState();
    const { camsId } = store.createCams(refA, "Pair", 1_000);
    const cams = useCamsStore.getState().cams[camsId]!;

    expect(resolveOpenCams(cams, scopedThreadKey(refC))).toBeNull();
  });

  it("returns the cam of the route thread", () => {
    const store = useCamsStore.getState();
    const { camsId, camId: camA } = store.createCams(refA, "Pair", 1_000);
    const { camId: camB } = store.addCam(
      camsId,
      { threadRef: refB, nextTo: camA, side: "right" },
      2_000,
    );
    const cams = useCamsStore.getState().cams[camsId]!;

    expect(resolveOpenCams(cams, scopedThreadKey(refA))).toEqual({
      cams,
      focusedCamId: camA,
    });
    expect(resolveOpenCams(cams, scopedThreadKey(refB))).toEqual({
      cams,
      focusedCamId: camB,
    });
  });
});

describe("openCamWithNavigate", () => {
  it("updates focus only after navigation resolves and leaves focus/maximize intact if navigation rejects", async () => {
    const store = useCamsStore.getState();
    const { camsId, camId: camA } = store.createCams(refA, "Pair", 1_000);
    const { camId: camB } = store.addCam(
      camsId,
      { threadRef: refB, nextTo: camA, side: "right" },
      2_000,
    );
    store.toggleCamMaximized(camsId, camA);

    const failingNavigate = vi.fn(() => Promise.reject(new Error("blocked")));
    await expect(openCamWithNavigate(failingNavigate, camsId, camB)).rejects.toThrow("blocked");
    expect(useCamsStore.getState().cams[camsId]?.lastFocusedCamId).toBe(camA);
    expect(useCamsStore.getState().cams[camsId]?.maximizedCamId).toBe(camA);

    const okNavigate = vi.fn(() => Promise.resolve());
    await openCamWithNavigate(okNavigate, camsId, camB);
    expect(useCamsStore.getState().cams[camsId]?.lastFocusedCamId).toBe(camB);
    expect(useCamsStore.getState().cams[camsId]?.maximizedCamId).toBeNull();
  });
});
