/* oxlint-disable t3code/no-mock-soup-in-tests -- isolates CamsMobileGating viewport tests from router */
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { type EnvironmentId, ThreadId } from "@t3tools/contracts";
import { use, useEffect } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../test/render";
import { CamsFrameContext } from "./camsFrameContext";
import { CamsFrameProvider } from "./CamsFrameProvider";
import { CamsSplitButtons } from "./CamsSplitButtons";
import { useCamsStore } from "./camsStore";
import { ThreadCamsBlock } from "./ThreadCamsBlock";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  search: {} as Record<string, unknown>,
}));

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  useNavigate: () => mocks.navigate,
  useSearch: (opts?: { select?: (search: Record<string, unknown>) => unknown }) =>
    opts?.select ? opts.select(mocks.search) : mocks.search,
}));

const ENV_ID = "env-1" as EnvironmentId;
const refA = scopeThreadRef(ENV_ID, ThreadId.make("thread-A"));
const refB = scopeThreadRef(ENV_ID, ThreadId.make("thread-B"));

function FrameProbe({ onMount }: { readonly onMount: () => void }) {
  const frame = use(CamsFrameContext);
  useEffect(() => {
    onMount();
  }, [onMount]);
  return <div data-frame-active={frame !== null ? "true" : "false"} />;
}

describe("Cams mobile gating & frame stability", () => {
  it("hides CamsSplitButtons and ThreadCamsBlock on mobile viewports and shows them on desktop", async () => {
    useCamsStore.setState({ cams: {}, order: [] });
    mocks.search = {};
    const store = useCamsStore.getState();
    const { camsId, camId } = store.createCams(refA, "Cams 1", 1_000);
    store.addCam(camsId, { threadRef: refB, nextTo: camId, side: "right" }, 2_000);

    await page.viewport(390, 844);
    await using screen = await render(
      <div>
        <CamsSplitButtons threadRef={refA} />
        <ThreadCamsBlock threadRef={refA} />
      </div>,
    );

    expect(screen.container.querySelector("[data-cams-split]")).toBeNull();
    expect(screen.container.querySelector("[data-thread-cams-link]")).toBeNull();

    await page.viewport(1280, 800);
    await vi.waitFor(() => {
      expect(screen.container.querySelectorAll("[data-cams-split]")).toHaveLength(2);
      expect(screen.container.querySelector(`[data-thread-cams-link="${camsId}"]`)).not.toBeNull();
    });
  });

  it("bypasses Cams on mobile without unmounting children or deleting persisted Cams", async () => {
    useCamsStore.setState({ cams: {}, order: [] });
    mocks.navigate.mockReset();
    const store = useCamsStore.getState();
    const { camsId, camId } = store.createCams(refA, "Cams 1", 1_000);
    store.addCam(camsId, { threadRef: refB, nextTo: camId, side: "right" }, 2_000);
    mocks.search = { cams: camsId };

    let mountCount = 0;
    const onMount = () => {
      mountCount += 1;
    };

    await page.viewport(1280, 800);
    await using screen = await render(
      <CamsFrameProvider threadRef={refA}>
        <FrameProbe onMount={onMount} />
      </CamsFrameProvider>,
    );

    expect(
      screen.container.querySelector("[data-frame-active]")?.getAttribute("data-frame-active"),
    ).toBe("true");
    expect(mountCount).toBe(1);

    // Resizing down to mobile disables Cams frame without unmounting children or wiping store.
    await page.viewport(390, 844);
    await vi.waitFor(() => {
      expect(
        screen.container.querySelector("[data-frame-active]")?.getAttribute("data-frame-active"),
      ).toBe("false");
    });
    expect(mountCount).toBe(1);
    expect(useCamsStore.getState().cams[camsId]).toBeDefined();
    expect(mocks.navigate).not.toHaveBeenCalled();

    // Resizing back to desktop restores Cams cleanly, still with zero child remounts.
    await page.viewport(1280, 800);
    await vi.waitFor(() => {
      expect(
        screen.container.querySelector("[data-frame-active]")?.getAttribute("data-frame-active"),
      ).toBe("true");
    });
    expect(mountCount).toBe(1);
  });
});
