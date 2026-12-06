import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { randomUUID } from "../lib/utils";
import { type CamColor, pickRandomCamColor } from "./camColors";

export interface CamLeaf {
  readonly kind: "cam";
  readonly id: string;
  readonly threadRef: ScopedThreadRef | null;
  readonly color: CamColor;
}

export interface CamSplit {
  readonly kind: "split";
  readonly id: string;
  readonly direction: "row" | "column";
  readonly children: ReadonlyArray<CamNode>;
  readonly sizes: ReadonlyArray<number>;
}

export type CamNode = CamLeaf | CamSplit;
export type SplitSide = "right" | "down";
export type FocusDirection = "left" | "right" | "up" | "down";
export type CamDropSide = "left" | "right" | "top" | "bottom";
export type CamDropPosition = CamDropSide | "center";

interface CamRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

const EDGE_EPSILON = 1e-6;

function normalizeSizes(sizes: ReadonlyArray<number>): ReadonlyArray<number> {
  if (sizes.length === 0) {
    return [];
  }
  const total = sizes.reduce(
    (sum, size) => sum + (Number.isFinite(size) && size > 0 ? size : 0),
    0,
  );
  if (total <= 0) {
    const even = 100 / sizes.length;
    return sizes.map(() => even);
  }
  return sizes.map((size) => ((Number.isFinite(size) && size > 0 ? size : 0) / total) * 100);
}

export function normalizeNode(node: CamNode): CamNode {
  if (node.kind === "cam") {
    return node;
  }

  const normalizedChildren: Array<CamNode> = [];
  const normalizedSizes: Array<number> = [];
  const baseSizes =
    node.sizes.length === node.children.length
      ? normalizeSizes(node.sizes)
      : normalizeSizes(node.children.map(() => 1));

  for (let i = 0; i < node.children.length; i++) {
    const child = normalizeNode(node.children[i]!);
    const parentSize = baseSizes[i]!;
    if (child.kind === "split" && child.direction === node.direction) {
      const childSizes = normalizeSizes(child.sizes);
      for (let j = 0; j < child.children.length; j++) {
        normalizedChildren.push(child.children[j]!);
        normalizedSizes.push((parentSize * childSizes[j]!) / 100);
      }
    } else {
      normalizedChildren.push(child);
      normalizedSizes.push(parentSize);
    }
  }

  if (normalizedChildren.length === 1) {
    return normalizedChildren[0]!;
  }

  return {
    kind: "split",
    id: node.id,
    direction: node.direction,
    children: normalizedChildren,
    sizes: normalizeSizes(normalizedSizes),
  };
}

export function newCamLeaf(threadRef: ScopedThreadRef | null, color?: CamColor): CamLeaf {
  return {
    kind: "cam",
    id: randomUUID(),
    threadRef,
    color: color ?? pickRandomCamColor(),
  };
}

function insertNextToCam(
  root: CamNode,
  targetCamId: string,
  direction: CamSplit["direction"],
  insertBefore: boolean,
  leaf: CamLeaf,
): CamNode {
  const visit = (node: CamNode): CamNode => {
    if (node.kind === "cam") {
      if (node.id !== targetCamId) {
        return node;
      }
      return {
        kind: "split",
        id: randomUUID(),
        direction,
        children: insertBefore ? [leaf, node] : [node, leaf],
        sizes: [50, 50],
      };
    }

    const directIndex = node.children.findIndex(
      (child) => child.kind === "cam" && child.id === targetCamId,
    );
    if (directIndex !== -1 && node.direction === direction) {
      const insertIndex = insertBefore ? directIndex : directIndex + 1;
      const nextChildren = [
        ...node.children.slice(0, insertIndex),
        leaf,
        ...node.children.slice(insertIndex),
      ];
      return {
        kind: "split",
        id: node.id,
        direction: node.direction,
        children: nextChildren,
        sizes: normalizeSizes(nextChildren.map(() => 1)),
      };
    }

    let changed = false;
    const nextChildren = node.children.map((child) => {
      const next = visit(child);
      if (next !== child) changed = true;
      return next;
    });
    if (!changed) return node;

    return {
      kind: "split",
      id: node.id,
      direction: node.direction,
      children: nextChildren,
      sizes: [...node.sizes],
    };
  };

  const next = visit(root);
  return next === root ? root : normalizeNode(next);
}

export function splitCam(root: CamNode, camId: string, side: SplitSide, leaf: CamLeaf): CamNode {
  const direction: CamSplit["direction"] = side === "right" ? "row" : "column";
  return insertNextToCam(root, camId, direction, false, leaf);
}

