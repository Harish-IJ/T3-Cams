import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { CAM_COLORS, isCamColor, pickRandomCamColor } from "./camColors";
import {
  type CamSplit,
  closeCam,
  findCamByThread,
  layoutRects,
  listCams,
  moveCam,
  moveCamToEdge,
  neighborCam,
  newCamLeaf,
  setSplitSizes,
  splitCam,
  updateCam,
} from "./camsTree";

const envId = EnvironmentId.make("env-1");
const makeThreadRef = (id: string) => scopeThreadRef(envId, ThreadId.make(id));

describe("camColors", () => {
  it("validates cam colors with isCamColor", () => {
    for (const color of CAM_COLORS) {
      expect(isCamColor(color)).toBe(true);
    }
    expect(isCamColor("not-a-color")).toBe(false);
    expect(isCamColor(42)).toBe(false);
    expect(isCamColor(null)).toBe(false);
  });

  it("pickRandomCamColor prefers unused colors and falls back when all colors are used", () => {
    const used = CAM_COLORS.slice(0, -1);
    const remaining = CAM_COLORS[CAM_COLORS.length - 1]!;

    expect(pickRandomCamColor(used, () => 0)).toBe(remaining);
    expect(pickRandomCamColor(used, () => 0.99)).toBe(remaining);

    expect(pickRandomCamColor(CAM_COLORS, () => 0)).toBe(CAM_COLORS[0]);
    expect(pickRandomCamColor(CAM_COLORS, () => 0.99)).toBe(remaining);
  });
});

