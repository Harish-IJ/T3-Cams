/* oxlint-disable t3code/no-mock-soup-in-tests -- isolates CamsGrid layout tests from router and full ChatView */
import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { type EnvironmentId, ProjectId, type ScopedThreadRef, ThreadId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../test/render";
import { m } from "../i18n/messages";
import { CAM_COLOR_STYLES } from "./camColors";
import { CamsGrid } from "./CamsGrid";
import { useCamsStore } from "./camsStore";
import { type CamSplit, listCams } from "./camsTree";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  handleNewThread: vi.fn(async () => null),
  titles: new Map<string, string>(),
}));

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  useNavigate: () => mocks.navigate,
}));

vi.mock("../components/ChatView", () => ({
  default: (props: { threadId: string; hideComposer?: boolean }) => (
    <div
      data-testid={`stub-chat-${props.threadId}`}
      data-hide-composer={String(props.hideComposer ?? false)}
    >
      <span>ChatView:{props.threadId}</span>
      <button type="button">Inner action {props.threadId}</button>
      <div
        data-testid={`stub-scroll-${props.threadId}`}
        style={{ height: "80px", overflowY: "auto" }}
      >
        <div style={{ height: "400px" }} />
      </div>
    </div>
  ),
}));

vi.mock("../state/entities", () => ({
  readThreadShell: (ref: ScopedThreadRef) => ({
    id: ref.threadId,
    environmentId: ref.environmentId,
    projectId: ProjectId.make("proj-1"),
    title: mocks.titles.get(ref.threadId) ?? ref.threadId,
  }),
  useQuietThreadShell: (ref: ScopedThreadRef | null) => {
    if (!ref) return null;
    const title = mocks.titles.get(ref.threadId) ?? ref.threadId;
    return {
      id: ref.threadId,
      environmentId: ref.environmentId,
      projectId: ProjectId.make("proj-1"),
      title,
      updatedAt: "2026-12-01T12:00:00.000Z",
      hasPendingApprovals: false,
      hasPendingUserInput: false,
      pendingSubagentRequest: null,
      pendingGuestMessageCount: 0,
      runtime: null,
      remoteWorking: false,
      blockedOnThreadWait: false,
    };
  },
  useProject: () => ({
    id: ProjectId.make("proj-1"),
    environmentId: "env-1" as EnvironmentId,
    title: "T3-Cams",
  }),
  useVisibleThreadShells: () => [],
  useTimelineVisibleTurnItems: () => [],
  useThreadProjection: () => null,
}));

vi.mock("../hooks/useHandleNewThread", () => ({
  useHandleNewThread: () => ({
    defaultProjectRef: scopeProjectRef("env-1" as EnvironmentId, ProjectId.make("proj-1")),
    handleNewThread: mocks.handleNewThread,
  }),
}));

const ENV_ID = "env-1" as EnvironmentId;
const refA = scopeThreadRef(ENV_ID, ThreadId.make("thread-A"));
const refB = scopeThreadRef(ENV_ID, ThreadId.make("thread-B"));
const refC = scopeThreadRef(ENV_ID, ThreadId.make("thread-C"));
const refD = scopeThreadRef(ENV_ID, ThreadId.make("thread-D"));

function makeSizedContainer(widthPx: number, heightPx = 600): HTMLDivElement {
  const container = document.createElement("div");
  container.style.width = `${widthPx}px`;
  container.style.height = `${heightPx}px`;
  container.style.display = "flex";
  container.style.flexDirection = "column";
  return container;
}

async function setup(viewportWidth = 1280, viewportHeight = 800) {
  await page.viewport(viewportWidth, viewportHeight);
  useCamsStore.setState({ cams: {}, order: [] });
  mocks.navigate.mockReset();
  mocks.handleNewThread.mockReset();
  mocks.titles.clear();
  mocks.titles.set("thread-A", "Thread Alpha");
  mocks.titles.set("thread-B", "Thread Beta");
  mocks.titles.set("thread-C", "Thread Gamma");
  mocks.titles.set("thread-D", "Thread Delta");
}