export function moveCam(
  root: CamNode,
  sourceCamId: string,
  targetCamId: string,
  position: CamDropPosition,
): CamNode {
  if (sourceCamId === targetCamId) {
    return root;
  }

  const cams = listCams(root);
  const sourceLeaf = cams.find((cam) => cam.id === sourceCamId);
  const targetLeaf = cams.find((cam) => cam.id === targetCamId);
  if (!sourceLeaf || !targetLeaf) {
    return root;
  }

  if (position === "center") {
    const swap = (node: CamNode): CamNode => {
      if (node.kind === "cam") {
        if (node.id === sourceCamId) return targetLeaf;
        if (node.id === targetCamId) return sourceLeaf;
        return node;
      }
      let changed = false;
      const children = node.children.map((child) => {
        const next = swap(child);
        if (next !== child) changed = true;
        return next;
      });
      return changed ? { ...node, children } : node;
    };
    return swap(root);
  }

  const remaining = closeCam(root, sourceCamId);
  if (remaining === null) {
    return root;
  }

  const direction: CamSplit["direction"] =
    position === "left" || position === "right" ? "row" : "column";
  const insertBefore = position === "left" || position === "top";
  return insertNextToCam(remaining, targetCamId, direction, insertBefore, sourceLeaf);
}

export function moveCamToEdge(root: CamNode, sourceCamId: string, side: CamDropSide): CamNode {
  const cams = listCams(root);
  const sourceLeaf = cams.find((cam) => cam.id === sourceCamId);
  if (!sourceLeaf || cams.length <= 1) {
    return root;
  }

  const direction: CamSplit["direction"] = side === "left" || side === "right" ? "row" : "column";
  const insertBefore = side === "left" || side === "top";

  if (root.kind === "split" && root.direction === direction) {
    const edgeChild = insertBefore ? root.children[0] : root.children[root.children.length - 1];
    if (edgeChild?.kind === "cam" && edgeChild.id === sourceCamId) {
      return root;
    }
  }

  const remaining = closeCam(root, sourceCamId);
  if (remaining === null) {
    return root;
  }

  return normalizeNode({
    kind: "split",
    id: randomUUID(),
    direction,
    children: insertBefore ? [sourceLeaf, remaining] : [remaining, sourceLeaf],
    sizes: [50, 50],
  });
}

export function closeCam(root: CamNode, camId: string): CamNode | null {
  const visit = (node: CamNode): CamNode | null => {
    if (node.kind === "cam") {
      return node.id === camId ? null : node;
    }

    const baseSizes =
      node.sizes.length === node.children.length
        ? normalizeSizes(node.sizes)
        : normalizeSizes(node.children.map(() => 1));

    let changed = false;
    const survivingChildren: Array<CamNode> = [];
    const survivingSizes: Array<number> = [];

    for (let i = 0; i < node.children.length; i++) {
      const child = node.children[i]!;
      const nextChild = visit(child);
      if (nextChild !== child) changed = true;
      if (nextChild !== null) {
        survivingChildren.push(nextChild);
        survivingSizes.push(baseSizes[i]!);
      }
    }

    if (!changed) {
      return node;
    }
    if (survivingChildren.length === 0) {
      return null;
    }
    if (survivingChildren.length === 1) {
      return survivingChildren[0]!;
    }

    return {
      kind: "split",
      id: node.id,
      direction: node.direction,
      children: survivingChildren,
      sizes: normalizeSizes(survivingSizes),
    };
  };

  const result = visit(root);
  if (result === null) return null;
  return result === root ? root : normalizeNode(result);
}