describe("camsTree", () => {
  it("splitting a lone cam right makes a row split with sizes 50/50", () => {
    const a = newCamLeaf(makeThreadRef("t-a"), "sky");
    const b = newCamLeaf(makeThreadRef("t-b"), "emerald");

    const tree = splitCam(a, a.id, "right", b);

    expect(tree.kind).toBe("split");
    const split = tree as CamSplit;
    expect(split.direction).toBe("row");
    expect(split.children).toEqual([a, b]);
    expect(split.sizes).toEqual([50, 50]);
  });

  it("splitting right inside a row inserts a sibling after the cam and distributes sizes evenly", () => {
    const a = newCamLeaf(makeThreadRef("t-a"), "sky");
    const b = newCamLeaf(makeThreadRef("t-b"), "emerald");
    const c = newCamLeaf(makeThreadRef("t-c"), "violet");

    const row = splitCam(a, a.id, "right", b);
    const next = splitCam(row, a.id, "right", c) as CamSplit;

    expect(next.kind).toBe("split");
    expect(next.direction).toBe("row");
    expect(next.children).toEqual([a, c, b]);
    expect(next.sizes[0]).toBeCloseTo(100 / 3, 6);
    expect(next.sizes[1]).toBeCloseTo(100 / 3, 6);
    expect(next.sizes[2]).toBeCloseTo(100 / 3, 6);
  });

  it("splitting down inside a row nests a column split in place of the cam", () => {
    const a = newCamLeaf(makeThreadRef("t-a"), "sky");
    const b = newCamLeaf(makeThreadRef("t-b"), "emerald");
    const c = newCamLeaf(makeThreadRef("t-c"), "violet");

    const row = splitCam(a, a.id, "right", b);
    const next = splitCam(row, a.id, "down", c) as CamSplit;

    expect(next.kind).toBe("split");
    expect(next.direction).toBe("row");
    expect(next.sizes).toEqual([50, 50]);
    expect(next.children[1]).toEqual(b);

    const nested = next.children[0] as CamSplit;
    expect(nested.kind).toBe("split");
    expect(nested.direction).toBe("column");
    expect(nested.children).toEqual([a, c]);
    expect(nested.sizes).toEqual([50, 50]);
  });

  it("closing a cam gives its size to the remaining siblings in proportion and sums to 100", () => {
    const a = newCamLeaf(makeThreadRef("t-a"), "sky");
    const b = newCamLeaf(makeThreadRef("t-b"), "emerald");
    const c = newCamLeaf(makeThreadRef("t-c"), "violet");

    const baseRow = splitCam(splitCam(a, a.id, "right", b), a.id, "right", c) as CamSplit;
    const row = setSplitSizes(baseRow, baseRow.id, [25, 25, 50]);
    const afterClose = closeCam(row, a.id) as CamSplit;

    expect(afterClose.kind).toBe("split");
    expect(afterClose.direction).toBe("row");
    expect(afterClose.children).toEqual([c, b]);
    expect(afterClose.sizes[0]).toBeCloseTo(100 / 3, 6);
    expect(afterClose.sizes[1]).toBeCloseTo(200 / 3, 6);
    expect(afterClose.sizes[0]! + afterClose.sizes[1]!).toBeCloseTo(100, 6);
  });

  it("closing one of two cams collapses the split to the remaining leaf", () => {
    const a = newCamLeaf(makeThreadRef("t-a"), "sky");
    const b = newCamLeaf(makeThreadRef("t-b"), "emerald");

    const row = splitCam(a, a.id, "right", b);
    const remaining = closeCam(row, a.id);

    expect(remaining).toEqual(b);
  });

  it("closing the last cam returns null", () => {
    const a = newCamLeaf(makeThreadRef("t-a"), "sky");
    expect(closeCam(a, a.id)).toBeNull();
  });

  it("flattens nested same-direction splits after close", () => {
    const a = newCamLeaf(makeThreadRef("t-a"), "sky");
    const b = newCamLeaf(makeThreadRef("t-b"), "emerald");
    const c = newCamLeaf(makeThreadRef("t-c"), "violet");
    const d = newCamLeaf(makeThreadRef("t-d"), "amber");

    // row[A, column[B, row[C]]] -> close B -> row[A, C]
    const singleInnerRow: CamSplit = {
      kind: "split",
      id: "outer-row",
      direction: "row",
      sizes: [50, 50],
      children: [
        a,
        {
          kind: "split",
          id: "inner-col",
          direction: "column",
          sizes: [50, 50],
          children: [
            b,
            {
              kind: "split",
              id: "deep-row",
              direction: "row",
              sizes: [100],
              children: [c],
            },
          ],
        },
      ],
    };

    const collapsedSingle = closeCam(singleInnerRow, b.id) as CamSplit;
    expect(collapsedSingle.kind).toBe("split");
    expect(collapsedSingle.direction).toBe("row");
    expect(collapsedSingle.children).toEqual([a, c]);
    expect(collapsedSingle.sizes).toEqual([50, 50]);

    // row[A (50), column[B (50), row[C (50), D (50)] (50)] (50)] -> close B -> row[A (50), C (25), D (25)]
    const multiInnerRow = splitCam(
      splitCam(splitCam(a, a.id, "right", b), b.id, "down", c),
      c.id,
      "right",
      d,
    );
    const flattened = closeCam(multiInnerRow, b.id) as CamSplit;
    expect(flattened.kind).toBe("split");
    expect(flattened.direction).toBe("row");
    expect(flattened.children).toEqual([a, c, d]);
    expect(flattened.sizes).toEqual([50, 25, 25]);
  });

  it("listCams returns reading order and findCamByThread locates bound threads", () => {
    const refA = makeThreadRef("t-a");
    const refC = makeThreadRef("t-c");
    const a = newCamLeaf(refA, "sky");
    const b = newCamLeaf(null, "emerald");
    const c = newCamLeaf(refC, "violet");
    const d = newCamLeaf(makeThreadRef("t-d"), "amber");

    let tree = splitCam(a, a.id, "right", b);
    tree = splitCam(tree, a.id, "down", c);
    tree = splitCam(tree, b.id, "down", d);

    expect(listCams(tree).map((cam) => cam.id)).toEqual([a.id, c.id, b.id, d.id]);
    expect(findCamByThread(tree, scopedThreadKey(refC))).toEqual(c);
    expect(findCamByThread(tree, scopedThreadKey(makeThreadRef("missing")))).toBeNull();
  });

  it("layoutRects of a 2x2 tree gives four quarter rects", () => {
    const tl = newCamLeaf(makeThreadRef("tl"), "sky");
    const tr = newCamLeaf(makeThreadRef("tr"), "emerald");
    const bl = newCamLeaf(makeThreadRef("bl"), "violet");
    const br = newCamLeaf(makeThreadRef("br"), "amber");

    let tree = splitCam(tl, tl.id, "right", tr);
    tree = splitCam(tree, tl.id, "down", bl);
    tree = splitCam(tree, tr.id, "down", br);

    const rects = layoutRects(tree);
    expect(rects.get(tl.id)).toEqual({ x: 0, y: 0, w: 0.5, h: 0.5 });
    expect(rects.get(tr.id)).toEqual({ x: 0.5, y: 0, w: 0.5, h: 0.5 });
    expect(rects.get(bl.id)).toEqual({ x: 0, y: 0.5, w: 0.5, h: 0.5 });
    expect(rects.get(br.id)).toEqual({ x: 0.5, y: 0.5, w: 0.5, h: 0.5 });
  });

  it("neighborCam resolves adjacent cams in 2x2 and uneven layouts", () => {
    const tl = newCamLeaf(makeThreadRef("tl"), "sky");
    const tr = newCamLeaf(makeThreadRef("tr"), "emerald");
    const bl = newCamLeaf(makeThreadRef("bl"), "violet");
    const br = newCamLeaf(makeThreadRef("br"), "amber");

    let grid = splitCam(tl, tl.id, "right", tr);
    grid = splitCam(grid, tl.id, "down", bl);
    grid = splitCam(grid, tr.id, "down", br);

    expect(neighborCam(grid, tl.id, "right")).toBe(tr.id);
    expect(neighborCam(grid, tl.id, "down")).toBe(bl.id);
    expect(neighborCam(grid, tl.id, "left")).toBeNull();
    expect(neighborCam(grid, tl.id, "up")).toBeNull();
    expect(neighborCam(grid, br.id, "up")).toBe(tr.id);
    expect(neighborCam(grid, br.id, "left")).toBe(bl.id);

    // Uneven layout: row[A, column[B, C]] -> left of C is A; right of A ties B and C -> B (reading order)
    const a = newCamLeaf(makeThreadRef("a"), "sky");
    const b = newCamLeaf(makeThreadRef("b"), "emerald");
    const c = newCamLeaf(makeThreadRef("c"), "violet");

    let uneven = splitCam(a, a.id, "right", b);
    uneven = splitCam(uneven, b.id, "down", c);

    expect(neighborCam(uneven, c.id, "left")).toBe(a.id);
    expect(neighborCam(uneven, b.id, "left")).toBe(a.id);
    expect(neighborCam(uneven, a.id, "right")).toBe(b.id);
  });

  it("updateCam updates color without affecting other fields", () => {
    const refA = makeThreadRef("t-a");
    const a = newCamLeaf(refA, "sky");
    const b = newCamLeaf(makeThreadRef("t-b"), "emerald");
    const tree = splitCam(a, a.id, "right", b);

    const updated = updateCam(tree, a.id, { color: "lime" });
    const [updatedA, updatedB] = listCams(updated);

    expect(updatedA).toEqual({
      ...a,
      color: "lime",
    });
    expect(updatedB).toEqual(b);
    expect(a.color).toBe("sky");
  });

  it("setSplitSizes updates and normalizes a target split", () => {
    const a = newCamLeaf(makeThreadRef("t-a"), "sky");
    const b = newCamLeaf(makeThreadRef("t-b"), "emerald");
    const row = splitCam(a, a.id, "right", b) as CamSplit;

    const resized = setSplitSizes(row, row.id, [3, 1]) as CamSplit;
    expect(resized.sizes).toEqual([75, 25]);
  });

  it("moveCam center swaps two cams in place", () => {
    const a = newCamLeaf(makeThreadRef("t-a"), "sky");
    const b = newCamLeaf(makeThreadRef("t-b"), "emerald");
    const c = newCamLeaf(makeThreadRef("t-c"), "violet");
    const base = splitCam(splitCam(a, a.id, "right", b), b.id, "right", c) as CamSplit;
    const sized = setSplitSizes(base, base.id, [20, 30, 50]) as CamSplit;

    const swapped = moveCam(sized, a.id, c.id, "center") as CamSplit;
    expect(swapped.kind).toBe("split");
    expect(swapped.direction).toBe("row");
    expect(swapped.children).toEqual([c, b, a]);
    expect(swapped.sizes).toEqual([20, 30, 50]);

    expect(moveCam(sized, a.id, a.id, "center")).toBe(sized);
    expect(moveCam(sized, a.id, "missing", "center")).toBe(sized);
  });

  it("moveCam bottom nests source below target", () => {
    const a = newCamLeaf(makeThreadRef("t-a"), "sky");
    const b = newCamLeaf(makeThreadRef("t-b"), "emerald");
    const c = newCamLeaf(makeThreadRef("t-c"), "violet");

    const row = splitCam(splitCam(a, a.id, "right", b), b.id, "right", c);
    const moved = moveCam(row, c.id, a.id, "bottom") as CamSplit;

    expect(moved.kind).toBe("split");
    expect(moved.direction).toBe("row");
    expect(moved.children[1]).toEqual(b);

    const nested = moved.children[0] as CamSplit;
    expect(nested.kind).toBe("split");
    expect(nested.direction).toBe("column");
    expect(nested.children).toEqual([a, c]);
    expect(nested.sizes).toEqual([50, 50]);
  });

  it("moveCam left inserts source before target in a row", () => {
    const a = newCamLeaf(makeThreadRef("t-a"), "sky");
    const b = newCamLeaf(makeThreadRef("t-b"), "emerald");
    const c = newCamLeaf(makeThreadRef("t-c"), "violet");

    const row = splitCam(splitCam(a, a.id, "right", b), b.id, "right", c);
    const moved = moveCam(row, c.id, a.id, "left") as CamSplit;

    expect(moved.kind).toBe("split");
    expect(moved.direction).toBe("row");
    expect(moved.children).toEqual([c, a, b]);
    expect(moved.sizes[0]).toBeCloseTo(100 / 3, 6);
    expect(moved.sizes[1]).toBeCloseTo(100 / 3, 6);
    expect(moved.sizes[2]).toBeCloseTo(100 / 3, 6);
  });

  it("moveCamToEdge bottom spans source full-width below a 2-cam row", () => {
    const a = newCamLeaf(makeThreadRef("t-a"), "sky");
    const b = newCamLeaf(makeThreadRef("t-b"), "emerald");
    const c = newCamLeaf(makeThreadRef("t-c"), "violet");

    const row = splitCam(splitCam(a, a.id, "right", b), b.id, "right", c);
    const moved = moveCamToEdge(row, c.id, "bottom") as CamSplit;

    expect(moved.kind).toBe("split");
    expect(moved.direction).toBe("column");
    expect(moved.sizes).toEqual([50, 50]);
    expect(moved.children[1]).toEqual(c);

    const topRow = moved.children[0] as CamSplit;
    expect(topRow.kind).toBe("split");
    expect(topRow.direction).toBe("row");
    expect(topRow.children).toEqual([a, b]);

    const rects = layoutRects(moved);
    expect(rects.get(c.id)).toEqual({ x: 0, y: 0.5, w: 1, h: 0.5 });
  });

  it("moveCamToEdge top spans source full-width above a 2-cam row", () => {
    const a = newCamLeaf(makeThreadRef("t-a"), "sky");
    const b = newCamLeaf(makeThreadRef("t-b"), "emerald");
    const c = newCamLeaf(makeThreadRef("t-c"), "violet");

    const row = splitCam(splitCam(a, a.id, "right", b), b.id, "right", c);
    const moved = moveCamToEdge(row, c.id, "top") as CamSplit;

    expect(moved.kind).toBe("split");
    expect(moved.direction).toBe("column");
    expect(moved.sizes).toEqual([50, 50]);
    expect(moved.children[0]).toEqual(c);

    const bottomRow = moved.children[1] as CamSplit;
    expect(bottomRow.kind).toBe("split");
    expect(bottomRow.direction).toBe("row");
    expect(bottomRow.children).toEqual([a, b]);

    const rects = layoutRects(moved);
    expect(rects.get(c.id)).toEqual({ x: 0, y: 0, w: 1, h: 0.5 });
    expect(moveCamToEdge(a, a.id, "top")).toBe(a);
  });
});
