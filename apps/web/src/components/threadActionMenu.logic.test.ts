import { describe, expect, it } from "vite-plus/test";

import type { ContextMenuItem } from "@t3tools/contracts";

import {
  buildSidebarThreadMenuItems,
  buildThreadActionMenuItems,
  type ThreadActionMenuState,
} from "./threadActionMenu.logic";

const baseState: ThreadActionMenuState = {
  canOperate: true,
  branch: null,
  isPinned: false,
  isSettled: false,
  autoSettleEnabled: true,
  isSnoozed: false,
  canSnoozeNow: true,
  isRegeneratingTitle: false,
  isRunning: false,
  hasCompletedRun: true,
  supports: {
    settlement: true,
    autoSettleOptOut: true,
    snooze: true,
    pinning: true,
    titleRegeneration: true,
  },
  snoozePresets: [
    { id: "hour", label: "In 1 hour", whenLabel: "3:00 PM", snoozedUntil: "2026-08-07T15:00:00Z" },
  ],
};

describe("buildThreadActionMenuItems", () => {
  it.each([false, true])(
    "disables both lifecycle directions without permission (reversed: %s)",
    (reversed) => {
      const items = buildThreadActionMenuItems({
        ...baseState,
        canOperate: false,
        isPinned: reversed,
        isSettled: reversed,
        isSnoozed: reversed,
      });
      const expected = reversed
        ? [
            "unpin",
            "unsettle",
            "unsnooze",
            "rename",
            "regenerate-title",
            "auto-settle",
            "archive",
            "delete",
          ]
        : [
            "pin",
            "settle",
            "snooze",
            "rename",
            "regenerate-title",
            "auto-settle",
            "archive",
            "delete",
          ];
      expect(items.filter((item) => item.disabled).map((item) => item.id)).toEqual(expected);
      expect(
        items.find((item) => item.id === "snooze")?.children?.every((child) => child.disabled) ??
          true,
      ).toBe(true);
    },
  );

  it("disables archive, moving and turning into a project while the thread is running", () => {
    const items = buildThreadActionMenuItems({
      ...baseState,
      isRunning: true,
      canTurnIntoProject: true,
      canContinueElsewhere: true,
    });
    expect(items.find((item) => item.id === "archive")?.disabled).toBe(true);
    expect(items.find((item) => item.id === "turn-into-project")?.disabled).toBe(true);
    expect(items.find((item) => item.id === "continue-elsewhere")?.disabled).toBe(true);
  });
  it("the thread menu lists each Cams and New Cams under Add to Cams", () => {
    const items = buildThreadActionMenuItems({
      ...baseState,
      cams: [
        { id: "cams-1", name: "Backend" },
        { id: "cams-2", name: "Frontend" },
      ],
    });
    const camsMenu = items.find((item) => item.id === "cams-menu");
    expect(camsMenu?.label).toBe("Add to Cams");
    expect(camsMenu?.icon).toBe("layout-grid");
    expect(camsMenu?.children).toEqual([
      { id: "cams-add:cams-1", label: "Backend" },
      { id: "cams-add:cams-2", label: "Frontend" },
      { id: "cams-new", label: "New Cams", separatorBefore: true },
    ]);
  });

  it("omits Add to Cams when cams is undefined (e.g. mobile viewports)", () => {
    const items = buildThreadActionMenuItems({ ...baseState, cams: undefined });
    expect(items.find((item) => item.id === "cams-menu")).toBeUndefined();
  });
});

describe("buildSidebarThreadMenuItems", () => {
  it("keeps guest sharing, copying and triage open to read-only clients", () => {
    const items = buildSidebarThreadMenuItems({
      ...baseState,
      canOperate: false,
      canTriage: true,
      grouped: false,
      branch: "main",
      canShareWithGuest: true,
      canContinueElsewhere: true,
      canMoveWorkspace: true,
      confirmsDelete: true,
    });
    const disabled = (list: ReadonlyArray<ContextMenuItem>): string[] =>
      list.flatMap((item) => [
        ...(item.disabled ? [item.id] : []),
        ...disabled(item.children ?? []),
      ]);
    expect(disabled(items)).toEqual([
      "pin",
      "rename",
      "regenerate-title",
      "organize",
      "group",
      "move-workspace",
      "continue-elsewhere",
      "archive",
      "delete",
    ]);
  });

  it("includes Add to Cams in the sidebar row menu and keeps it enabled on read-only clients", () => {
    const items = buildSidebarThreadMenuItems({
      ...baseState,
      canOperate: false,
      confirmsDelete: true,
      cams: [{ id: "cams-1", name: "Cams 1" }],
    });
    const camsMenu = items.find((item) => item.id === "cams-menu");
    expect(camsMenu?.disabled).toBeUndefined();
    expect(camsMenu?.children).toEqual([
      { id: "cams-add:cams-1", label: "Cams 1" },
      { id: "cams-new", label: "New Cams", separatorBefore: true },
    ]);
  });
});