export function updateCam(
  root: CamNode,
  camId: string,
  patch: Partial<Pick<CamLeaf, "threadRef" | "color">>,
): CamNode {
  if (root.kind === "cam") {
    if (root.id !== camId) return root;
    const sameThread =
      patch.threadRef === undefined ||
      (root.threadRef === null && patch.threadRef === null) ||
      (root.threadRef !== null &&
        patch.threadRef !== null &&
        scopedThreadKey(root.threadRef) === scopedThreadKey(patch.threadRef));
    const sameColor = patch.color === undefined || root.color === patch.color;
    if (sameThread && sameColor) return root;
    return { ...root, ...patch };
  }
  let changed = false;
  const children = root.children.map((child) => {
    const next = updateCam(child, camId, patch);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...root, children } : root;
}

export function setSplitSizes(
  root: CamNode,
  splitId: string,
  sizes: ReadonlyArray<number>,
): CamNode {
  if (root.kind === "cam") {
    return root;
  }
  if (root.id === splitId) {
    if (
      sizes.length !== root.children.length ||
      !sizes.every((size) => Number.isFinite(size) && size > 0)
    ) {
      return root;
    }
    const normalized = normalizeSizes(sizes);
    const sameSizes =
      root.sizes.length === normalized.length &&
      root.sizes.every((size, index) => Math.abs(size - normalized[index]!) < EDGE_EPSILON);
    if (sameSizes) return root;
    return normalizeNode({
      ...root,
      sizes: normalized,
    });
  }
  let changed = false;
  const children = root.children.map((child) => {
    const next = setSplitSizes(child, splitId, sizes);
    if (next !== child) changed = true;
    return next;
  });
  return changed ? { ...root, children } : root;
}

export function listCams(root: CamNode): ReadonlyArray<CamLeaf> {
  if (root.kind === "cam") {
    return [root];
  }
  const result: Array<CamLeaf> = [];
  for (const child of root.children) {
    result.push(...listCams(child));
  }
  return result;
}

export function findCamByThread(root: CamNode, threadKey: string): CamLeaf | null {
  for (const cam of listCams(root)) {
    if (cam.threadRef !== null && scopedThreadKey(cam.threadRef) === threadKey) {
      return cam;
    }
  }
  return null;
}

export function layoutRects(root: CamNode): ReadonlyMap<string, CamRect> {
  const rects = new Map<string, CamRect>();

  const walk = (node: CamNode, rect: CamRect): void => {
    if (node.kind === "cam") {
      rects.set(node.id, rect);
      return;
    }

    const sizes =
      node.sizes.length === node.children.length
        ? normalizeSizes(node.sizes)
        : normalizeSizes(node.children.map(() => 1));

    if (node.direction === "row") {
      let x = rect.x;
      for (let i = 0; i < node.children.length; i++) {
        const w = (rect.w * sizes[i]!) / 100;
        walk(node.children[i]!, { x, y: rect.y, w, h: rect.h });
        x += w;
      }
      return;
    }

    let y = rect.y;
    for (let i = 0; i < node.children.length; i++) {
      const h = (rect.h * sizes[i]!) / 100;
      walk(node.children[i]!, { x: rect.x, y, w: rect.w, h });
      y += h;
    }
  };

  walk(root, { x: 0, y: 0, w: 1, h: 1 });
  return rects;
}

function touchingOverlap(current: CamRect, rect: CamRect, direction: FocusDirection): number {
  switch (direction) {
    case "right":
      return Math.abs(rect.x - (current.x + current.w)) < EDGE_EPSILON
        ? Math.min(current.y + current.h, rect.y + rect.h) - Math.max(current.y, rect.y)
        : 0;
    case "left":
      return Math.abs(rect.x + rect.w - current.x) < EDGE_EPSILON
        ? Math.min(current.y + current.h, rect.y + rect.h) - Math.max(current.y, rect.y)
        : 0;
    case "down":
      return Math.abs(rect.y - (current.y + current.h)) < EDGE_EPSILON
        ? Math.min(current.x + current.w, rect.x + rect.w) - Math.max(current.x, rect.x)
        : 0;
    case "up":
      return Math.abs(rect.y + rect.h - current.y) < EDGE_EPSILON
        ? Math.min(current.x + current.w, rect.x + rect.w) - Math.max(current.x, rect.x)
        : 0;
  }
}

export function neighborCam(
  root: CamNode,
  camId: string,
  direction: FocusDirection,
  options?: { readonly onlyThreaded?: boolean },
): string | null {
  const rects = layoutRects(root);
  const origin = rects.get(camId);
  if (!origin) {
    return null;
  }

  const cams = listCams(root);
  const camsById = new Map(cams.map((cam) => [cam.id, cam]));

  const touchingInDirection = (sourceId: string): Array<{ id: string; overlap: number }> => {
    const current = rects.get(sourceId);
    if (!current) return [];
    const matches: Array<{ id: string; overlap: number }> = [];
    for (const cam of cams) {
      if (cam.id === sourceId) continue;
      const rect = rects.get(cam.id);
      if (!rect) continue;
      const overlap = touchingOverlap(current, rect, direction);
      if (overlap > EDGE_EPSILON) {
        matches.push({ id: cam.id, overlap });
      }
    }
    matches.sort((a, b) => b.overlap - a.overlap);
    return matches;
  };

  if (!options?.onlyThreaded) {
    return touchingInDirection(camId)[0]?.id ?? null;
  }

  // Traverse across touching empty cams (including T-junction splits) to reach the nearest threaded cam.
  const visited = new Set<string>([camId]);
  const queue: Array<string> = [camId];
  while (queue.length > 0) {
    const cursor = queue.shift()!;
    for (const candidate of touchingInDirection(cursor)) {
      if (visited.has(candidate.id)) continue;
      visited.add(candidate.id);
      const cam = camsById.get(candidate.id);
      if (!cam) continue;
      if (cam.threadRef !== null) {
        return cam.id;
      }
      queue.push(cam.id);
    }
  }
  return null;
}
