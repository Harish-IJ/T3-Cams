import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { Fragment, useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import {
  Group,
  Panel,
  Separator as PanelSeparator,
  type Layout,
  type LayoutChangedMeta,
} from "react-resizable-panels";

import { observeResize } from "../lib/observeResize";
import { cn } from "../lib/utils";
import { useQuietThreadShell } from "../state/entities";
import { CAM_COLOR_STYLES } from "./camColors";
import { useCamDragStore } from "./camDragState";
import { CamCell } from "./CamCell";
import { CAM_MIN_WIDTH_PX, useOpenCam } from "./camsRoute";
import { useCamsStore } from "./camsStore";
import {
  layoutRects,
  listCams,
  type CamDropSide,
  type CamLeaf,
  type CamNode,
  type CamSplit,
} from "./camsTree";

export { warnIfPastSoftLimit } from "./camsSoftLimit";

const COMPOSER_OVERLAY_BOTTOM_INSET_PX = 168;

function isBottomEdgeCam(rect: { readonly y: number; readonly h: number } | undefined): boolean {
  return rect !== undefined && rect.y + rect.h >= 1 - 1e-6;
}

export interface CamsGridProps {
  readonly camsId: string;
  readonly focusedCamId: string;
  readonly hostRef: ScopedThreadRef;
  readonly timeline: ReactNode;
}

export function CamsGrid({ camsId, focusedCamId, hostRef, timeline }: CamsGridProps) {
  const gt = useGT();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const [selectedEmptyTab, setSelectedEmptyTab] = useState<{
    readonly camsId: string;
    readonly focusedCamId: string;
    readonly camId: string;
  } | null>(null);
  const camsEntry = useCamsStore((state) => state.cams[camsId]);
  const draggingCam = useCamDragStore((state) => state.draggingCam);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- observes grid container width via observeResize to toggle narrow tab fallback
  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const updateWidth = (width: number) => {
      if (Number.isFinite(width) && width > 0) {
        setContainerWidth(width);
      }
    };
    updateWidth(element.getBoundingClientRect().width);
    return observeResize(element, (entries) => {
      const entry = entries[0];
      if (!entry) return;
      updateWidth(entry.contentRect.width);
    });
  }, []);

  if (!camsEntry) {
    return null;
  }

  const cams = listCams(camsEntry.root);
  const rects = layoutRects(camsEntry.root);
  let minWidthFraction = 1;
  for (const rect of rects.values()) {
    if (rect.w < minWidthFraction) {
      minWidthFraction = rect.w;
    }
  }
  const isNarrow =
    containerWidth > 0 && cams.length > 1 && minWidthFraction * containerWidth < CAM_MIN_WIDTH_PX;

  const focusedCam = cams.find((cam) => cam.id === focusedCamId) ?? cams[0] ?? null;
  const activeEmptyCam =
    selectedEmptyTab !== null &&
    selectedEmptyTab.camsId === camsId &&
    selectedEmptyTab.focusedCamId === focusedCamId
      ? (cams.find((cam) => cam.id === selectedEmptyTab.camId && cam.threadRef === null) ?? null)
      : null;
  const activeNarrowCam = activeEmptyCam ?? focusedCam;
  const maximizedCam =
    !isNarrow && camsEntry.maximizedCamId !== null
      ? (cams.find((cam) => cam.id === camsEntry.maximizedCamId) ?? null)
      : null;
  const showEdgeDropStrips =
    draggingCam !== null &&
    draggingCam.camsId === camsId &&
    !isNarrow &&
    maximizedCam === null &&
    cams.length > 1;

  return (
    <div
      ref={containerRef}
      data-cams-grid={camsId}
      data-cams-layout={isNarrow ? "tabs" : maximizedCam ? "maximized" : "split"}
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      {isNarrow && activeNarrowCam ? (
        <>
          <div
            role="tablist"
            aria-label={gt`Open cams`}
            data-cams-tab-fallback="true"
            className="flex h-9 shrink-0 items-center gap-1 overflow-x-auto border-b border-border/60 bg-muted/20 px-2"
          >
            {cams.map((cam) => (
              <CamsNarrowTab
                key={cam.id}
                camsId={camsId}
                cam={cam}
                focused={cam.id === activeNarrowCam.id}
                onSelectEmpty={() => setSelectedEmptyTab({ camsId, focusedCamId, camId: cam.id })}
                onSelectThreaded={() => setSelectedEmptyTab(null)}
              />
            ))}
          </div>
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <CamCell
              camsId={camsId}
              cam={activeNarrowCam}
              focused={activeNarrowCam.id === focusedCamId}
              hostRef={hostRef}
              timeline={activeNarrowCam.id === focusedCamId ? timeline : undefined}
              extraBottomInsetPx={COMPOSER_OVERLAY_BOTTOM_INSET_PX}
            />
          </div>
        </>
      ) : maximizedCam ? (
        <div className="flex h-full min-h-0 flex-1 flex-col">
          <CamCell
            camsId={camsId}
            cam={maximizedCam}
            focused={maximizedCam.id === focusedCamId}
            hostRef={hostRef}
            timeline={maximizedCam.id === focusedCamId ? timeline : undefined}
            extraBottomInsetPx={COMPOSER_OVERLAY_BOTTOM_INSET_PX}
          />
        </div>
      ) : (
        <CamsSplitNode
          camsId={camsId}
          node={camsEntry.root}
          focusedCamId={focusedCamId}
          hostRef={hostRef}
          timeline={timeline}
          rects={rects}
        />
      )}
      {showEdgeDropStrips ? (
        <CamsGridEdgeDropStrips camsId={camsId} sourceCamId={draggingCam.camId} />
      ) : null}
    </div>
  );
}

