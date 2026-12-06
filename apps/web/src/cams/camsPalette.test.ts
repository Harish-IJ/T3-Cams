import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { m } from "../i18n/messages";
import { buildCamsActionItems } from "./camsPalette";
import { type Cams, useCamsStore } from "./camsStore";

const ENV = EnvironmentId.make("env-1");
const THREAD_A = scopeThreadRef(ENV, ThreadId.make("thread-a"));
const THREAD_B = scopeThreadRef(ENV, ThreadId.make("thread-b"));

describe("camsPalette", () => {
  beforeEach(() => {
    useCamsStore.setState({ cams: {}, order: [] });
  });

  it("buildCamsActionItems makes one item per Cams, excludes open Cams, and counts threaded cams", async () => {
    const store = useCamsStore.getState();
    const first = store.createCams(THREAD_A, "Auth refactor", 1000);
    store.addCam(first.camsId, { threadRef: THREAD_B, nextTo: first.camId, side: "right" }, 1001);
    store.addCam(first.camsId, { threadRef: null, nextTo: first.camId, side: "down" }, 1002);
    const second = store.createCams(THREAD_B, "Deploy check", 1003);

    const state = useCamsStore.getState();
    const cams = state.order
      .map((id) => state.cams[id])
      .filter((entry): entry is Cams => entry !== undefined);
    const open = vi.fn();

    const items = buildCamsActionItems(cams, open, m);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      kind: "action",
      value: `cams:${first.camsId}`,
      title: "Auth refactor",
      description: "2 cams",
      searchTerms: ["Auth refactor", "cams"],
    });
    expect(items[1]).toMatchObject({
      kind: "action",
      value: `cams:${second.camsId}`,
      title: "Deploy check",
      description: "1 cam",
      searchTerms: ["Deploy check", "cams"],
    });

    const filtered = buildCamsActionItems(cams, open, m, first.camsId);
    expect(filtered.map((item) => item.value)).toEqual([`cams:${second.camsId}`]);

    await items[0]!.run();
    expect(open).toHaveBeenCalledWith(first.camsId);
  });
});
