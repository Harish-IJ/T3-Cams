import { describe, expect, it } from "vite-plus/test";
import { shouldMountComposer } from "./composerVisibility";

describe("shouldMountComposer", () => {
  it("mounts the composer in always mode even with nothing pending", () => {
    expect(
      shouldMountComposer({
        visibility: "always",
        hasPendingApproval: false,
        hasPendingUserInput: false,
      }),
    ).toBe(true);
  });

  it("hides the composer in pending-only mode with nothing pending", () => {
    expect(
      shouldMountComposer({
        visibility: "pending-only",
        hasPendingApproval: false,
        hasPendingUserInput: false,
      }),
    ).toBe(false);
  });

  it("mounts the composer in pending-only mode for a pending approval", () => {
    expect(
      shouldMountComposer({
        visibility: "pending-only",
        hasPendingApproval: true,
        hasPendingUserInput: false,
      }),
    ).toBe(true);
  });

  it("mounts the composer in pending-only mode for a pending question", () => {
    expect(
      shouldMountComposer({
        visibility: "pending-only",
        hasPendingApproval: false,
        hasPendingUserInput: true,
      }),
    ).toBe(true);
  });

  it("hides the composer in never mode even when approvals or questions are pending", () => {
    expect(
      shouldMountComposer({
        visibility: "never",
        hasPendingApproval: true,
        hasPendingUserInput: true,
      }),
    ).toBe(false);
  });
});