describe("CamsGrid", () => {
  it("renders one stable chat view per cam and preserves scroll position when switching focus", async () => {
    await setup();
    const store = useCamsStore.getState();
    const { camsId, camId: camA } = store.createCams(refA, "Pair", 1_000);
    const { camId: camB } = store.addCam(
      camsId,
      { threadRef: refB, nextTo: camA, side: "right", color: "emerald" },
      2_000,
    );

    const container = makeSizedContainer(1200);
    await using screen = await render(
      <CamsGrid camsId={camsId} focusedCamId={camA} hostRef={refA} />,
      { container },
    );

    const cellA = screen.container.querySelector(`[data-cam-cell="${camA}"]`);
    const cellB = screen.container.querySelector(`[data-cam-cell="${camB}"]`);
    expect(cellA).not.toBeNull();
    expect(cellB).not.toBeNull();

    const chatA = cellA?.querySelector('[data-testid="stub-chat-thread-A"]');
    const chatB = cellB?.querySelector('[data-testid="stub-chat-thread-B"]');
    expect(chatA?.getAttribute("data-hide-composer")).toBe("true");
    expect(chatB?.getAttribute("data-hide-composer")).toBe("true");

    const scrollA = cellA!.querySelector<HTMLDivElement>('[data-testid="stub-scroll-thread-A"]')!;
    const scrollB = cellB!.querySelector<HTMLDivElement>('[data-testid="stub-scroll-thread-B"]')!;
    scrollA.scrollTop = 120;
    scrollB.scrollTop = 180;

    await screen.rerender(<CamsGrid camsId={camsId} focusedCamId={camB} hostRef={refB} />);

    expect(
      screen.container.querySelector(
        `[data-cam-cell="${camA}"] [data-testid="stub-scroll-thread-A"]`,
      ),
    ).toBe(scrollA);
    expect(
      screen.container.querySelector(
        `[data-cam-cell="${camB}"] [data-testid="stub-scroll-thread-B"]`,
      ),
    ).toBe(scrollB);
    expect(scrollA.scrollTop).toBe(120);
    expect(scrollB.scrollTop).toBe(180);
    expect(
      screen.container
        .querySelector('[data-testid="stub-chat-thread-A"]')
        ?.getAttribute("data-hide-composer"),
    ).toBe("true");
    expect(
      screen.container
        .querySelector('[data-testid="stub-chat-thread-B"]')
        ?.getAttribute("data-hide-composer"),
    ).toBe("true");
  });

  it("shows active color highlight on the focused cam and updates color via the color picker", async () => {
    await setup();
    const store = useCamsStore.getState();
    const { camsId, camId: camA } = store.createCams(refA, "Pair", 1_000);
    store.setCamColor(camsId, camA, "sky");
    store.addCam(camsId, { threadRef: refB, nextTo: camA, side: "right", color: "amber" }, 2_000);

    await using screen = await render(
      <CamsGrid camsId={camsId} focusedCamId={camA} hostRef={refA} />,
      { container: makeSizedContainer(1200) },
    );

    const cellA = screen.container.querySelector(`[data-cam-cell="${camA}"]`)!;
    expect(cellA.getAttribute("data-cam-focused")).toBe("true");
    expect(cellA.getAttribute("data-cam-color")).toBe("sky");
    const activeBorder = cellA.querySelector(`[data-cam-active-border="${camA}"]`);
    expect(activeBorder?.className).toContain(CAM_COLOR_STYLES.sky.activeBorderClass);

    const colorTrigger = screen.container.querySelector<HTMLButtonElement>(
      `[data-cam-color-trigger="${camA}"]`,
    )!;
    await userEvent.click(colorTrigger);

    const limeOption = page.getByRole("button", { name: m(CAM_COLOR_STYLES.lime.label) });
    await expect.element(limeOption).toBeVisible();
    await userEvent.click(limeOption);

    await vi.waitFor(() => {
      const updatedCam = listCams(useCamsStore.getState().cams[camsId]!.root).find(
        (cam) => cam.id === camA,
      );
      expect(updatedCam?.color).toBe("lime");
    });

    expect(cellA.getAttribute("data-cam-color")).toBe("lime");
    expect(cellA.querySelector(`[data-cam-active-border="${camA}"]`)?.className).toContain(
      CAM_COLOR_STYLES.lime.activeBorderClass,
    );
  });

  it("navigates to focus when clicking an unfocused cell header", async () => {
    await setup();
    const store = useCamsStore.getState();
    const { camsId, camId: camA } = store.createCams(refA, "Pair", 1_000);
    const { camId: camB } = store.addCam(
      camsId,
      { threadRef: refB, nextTo: camA, side: "right" },
      2_000,
    );

    await using screen = await render(
      <CamsGrid camsId={camsId} focusedCamId={camA} hostRef={refA} />,
      { container: makeSizedContainer(1200) },
    );

    const headerB = screen.container.querySelector<HTMLElement>(`[data-cam-header="${camB}"]`)!;
    await userEvent.click(headerB);

    expect(mocks.navigate).toHaveBeenCalledWith({
      to: "/$environmentId/$threadId",
      params: { environmentId: ENV_ID, threadId: refB.threadId },
      search: { cams: camsId },
    });
  });

  it("does not move focus when clicking a button inside an unfocused cell", async () => {
    await setup();
    const store = useCamsStore.getState();
    const { camsId, camId: camA } = store.createCams(refA, "Pair", 1_000);
    store.addCam(camsId, { threadRef: refB, nextTo: camA, side: "right" }, 2_000);

    await using screen = await render(
      <CamsGrid camsId={camsId} focusedCamId={camA} hostRef={refA} />,
      { container: makeSizedContainer(1200) },
    );

    await userEvent.click(screen.getByRole("button", { name: "Inner action thread-B" }));
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it("shows New thread in an empty cam", async () => {
    await setup();
    const store = useCamsStore.getState();
    const { camsId, camId: camA } = store.createCams(refA, "Pair", 1_000);
    store.addCam(camsId, { threadRef: null, nextTo: camA, side: "right" }, 2_000);

    await using screen = await render(
      <CamsGrid camsId={camsId} focusedCamId={camA} hostRef={refA} />,
      { container: makeSizedContainer(1200) },
    );

    await expect.element(screen.getByRole("button", { name: "New thread" })).toBeVisible();
  });

  it("shows the tab fallback when a 1000px grid has 4 cams in a row", async () => {
    await setup();
    const store = useCamsStore.getState();
    const { camsId, camId: camA } = store.createCams(refA, "Quad", 1_000);
    const { camId: camB } = store.addCam(
      camsId,
      { threadRef: refB, nextTo: camA, side: "right" },
      2_000,
    );
    const { camId: camC } = store.addCam(
      camsId,
      { threadRef: refC, nextTo: camB, side: "right" },
      3_000,
    );
    store.addCam(camsId, { threadRef: refD, nextTo: camC, side: "right" }, 4_000);
    // Normalize to 4 equal columns (250px each < 320px CAM_MIN_WIDTH_PX)
    const root = useCamsStore.getState().cams[camsId]!.root;
    if (root.kind === "split") {
      store.setSplitSizes(camsId, root.id, [25, 25, 25, 25]);
    }

    await using screen = await render(
      <CamsGrid camsId={camsId} focusedCamId={camA} hostRef={refA} />,
      { container: makeSizedContainer(1000) },
    );

    await vi.waitFor(() => {
      expect(screen.container.querySelector('[data-cams-tab-fallback="true"]')).not.toBeNull();
    });
    expect(screen.container.querySelectorAll('[role="tab"]')).toHaveLength(4);
    expect(screen.container.querySelectorAll("[data-cam-cell]")).toHaveLength(1);
    expect(screen.container.querySelector('[data-testid="stub-chat-thread-A"]')).not.toBeNull();
  });

  it("maximizes a cam full-size as primary on click and restores the split grid", async () => {
    await setup();
    const store = useCamsStore.getState();
    const { camsId, camId: camA } = store.createCams(refA, "Pair", 1_000);
    const { camId: camB } = store.addCam(
      camsId,
      { threadRef: refB, nextTo: camA, side: "right" },
      2_000,
    );

    await using screen = await render(
      <CamsGrid camsId={camsId} focusedCamId={camA} hostRef={refA} />,
      { container: makeSizedContainer(1000) },
    );

    expect(screen.container.querySelectorAll("[data-cam-cell]")).toHaveLength(2);
    const stubChatABefore = screen.container.querySelector('[data-testid="stub-chat-thread-A"]');
    const stubChatBBefore = screen.container.querySelector('[data-testid="stub-chat-thread-B"]');
    const scrollABefore = screen.container.querySelector<HTMLElement>(
      '[data-testid="stub-scroll-thread-A"]',
    )!;
    scrollABefore.scrollTop = 120;

    // Clicking Maximize on the unfocused cam B maximizes it and navigates to make it primary.
    const headerB = screen.container.querySelector(`[data-cam-header="${camB}"]`)!;
    const maximizeBtnB = headerB.querySelector<HTMLButtonElement>(
      'button[aria-label="Maximize cam"]',
    )!;
    await userEvent.click(maximizeBtnB);

    expect(mocks.navigate).toHaveBeenCalledWith({
      to: "/$environmentId/$threadId",
      params: { environmentId: ENV_ID, threadId: refB.threadId },
      search: { cams: camsId },
    });

    await screen.rerender(<CamsGrid camsId={camsId} focusedCamId={camB} hostRef={refB} />);

    await vi.waitFor(() => {
      const visibleCells = screen.container.querySelectorAll(
        '[data-cam-cell][data-cam-hidden="false"]',
      );
      expect(visibleCells).toHaveLength(1);
      expect(visibleCells[0]?.getAttribute("data-cam-cell")).toBe(camB);
      expect(visibleCells[0]?.getAttribute("data-cam-focused")).toBe("true");
      expect(
        screen.container
          .querySelector(`[data-cam-cell="${camA}"]`)
          ?.getAttribute("data-cam-hidden"),
      ).toBe("true");
    });

    // Both ChatView instances stay mounted (no remount across maximize).
    expect(screen.container.querySelector('[data-testid="stub-chat-thread-A"]')).toBe(
      stubChatABefore,
    );
    expect(screen.container.querySelector('[data-testid="stub-chat-thread-B"]')).toBe(
      stubChatBBefore,
    );

    const maximizedWidth = screen.container
      .querySelector(`[data-cam-cell="${camB}"]`)!
      .getBoundingClientRect().width;
    expect(maximizedWidth).toBeGreaterThan(950);

    const restoreBtn = screen.container.querySelector<HTMLButtonElement>(
      `[data-cam-header="${camB}"] button[aria-label="Restore cam"]`,
    )!;
    await userEvent.click(restoreBtn);

    await vi.waitFor(() => {
      expect(
        screen.container.querySelectorAll('[data-cam-cell][data-cam-hidden="false"]'),
      ).toHaveLength(2);
    });
    expect(screen.container.querySelector('[data-testid="stub-chat-thread-A"]')).toBe(
      stubChatABefore,
    );
    expect(scrollABefore.scrollTop).toBe(120);
  });

  it("displays EmptyCam when clicking an empty cam tab in narrow mode", async () => {
    await setup();
    const store = useCamsStore.getState();
    const { camsId, camId: camA } = store.createCams(refA, "Narrow", 1_000);
    const { camId: emptyCamId } = store.addCam(
      camsId,
      { threadRef: null, nextTo: camA, side: "right" },
      2_000,
    );

    await using screen = await render(
      <CamsGrid camsId={camsId} focusedCamId={camA} hostRef={refA} />,
      { container: makeSizedContainer(500) },
    );

    await vi.waitFor(() => {
      expect(screen.container.querySelector('[data-cams-tab-fallback="true"]')).not.toBeNull();
    });

    const emptyTab = screen.container.querySelector<HTMLButtonElement>(
      `[data-cam-tab="${emptyCamId}"]`,
    )!;
    await userEvent.click(emptyTab);

    await vi.waitFor(() => {
      expect(screen.container.querySelector(`[data-empty-cam="${emptyCamId}"]`)).not.toBeNull();
    });
    expect(screen.container.querySelector('[data-testid="stub-chat-thread-A"]')).toBeNull();
    // Maximize button is hidden in narrow tab mode.
    expect(screen.container.querySelector('button[aria-label="Maximize cam"]')).toBeNull();
  });

  it("rearranges cams via header drag onto a cell zone and outer grid edge", async () => {
    await setup();
    const store = useCamsStore.getState();
    const { camsId, camId: camA } = store.createCams(refA, "Trio", 1_000);
    const { camId: camB } = store.addCam(
      camsId,
      { threadRef: refB, nextTo: camA, side: "right" },
      2_000,
    );
    const { camId: camC } = store.addCam(
      camsId,
      { threadRef: refC, nextTo: camB, side: "right" },
      3_000,
    );

    await using screen = await render(
      <CamsGrid camsId={camsId} focusedCamId={camA} hostRef={refA} />,
      { container: makeSizedContainer(1200) },
    );

    // Drag camA header onto camC center -> swaps A and C in place.
    const headerA = screen.container.querySelector<HTMLElement>(`[data-cam-header="${camA}"]`)!;
    expect(headerA.getAttribute("draggable")).toBe("true");
    const dt1 = new DataTransfer();
    headerA.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: dt1 }));

    await vi.waitFor(() => {
      expect(
        screen.container.querySelector(`[data-cam-rearrange-overlay="${camC}"]`),
      ).not.toBeNull();
      expect(screen.container.querySelector('[data-cams-grid-edge-drop="bottom"]')).not.toBeNull();
    });

    const overlayC = screen.container.querySelector<HTMLElement>(
      `[data-cam-rearrange-overlay="${camC}"]`,
    )!;
    const rectC = overlayC.getBoundingClientRect();
    const centerX = rectC.left + rectC.width / 2;
    const centerY = rectC.top + rectC.height / 2;
    overlayC.dispatchEvent(
      new DragEvent("dragover", {
        bubbles: true,
        cancelable: true,
        clientX: centerX,
        clientY: centerY,
        dataTransfer: dt1,
      }),
    );
    overlayC.dispatchEvent(
      new DragEvent("drop", {
        bubbles: true,
        cancelable: true,
        clientX: centerX,
        clientY: centerY,
        dataTransfer: dt1,
      }),
    );

    await vi.waitFor(() => {
      expect(listCams(useCamsStore.getState().cams[camsId]!.root).map((c) => c.id)).toEqual([
        camC,
        camB,
        camA,
      ]);
    });

    // Drag camA header onto the bottom outer edge -> spans camA full-width below row[C, B].
    const headerAAfter = screen.container.querySelector<HTMLElement>(
      `[data-cam-header="${camA}"]`,
    )!;
    const dt2 = new DataTransfer();
    headerAAfter.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: dt2 }));

    await vi.waitFor(() => {
      expect(screen.container.querySelector('[data-cams-grid-edge-drop="bottom"]')).not.toBeNull();
    });

    const bottomStrip = screen.container.querySelector<HTMLElement>(
      '[data-cams-grid-edge-drop="bottom"]',
    )!;
    bottomStrip.dispatchEvent(
      new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt2 }),
    );
    bottomStrip.dispatchEvent(
      new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt2 }),
    );

    await vi.waitFor(() => {
      const root = useCamsStore.getState().cams[camsId]!.root as CamSplit;
      expect(root.kind).toBe("split");
      expect(root.direction).toBe("column");
      expect(root.children[1]?.kind).toBe("cam");
      if (root.children[1]?.kind === "cam") {
        expect(root.children[1].id).toBe(camA);
      }
    });
  });

  it("rearranges cams via the keyboard-accessible header move menu", async () => {
    await setup();
    const store = useCamsStore.getState();
    const { camsId, camId: camA } = store.createCams(refA, "Pair", 1_000);
    const { camId: camB } = store.addCam(
      camsId,
      { threadRef: refB, nextTo: camA, side: "right" },
      2_000,
    );

    await using screen = await render(
      <CamsGrid camsId={camsId} focusedCamId={camA} hostRef={refA} />,
      { container: makeSizedContainer(1000) },
    );

    const moveTriggerA = screen.container.querySelector<HTMLButtonElement>(
      `[data-cam-move-trigger="${camA}"]`,
    )!;
    await userEvent.click(moveTriggerA);

    const moveRightItem = await page.getByRole("menuitem", { name: "Move to right" }).element();
    await userEvent.click(moveRightItem);

    await vi.waitFor(() => {
      expect(listCams(useCamsStore.getState().cams[camsId]!.root).map((c) => c.id)).toEqual([
        camB,
        camA,
      ]);
    });
  });
});
