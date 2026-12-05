import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { BellIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { hasUnseenCompletion, resolveSidebarThreadStatus } from "../components/Sidebar.logic";
import { cn } from "../lib/utils";
import { CAM_COLOR_STYLES, type CamColor } from "./camColors";

export type CamIndicatorState = "idle" | "working" | "attention" | "done";

/** Linger after the 620ms completion chime/shake before a focused cam returns to its dot. */
const FOCUSED_DONE_LINGER_MS = 1_800;

interface CompletionTracker {
  readonly threadKey: string | null;
  readonly prevCompletedAt: string | null;
  readonly liveCompletedAt: string | null;
  readonly ringNonce: number;
  readonly wasFocused: boolean;
  readonly dismissedCompletedAt: string | null;
}

export function resolveCamThreadActivity(thread: EnvironmentThreadShell | null): {
  readonly needsAttention: boolean;
  readonly isWorking: boolean;
  readonly completedAt: string | null;
} {
  if (!thread) {
    return { needsAttention: false, isWorking: false, completedAt: null };
  }
  const status = resolveSidebarThreadStatus(thread);
  const needsAttention = status === "approval" || status === "input" || status === "request";
  const isWorking =
    status === "working" ||
    status === "preparing" ||
    (status === "waiting" && thread.runtime?.status === "running");
  const completedAt =
    thread.latestRun?.completedAt &&
    thread.latestRun.status !== "interrupted" &&
    thread.latestRun.status !== "cancelled" &&
    thread.latestRun.status !== "failed"
      ? thread.latestRun.completedAt
      : null;

  return { needsAttention, isWorking, completedAt };
}

export interface CamStatusIndicatorProps {
  readonly color: CamColor;
  readonly focused: boolean;
  readonly thread: EnvironmentThreadShell | null;
  readonly variant?: "header" | "sidebar";
}

export function CamStatusIndicator({
  color,
  focused,
  thread,
  variant = "header",
}: CamStatusIndicatorProps) {
  const colorStyle = CAM_COLOR_STYLES[color];
  const threadKey = thread ? `${thread.environmentId}:${thread.id}` : null;
  const { needsAttention, isWorking, completedAt } = resolveCamThreadActivity(thread);

  const [tracker, setTracker] = useState<CompletionTracker>(() => ({
    threadKey,
    prevCompletedAt: completedAt,
    liveCompletedAt: null,
    ringNonce: 0,
    wasFocused: focused,
    dismissedCompletedAt: null,
  }));

  let active = tracker;
  if (tracker.threadKey !== threadKey) {
    active = {
      threadKey,
      prevCompletedAt: completedAt,
      liveCompletedAt: null,
      ringNonce: 0,
      wasFocused: focused,
      dismissedCompletedAt: null,
    };
    setTracker(active);
  } else {
    let next = tracker;
    if (isWorking && next.liveCompletedAt !== null) {
      next = { ...next, liveCompletedAt: null };
    }
    if (completedAt !== null && completedAt !== next.prevCompletedAt) {
      next = {
        ...next,
        prevCompletedAt: completedAt,
        liveCompletedAt: completedAt,
        ringNonce: next.ringNonce + 1,
        dismissedCompletedAt: null,
      };
    } else if (completedAt === null && next.prevCompletedAt !== null) {
      next = { ...next, prevCompletedAt: null };
    }
    if (focused !== next.wasFocused) {
      next = focused
        ? {
            ...next,
            wasFocused: true,
            liveCompletedAt: null,
            dismissedCompletedAt: completedAt ?? next.dismissedCompletedAt,
          }
        : { ...next, wasFocused: false };
    }
    if (next !== tracker) {
      active = next;
      setTracker(next);
    }
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- auto-dismiss timer returns a focused cam's completion bell to its dot after the chime lingers
  useEffect(() => {
    if (!focused || active.liveCompletedAt === null) return;
    const completedToDismiss = active.liveCompletedAt;
    const timer = window.setTimeout(() => {
      setTracker((current) =>
        current.liveCompletedAt === completedToDismiss
          ? {
              ...current,
              liveCompletedAt: null,
              dismissedCompletedAt: completedToDismiss,
            }
          : current,
      );
    }, FOCUSED_DONE_LINGER_MS);
    return () => window.clearTimeout(timer);
  }, [active.liveCompletedAt, focused]);

  const unseenUnfocusedDone =
    !focused &&
    thread !== null &&
    completedAt !== null &&
    active.dismissedCompletedAt !== completedAt &&
    hasUnseenCompletion(thread);

  const isDone = active.liveCompletedAt !== null || unseenUnfocusedDone;
  const shouldRing = isDone && active.liveCompletedAt !== null && active.ringNonce > 0;

  const indicatorState: CamIndicatorState = needsAttention
    ? "attention"
    : isWorking
      ? "working"
      : isDone
        ? "done"
        : "idle";

  const isSidebar = variant === "sidebar";

  return (
    <span
      aria-hidden
      data-cam-indicator-state={indicatorState}
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center",
        isSidebar ? "size-3.5" : "size-4",
        colorStyle.textClass,
      )}
    >
      {indicatorState === "working" ? (
        <>
          <span
            data-cam-indicator-wave="1"
            className={cn(
              "pointer-events-none absolute rounded-full border border-current motion-safe:animate-cam-wave motion-reduce:hidden",
              isSidebar ? "size-2" : "size-2.5",
            )}
          />
          <span
            data-cam-indicator-wave="2"
            style={{ animationDelay: "550ms" }}
            className={cn(
              "pointer-events-none absolute rounded-full border border-current motion-safe:animate-cam-wave motion-reduce:hidden",
              isSidebar ? "size-2" : "size-2.5",
            )}
          />
        </>
      ) : null}

      <span
        data-cam-indicator-dot=""
        className={cn(
          "rounded-full transition-[transform,opacity,box-shadow] duration-200 ease-out",
          isSidebar ? "size-2" : "size-2.5",
          colorStyle.dotClass,
          !isSidebar &&
            focused &&
            indicatorState !== "done" &&
            cn("ring-2 ring-offset-1 ring-offset-background", colorStyle.activeRingClass),
          indicatorState === "attention" && "motion-safe:animate-cam-bounce",
          indicatorState === "done" ? "scale-0 opacity-0" : "scale-100 opacity-100",
        )}
      />

      {indicatorState === "done" ? (
        <BellIcon
          key={shouldRing ? active.ringNonce : "resting"}
          data-cam-indicator-bell=""
          data-cam-indicator-ringing={shouldRing ? "true" : "false"}
          fill="currentColor"
          strokeWidth={1.75}
          className={cn(
            "absolute origin-[50%_15%]",
            isSidebar ? "size-3" : "size-3.5",
            shouldRing && "motion-safe:animate-cam-bell-ring",
          )}
        />
      ) : null}
    </span>
  );
}