const GRID_EDGE_STRIP_CLASS: Record<CamDropSide, string> = {
  top: "inset-x-0 top-0 h-5",
  bottom: "inset-x-0 bottom-0 h-5",
  left: "inset-y-5 left-0 w-5",
  right: "inset-y-5 right-0 w-5",
};

const GRID_EDGE_PREVIEW_CLASS: Record<CamDropSide, string> = {
  top: "inset-x-0 top-0 h-12",
  bottom: "inset-x-0 bottom-0 h-12",
  left: "inset-y-0 left-0 w-12",
  right: "inset-y-0 right-0 w-12",
};

const GRID_EDGE_SIDES: ReadonlyArray<CamDropSide> = ["top", "bottom", "left", "right"];

function CamsGridEdgeDropStrips({
  camsId,
  sourceCamId,
}: {
  readonly camsId: string;
  readonly sourceCamId: string;
}) {
  const [hoveredSide, setHoveredSide] = useState<CamDropSide | null>(null);

  const handleDragOver = (side: CamDropSide) => (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (hoveredSide !== side) {
      setHoveredSide(side);
    }
  };

  const handleDragLeave = (side: CamDropSide) => (event: DragEvent<HTMLDivElement>) => {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) {
      return;
    }
    if (hoveredSide === side) {
      setHoveredSide(null);
    }
  };

  const handleDrop = (side: CamDropSide) => (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setHoveredSide(null);
    useCamsStore.getState().moveCamToEdge(camsId, sourceCamId, side);
    useCamDragStore.getState().endCamDrag();
  };

  return (
    <>
      {hoveredSide !== null ? (
        <div
          aria-hidden
          data-cams-grid-edge-preview={hoveredSide}
          className={cn(
            "pointer-events-none absolute z-40 rounded-sm border-2 border-primary bg-primary/20 transition-all",
            GRID_EDGE_PREVIEW_CLASS[hoveredSide],
          )}
        />
      ) : null}
      {GRID_EDGE_SIDES.map((side) => (
        <div
          key={side}
          data-cams-grid-edge-drop={side}
          data-cams-grid-edge-active={hoveredSide === side ? "true" : "false"}
          onDragOver={handleDragOver(side)}
          onDragLeave={handleDragLeave(side)}
          onDrop={handleDrop(side)}
          className={cn("pointer-events-auto absolute z-40", GRID_EDGE_STRIP_CLASS[side])}
        />
      ))}
    </>
  );
}

