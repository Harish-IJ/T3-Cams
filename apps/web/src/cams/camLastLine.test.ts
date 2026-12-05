import { MessageId, RunId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import type { TimelineEntry, WorkLogEntry } from "../session-logic";
import { lastPrintedLine } from "./camLastLine";

const RUN_1 = RunId.make("run-1");
const RUN_2 = RunId.make("run-2");

function userEntry(id: string, text: string): TimelineEntry {
  return {
    id,
    kind: "message",
    createdAt: "2026-01-01T00:00:00.000Z",
    message: {
      id: MessageId.make(id),
      role: "user",
      text,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      streaming: false,
      runId: null,
    },
  };
}

function assistantEntry(
  id: string,
  text: string,
  options?: { readonly streaming?: boolean; readonly runId?: RunId },
): TimelineEntry {
  return {
    id,
    kind: "message",
    createdAt: "2026-01-01T00:00:01.000Z",
    message: {
      id: MessageId.make(id),
      role: "assistant",
      text,
      createdAt: "2026-01-01T00:00:01.000Z",
      updatedAt: "2026-01-01T00:00:01.000Z",
      streaming: options?.streaming ?? false,
      runId: options?.runId ?? RUN_1,
    },
  };
}

function workEntry(id: string, entry: Partial<WorkLogEntry>): TimelineEntry {
  return {
    id,
    kind: "work",
    createdAt: "2026-01-01T00:00:02.000Z",
    entry: {
      id,
      createdAt: "2026-01-01T00:00:02.000Z",
      label: "Tool",
      tone: "tool",
      runId: RUN_1,
      ...entry,
    },
  };
}

describe("lastPrintedLine", () => {
  it("returns null for empty entries or user-only turns", () => {
    expect(lastPrintedLine([])).toBeNull();
    expect(lastPrintedLine([userEntry("u1", "Hello")])).toBeNull();
  });

  it("returns the last non-empty trimmed line of the latest assistant message", () => {
    const entries = [
      userEntry("u1", "Check tests"),
      assistantEntry("a1", "Running checks...\n\n  All 42 tests passed.  \n   \n"),
    ];
    expect(lastPrintedLine(entries)).toBe("All 42 tests passed.");
  });

  it("reads streaming assistant text", () => {
    const entries = [
      userEntry("u1", "Summarize"),
      assistantEntry("a1", "Line one\nLine two in progress", { streaming: true }),
    ];
    expect(lastPrintedLine(entries)).toBe("Line two in progress");
  });

  it("falls back to an earlier assistant message in the same turn when the newest is blank", () => {
    const entries = [
      userEntry("u1", "Do work"),
      assistantEntry("a1", "Step 1 complete"),
      assistantEntry("a2", "   \n\t\n  "),
    ];
    expect(lastPrintedLine(entries)).toBe("Step 1 complete");
  });

  it("prefers assistant text over tool activity in the same turn", () => {
    const entries = [
      userEntry("u1", "Run tests"),
      assistantEntry("a1", "Starting test suite"),
      workEntry("w1", {
        itemType: "command_execution",
        command: "pnpm test",
        toolLifecycleStatus: "inProgress",
      }),
    ];
    expect(lastPrintedLine(entries)).toBe("Starting test suite");
  });

  it("falls back to current tool activity when no assistant text exists yet", () => {
    const commandEntries = [
      userEntry("u1", "Run tests"),
      workEntry("w1", {
        itemType: "command_execution",
        command: "pnpm test",
        toolLifecycleStatus: "inProgress",
      }),
    ];
    expect(lastPrintedLine(commandEntries)).toBe("Running pnpm");

    const editEntries = [
      userEntry("u2", "Edit file"),
      workEntry("w2", {
        itemType: "file_change",
        changedFiles: ["/Users/dev/repo/apps/web/src/index.ts"],
        toolLifecycleStatus: "inProgress",
      }),
    ];
    expect(lastPrintedLine(editEntries, "/Users/dev/repo")).toBe(
      "Editing repo/apps/web/src/index.ts",
    );
  });

  it("returns null after a new user message before the assistant responds", () => {
    const entries = [
      userEntry("u1", "First turn"),
      assistantEntry("a1", "Old reply", { runId: RUN_1 }),
      userEntry("u2", "Second turn"),
    ];
    expect(lastPrintedLine(entries)).toBeNull();
  });

  it("shows the latest turn's assistant reply when a second turn has responded", () => {
    const entries = [
      userEntry("u1", "First turn"),
      assistantEntry("a1", "Old reply", { runId: RUN_1 }),
      userEntry("u2", "Second turn"),
      assistantEntry("a2", "New reply", { runId: RUN_2 }),
    ];
    expect(lastPrintedLine(entries)).toBe("New reply");
  });
});
