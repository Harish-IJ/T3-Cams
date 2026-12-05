import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import * as dispatcher from "../shortcuts/dispatcher";
import { registerCamsCommands, splitFromThread } from "./camsCommands";
import { useCamsStore } from "./camsStore";
import { listCams } from "./camsTree";

const ENV = EnvironmentId.make("env-1");
const THREAD_A = scopeThreadRef(ENV, ThreadId.make("thread-a"));
const THREAD_B = scopeThreadRef(ENV, ThreadId.make("thread-b"));

function fakeKeyboardEvent(): KeyboardEvent {
  return {
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  } as unknown as KeyboardEvent;
}

describe("camsCommands", () => {
  beforeEach(() => {
    useCamsStore.setState({ cams: {}, order: [] });
  });

  it("splitFromThread outside a Cams creates one and adds an empty cam", () => {
    const result = splitFromThread({
      threadRef: THREAD_A,
      title: "Fix auth",
      openCamsId: null,
      side: "right",
      now: 1000,
    });

    const entry = useCamsStore.getState().cams[result.camsId];
    expect(entry).toBeDefined();
    expect(entry?.name).toBe("Fix auth");
    expect(result.camCount).toBe(2);
    const cams = listCams(entry!.root);
    expect(cams).toHaveLength(2);
    expect(cams[0]!.id).toBe(result.focusCamId);
    expect(cams[0]!.threadRef).toEqual(THREAD_A);
    expect(cams[1]!.threadRef).toBeNull();
  });

  it("splitFromThread inside a Cams adds an empty cam next to the focused cam", () => {
    const { camsId, camId } = useCamsStore.getState().createCams(THREAD_A, "Workspace", 1000);
    useCamsStore
      .getState()
      .addCam(camsId, { threadRef: THREAD_B, nextTo: camId, side: "right" }, 1001);

    const result = splitFromThread({
      threadRef: THREAD_A,
      title: "Thread A",
      openCamsId: camsId,
      side: "down",
      now: 1002,
    });

    expect(result.camsId).toBe(camsId);
    expect(result.focusCamId).toBe(camId);
    expect(result.camCount).toBe(3);
    const entry = useCamsStore.getState().cams[camsId]!;
    expect(listCams(entry.root)).toHaveLength(3);
    expect(listCams(entry.root).filter((cam) => cam.threadRef === null)).toHaveLength(1);
  });

  it("focus right with no neighbour does nothing", () => {
    const { camsId, camId } = useCamsStore.getState().createCams(THREAD_A, "Solo", 1000);
    const openCam = vi.fn();
    const exitCams = vi.fn();
    using register = vi.spyOn(dispatcher, "registerCommands").mockReturnValue(() => {});

    registerCamsCommands({
      getOpen: () => ({ camsId, focusedCamId: camId }),
      getActiveThread: () => ({ threadRef: THREAD_A, title: "Solo" }),
      openCam,
      exitCams,
    });

    const commands = register.mock.calls[0]![0];
    commands["cams.focusRight"]?.(fakeKeyboardEvent());
    expect(openCam).not.toHaveBeenCalled();
  });

  it("focus right skips an empty cam neighbor to reach the next threaded cam", () => {
    const { camsId, camId: firstCamId } = useCamsStore
      .getState()
      .createCams(THREAD_A, "Skip empty", 1000);
    const { camId: emptyCamId } = useCamsStore
      .getState()
      .addCam(camsId, { threadRef: null, nextTo: firstCamId, side: "right" }, 1001);
    const { camId: thirdCamId } = useCamsStore
      .getState()
      .addCam(camsId, { threadRef: THREAD_B, nextTo: emptyCamId, side: "right" }, 1002);

    const openCam = vi.fn();
    const exitCams = vi.fn();
    using register = vi.spyOn(dispatcher, "registerCommands").mockReturnValue(() => {});

    registerCamsCommands({
      getOpen: () => ({ camsId, focusedCamId: firstCamId }),
      getActiveThread: () => ({ threadRef: THREAD_A, title: "Thread A" }),
      openCam,
      exitCams,
    });

    const commands = register.mock.calls[0]![0];
    commands["cams.focusRight"]?.(fakeKeyboardEvent());
    expect(openCam).toHaveBeenCalledWith(camsId, thirdCamId);
  });

  it("focus right does nothing when only an empty cam neighbor exists", () => {
    const { camsId, camId: firstCamId } = useCamsStore
      .getState()
      .createCams(THREAD_A, "Only empty", 1000);
    useCamsStore
      .getState()
      .addCam(camsId, { threadRef: null, nextTo: firstCamId, side: "right" }, 1001);

    const openCam = vi.fn();
    const exitCams = vi.fn();
    using register = vi.spyOn(dispatcher, "registerCommands").mockReturnValue(() => {});

    registerCamsCommands({
      getOpen: () => ({ camsId, focusedCamId: firstCamId }),
      getActiveThread: () => ({ threadRef: THREAD_A, title: "Thread A" }),
      openCam,
      exitCams,
    });

    const commands = register.mock.calls[0]![0];
    commands["cams.focusRight"]?.(fakeKeyboardEvent());
    expect(openCam).not.toHaveBeenCalled();
  });

  it("closeCam on the focused cam navigates to the next cam before removing the old one", async () => {
    const { camsId, camId: firstCamId } = useCamsStore
      .getState()
      .createCams(THREAD_A, "Pair", 1000);
    const { camId: secondCamId } = useCamsStore
      .getState()
      .addCam(camsId, { threadRef: THREAD_B, nextTo: firstCamId, side: "right" }, 1001);

    let camCountDuringOpen = 0;
    const openCam = vi.fn(() => {
      camCountDuringOpen = listCams(useCamsStore.getState().cams[camsId]!.root).length;
    });
    const exitCams = vi.fn();
    using register = vi.spyOn(dispatcher, "registerCommands").mockReturnValue(() => {});

    registerCamsCommands({
      getOpen: () => ({ camsId, focusedCamId: secondCamId }),
      getActiveThread: () => ({ threadRef: THREAD_B, title: "Thread B" }),
      openCam,
      exitCams,
    });

    const commands = register.mock.calls[0]![0];
    commands["cams.closeCam"]?.(fakeKeyboardEvent());
    await Promise.resolve();

    expect(exitCams).not.toHaveBeenCalled();
    expect(openCam).toHaveBeenCalledWith(camsId, firstCamId);
    expect(camCountDuringOpen).toBe(2);
    expect(listCams(useCamsStore.getState().cams[camsId]!.root)).toHaveLength(1);
  });

  it("toggleMaximize toggles maximizedCamId for the focused cam", () => {
    const { camsId, camId } = useCamsStore.getState().createCams(THREAD_A, "Maximize test", 1000);
    const openCam = vi.fn();
    const exitCams = vi.fn();
    using register = vi.spyOn(dispatcher, "registerCommands").mockReturnValue(() => {});

    registerCamsCommands({
      getOpen: () => ({ camsId, focusedCamId: camId }),
      getActiveThread: () => ({ threadRef: THREAD_A, title: "Maximize test" }),
      openCam,
      exitCams,
    });

    const commands = register.mock.calls[0]![0];
    commands["cams.toggleMaximize"]?.(fakeKeyboardEvent());
    expect(useCamsStore.getState().cams[camsId]!.maximizedCamId).toBe(camId);

    commands["cams.toggleMaximize"]?.(fakeKeyboardEvent());
    expect(useCamsStore.getState().cams[camsId]!.maximizedCamId).toBeNull();
  });

  it("focusNext and focusPrevious cycle across threaded cams with wraparound", () => {
    using register = vi.spyOn(dispatcher, "registerCommands").mockReturnValue(() => {});
    const store = useCamsStore.getState();
    const { camsId, camId: camA } = store.createCams(THREAD_A, "Cycle", 1_000);
    const { camId: emptyCam } = store.addCam(
      camsId,
      { threadRef: null, nextTo: camA, side: "right" },
      1_100,
    );
    const { camId: camB } = store.addCam(
      camsId,
      { threadRef: THREAD_B, nextTo: emptyCam, side: "right" },
      1_200,
    );
    const openCam = vi.fn();
    const exitCams = vi.fn();
    let focusedCamId = camA;

    registerCamsCommands({
      getOpen: () => ({ camsId, focusedCamId }),
      getActiveThread: () => ({ threadRef: THREAD_A, title: "Cycle" }),
      openCam: (id, target) => {
        openCam(id, target);
        if (target) focusedCamId = target;
      },
      exitCams,
    });

    const commands = register.mock.calls[0]![0];
    commands["cams.focusNext"]?.(fakeKeyboardEvent());
    expect(openCam).toHaveBeenLastCalledWith(camsId, camB);

    commands["cams.focusNext"]?.(fakeKeyboardEvent());
    expect(openCam).toHaveBeenLastCalledWith(camsId, camA);

    commands["cams.focusPrevious"]?.(fakeKeyboardEvent());
    expect(openCam).toHaveBeenLastCalledWith(camsId, camB);
  });
});