function CamsNarrowTab({
  camsId,
  cam,
  focused,
  onSelectEmpty,
  onSelectThreaded,
}: {
  readonly camsId: string;
  readonly cam: CamLeaf;
  readonly focused: boolean;
  readonly onSelectEmpty: () => void;
  readonly onSelectThreaded: () => void;
}) {
  const gt = useGT();
  const openCam = useOpenCam();
  const thread = useQuietThreadShell(cam.threadRef);
  const colorStyle = CAM_COLOR_STYLES[cam.color];
  const label = cam.threadRef === null ? gt`Empty cam` : (thread?.title ?? cam.threadRef.threadId);

  const handleClick = () => {
    if (cam.threadRef === null) {
      onSelectEmpty();
      return;
    }
    onSelectThreaded();
    void openCam(camsId, cam.id);
  };

  return (
    <button
      type="button"
      role="tab"
      aria-selected={focused}
      data-cam-tab={cam.id}
      onClick={handleClick}
      className={cn(
        "inline-flex max-w-44 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        focused
          ? cn(colorStyle.activeHeaderBgClass, colorStyle.activeBorderClass, "text-foreground")
          : "border-transparent text-muted-foreground hover:bg-accent/50 hover:text-foreground",
      )}
    >
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", colorStyle.dotClass)} />
      <span className="min-w-0 truncate">{label}</span>
    </button>
  );
}

function CamsSplitNode({
  camsId,
  node,
  focusedCamId,
  hostRef,
  timeline,
  rects,
}: {
  readonly camsId: string;
  readonly node: CamNode;
  readonly focusedCamId: string;
  readonly hostRef: ScopedThreadRef;
  readonly timeline: ReactNode;
  readonly rects: ReadonlyMap<string, { readonly y: number; readonly h: number }>;
}) {
  if (node.kind === "cam") {
    const isFocused = node.id === focusedCamId;
    return (
      <CamCell
        camsId={camsId}
        cam={node}
        focused={isFocused}
        hostRef={hostRef}
        timeline={isFocused ? timeline : undefined}
        extraBottomInsetPx={
          isBottomEdgeCam(rects.get(node.id)) ? COMPOSER_OVERLAY_BOTTOM_INSET_PX : 0
        }
      />
    );
  }

  return (
    <CamsSplitGroup
      camsId={camsId}
      split={node}
      focusedCamId={focusedCamId}
      hostRef={hostRef}
      timeline={timeline}
      rects={rects}
    />
  );
}

function CamsSplitGroup({
  camsId,
  split,
  focusedCamId,
  hostRef,
  timeline,
  rects,
}: {
  readonly camsId: string;
  readonly split: CamSplit;
  readonly focusedCamId: string;
  readonly hostRef: ScopedThreadRef;
  readonly timeline: ReactNode;
  readonly rects: ReadonlyMap<string, { readonly y: number; readonly h: number }>;
}) {
  const isRow = split.direction === "row";
  const structureKey = `${split.id}:${split.children.map((child) => child.id).join(",")}`;
  const fallbackSize = 100 / split.children.length;

  const handleLayoutChanged = (layout: Layout, meta: LayoutChangedMeta) => {
    if (!meta.isUserInteraction) {
      return;
    }
    const source = meta.requestedLayout ?? layout;
    const nextSizes = split.children.map(
      (child, index) => source[child.id] ?? split.sizes[index] ?? fallbackSize,
    );
    useCamsStore.getState().setSplitSizes(camsId, split.id, nextSizes);
  };

  return (
    <Group
      key={structureKey}
      id={split.id}
      orientation={isRow ? "horizontal" : "vertical"}
      onLayoutChanged={handleLayoutChanged}
      className="min-h-0 min-w-0 flex-1"
    >
      {split.children.map((child, index) => {
        const defaultPercent = split.sizes[index] ?? fallbackSize;
        return (
          <Fragment key={child.id}>
            {index > 0 ? (
              <PanelSeparator
                className={cn(
                  "group flex shrink-0",
                  isRow ? "w-1 cursor-col-resize" : "h-1 cursor-row-resize",
                )}
              >
                <div className="size-full bg-border/60 transition-colors group-hover:bg-primary/50 group-data-[separator=active]:bg-primary" />
              </PanelSeparator>
            ) : null}
            <Panel
              id={child.id}
              defaultSize={`${defaultPercent}%`}
              minSize="10%"
              className="flex min-h-0 min-w-0 flex-col"
            >
              <CamsSplitNode
                camsId={camsId}
                node={child}
                focusedCamId={focusedCamId}
                hostRef={hostRef}
                timeline={timeline}
                rects={rects}
              />
            </Panel>
          </Fragment>
        );
      })}
    </Group>
  );
}
