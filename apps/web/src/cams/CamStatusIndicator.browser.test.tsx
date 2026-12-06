import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { type EnvironmentId, ProjectId, RunId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";

import "~/index.css";
import { act, fakeTimers, render } from "../../test/render";
import { CamStatusIndicator } from "./CamStatusIndicator";

function makeThread(overrides: Partial<EnvironmentThreadShell> = {}): EnvironmentThreadShell {
  return {
    id: ThreadId.make("thread-1"),
    environmentId: "env-1" as EnvironmentId,
    projectId: ProjectId.make("proj-1"),
    title: "Test thread",
    updatedAt: "2026-12-06T00:00:00.000Z",
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    runtime: null,
    remoteWorking: false,
    blockedOnThreadWait: false,
    latestRun: null,
    lastVisitedAt: "2026-12-06T00:00:00.000Z",
    ...overrides,
  } as EnvironmentThreadShell;
}

describe("CamStatusIndicator", () => {
  it("renders idle dot, working wave rings, and bouncing attention indicator", async () => {
    await using screen = await render(
      <CamStatusIndicator color="orange" focused thread={makeThread()} />,
    );

    const host = screen.container.querySelector("[data-cam-indicator-state]");
    expect(host?.getAttribute("data-cam-indicator-state")).toBe("idle");
    expect(screen.container.querySelectorAll("[data-cam-indicator-wave]")).toHaveLength(0);
    expect(screen.container.querySelector("[data-cam-indicator-bell]")).toBeNull();

    await screen.rerender(
      <CamStatusIndicator
        color="orange"
        focused
        thread={makeThread({
          runtime: { status: "running" } as EnvironmentThreadShell["runtime"],
        })}
      />,
    );
    expect(host?.getAttribute("data-cam-indicator-state")).toBe("working");
    expect(screen.container.querySelectorAll("[data-cam-indicator-wave]")).toHaveLength(2);

    await screen.rerender(
      <CamStatusIndicator
        color="orange"
        focused
        thread={makeThread({ hasPendingApprovals: true })}
      />,
    );
    expect(host?.getAttribute("data-cam-indicator-state")).toBe("attention");
    expect(screen.container.querySelector("[data-cam-indicator-dot]")?.className).toContain(
      "animate-cam-bounce",
    );
  });

  it("morphs to a ringing filled bell on completion and clears when unfocused cam is focused", async () => {
    const workingThread = makeThread({
      runtime: { status: "running" } as EnvironmentThreadShell["runtime"],
    });
    const completedThread = makeThread({
      runtime: null,
      latestRun: {
        runId: RunId.make("run-1"),
        status: "completed",
        requestedAt: "2026-12-06T00:00:30.000Z",
        startedAt: "2026-12-06T00:00:31.000Z",
        completedAt: "2026-12-06T00:01:00.000Z",
        assistantMessageId: null,
      },
    });

    await using screen = await render(
      <CamStatusIndicator color="sky" focused={false} thread={workingThread} />,
    );
    expect(
      screen.container
        .querySelector("[data-cam-indicator-state]")
        ?.getAttribute("data-cam-indicator-state"),
    ).toBe("working");

    await screen.rerender(
      <CamStatusIndicator color="sky" focused={false} thread={completedThread} />,
    );
    const host = screen.container.querySelector("[data-cam-indicator-state]");
    expect(host?.getAttribute("data-cam-indicator-state")).toBe("done");
    const bell = screen.container.querySelector("[data-cam-indicator-bell]");
    expect(bell).not.toBeNull();
    expect(bell?.getAttribute("fill")).toBe("currentColor");
    expect(bell?.getAttribute("data-cam-indicator-ringing")).toBe("true");

    await screen.rerender(<CamStatusIndicator color="sky" focused thread={completedThread} />);
    expect(host?.getAttribute("data-cam-indicator-state")).toBe("idle");
    expect(screen.container.querySelector("[data-cam-indicator-bell]")).toBeNull();
  });

  it("rings on a focused cam when it completes and settles back to idle after lingering", async () => {
    using _timers = fakeTimers();
    const workingThread = makeThread({
      runtime: { status: "running" } as EnvironmentThreadShell["runtime"],
    });
    const completedThread = makeThread({
      runtime: null,
      latestRun: {
        runId: RunId.make("run-2"),
        status: "completed",
        requestedAt: "2026-12-06T00:01:30.000Z",
        startedAt: "2026-12-06T00:01:31.000Z",
        completedAt: "2026-12-06T00:02:00.000Z",
        assistantMessageId: null,
      },
    });

    await using screen = await render(
      <CamStatusIndicator color="emerald" focused thread={workingThread} />,
    );

    await screen.rerender(<CamStatusIndicator color="emerald" focused thread={completedThread} />);
    const host = screen.container.querySelector("[data-cam-indicator-state]");
    expect(host?.getAttribute("data-cam-indicator-state")).toBe("done");
    expect(
      screen.container
        .querySelector("[data-cam-indicator-bell]")
        ?.getAttribute("data-cam-indicator-ringing"),
    ).toBe("true");

    await act(() => {
      vi.advanceTimersByTime(1_850);
    });
    expect(host?.getAttribute("data-cam-indicator-state")).toBe("idle");
  });

  it("rings on a focused cam when completedAt lands while still working and work stops later", async () => {
    const initialWorking = makeThread({
      runtime: { status: "running" } as EnvironmentThreadShell["runtime"],
    });
    const completedWhileWorking = makeThread({
      runtime: { status: "running" } as EnvironmentThreadShell["runtime"],
      latestRun: {
        runId: RunId.make("run-3"),
        status: "completed",
        requestedAt: "2026-12-06T00:02:30.000Z",
        startedAt: "2026-12-06T00:02:31.000Z",
        completedAt: "2026-12-06T00:03:00.000Z",
        assistantMessageId: null,
      },
    });
    const finished = makeThread({
      runtime: null,
      latestRun: completedWhileWorking.latestRun,
    });

    await using screen = await render(
      <CamStatusIndicator color="emerald" focused thread={initialWorking} />,
    );
    const host = screen.container.querySelector("[data-cam-indicator-state]");
    expect(host?.getAttribute("data-cam-indicator-state")).toBe("working");

    await screen.rerender(
      <CamStatusIndicator color="emerald" focused thread={completedWhileWorking} />,
    );
    expect(host?.getAttribute("data-cam-indicator-state")).toBe("working");

    await screen.rerender(<CamStatusIndicator color="emerald" focused thread={finished} />);
    expect(host?.getAttribute("data-cam-indicator-state")).toBe("done");
    expect(
      screen.container
        .querySelector("[data-cam-indicator-bell]")
        ?.getAttribute("data-cam-indicator-ringing"),
    ).toBe("true");
  });
});
