import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import {
  createContext,
  Fragment,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import {
  Group,
  Panel,
  Separator as PanelSeparator,
  type GroupImperativeHandle,
  type Layout,
  type LayoutChangedMeta,
} from "react-resizable-panels";

import { observeResize } from "../lib/observeResize";
import { cn } from "../lib/utils";
import { useQuietThreadShell } from "../state/entities";
import { CAM_COLOR_STYLES } from "./camColors";
import { CamCell } from "./CamCell";
import { CamStatusIndicator } from "./CamStatusIndicator";
import type { CamsGridRenderHost } from "./camsFrameContext";
import { useOpenCam } from "./camsRoute";
import { useCamsStore } from "./camsStore";
import {
  layoutRects,
  listCams,
  type CamDropSide,
  type CamLeaf,
  type CamNode,
  type CamSplit,
} from "./camsTree";

const CAM_MIN_WIDTH_PX = 320;
const FALLBACK_COMPOSER_OVERLAY_INSET_PX = 128;

interface DraggingCam {
  readonly camsId: string;
  readonly camId: string;
}

interface CamDragContextValue {
  readonly draggingCam: DraggingCam | null;
  readonly startCamDrag: (camsId: string, camId: string) => void;
  readonly endCamDrag: () => void;
}

const NOOP_DRAG_CONTEXT: CamDragContextValue = {
  draggingCam: null,
  startCamDrag: () => {},
  endCamDrag: () => {},
};

const CamDragContext = createContext<CamDragContextValue>(NOOP_DRAG_CONTEXT);

export function useCamDrag(): CamDragContextValue {
  return useContext(CamDragContext);
}

/** Max number of cams laid out side-by-side horizontally anywhere in the split tree. */
function maxHorizontalColumns(node: CamNode): number {
  if (node.kind === "cam") return 1;
  if (node.direction === "row") {
    let total = 0;
    for (const child of node.children) {
      total += maxHorizontalColumns(child);
    }
    return total;
  }
  let widest = 1;
  for (const child of node.children) {
    const childCols = maxHorizontalColumns(child);
    if (childCols > widest) widest = childCols;
  }
  return widest;
}

function nodeContainsCam(node: CamNode, camId: string): boolean {
  if (node.kind === "cam") {
    return node.id === camId;
  }
  return node.children.some((child) => nodeContainsCam(child, camId));
}

function isBottomEdgeCam(rect: { readonly y: number; readonly h: number } | undefined): boolean {
  return rect !== undefined && rect.y + rect.h >= 1 - 1e-6;
}

export interface CamsGridProps {
  readonly camsId: string;
  readonly focusedCamId: string;
  readonly hostRef: ScopedThreadRef;
  readonly host?: CamsGridRenderHost | undefined;
}

export function CamsGrid({ camsId, focusedCamId, hostRef, host }: CamsGridProps) {
  const gt = useGT();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const [draggingCam, setDraggingCam] = useState<DraggingCam | null>(null);
  const [selectedEmptyTab, setSelectedEmptyTab] = useState<{
    readonly camsId: string;
    readonly focusedCamId: string;
    readonly camId: string;
  } | null>(null);
  const camsEntry = useCamsStore((state) => state.cams[camsId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- observes grid container width via observeResize to toggle narrow tab fallback
  useLayoutEffect(() => {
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

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears local cam drag state if dragend/drop fires after the source header unmounts
  useEffect(() => {
    if (draggingCam === null) return;
    const clear = () => setDraggingCam(null);
    window.addEventListener("dragend", clear);
    window.addEventListener("drop", clear);
    return () => {
      window.removeEventListener("dragend", clear);
      window.removeEventListener("drop", clear);
    };
  }, [draggingCam]);

  if (!camsEntry) {
    return null;
  }

  const cams = listCams(camsEntry.root);
  const rects = layoutRects(camsEntry.root);
  const columns = maxHorizontalColumns(camsEntry.root);
  // Base narrow fallback on structural column capacity so dragging a divider never traps the user in tabs.
  const isNarrow =
    containerWidth > 0 &&
    cams.length > 1 &&
    columns > 1 &&
    containerWidth < columns * CAM_MIN_WIDTH_PX;

  const focusedCam = cams.find((cam) => cam.id === focusedCamId) ?? cams[0] ?? null;
  const activeEmptyCam =
    selectedEmptyTab !== null &&
    selectedEmptyTab.camsId === camsId &&
    selectedEmptyTab.focusedCamId === focusedCamId
      ? (cams.find((cam) => cam.id === selectedEmptyTab.camId && cam.threadRef === null) ?? null)
      : null;
  const activeNarrowCam = activeEmptyCam ?? focusedCam;
  const maximizedCam =
    !isNarrow && cams.length > 1 && camsEntry.maximizedCamId !== null
      ? (cams.find((cam) => cam.id === camsEntry.maximizedCamId && cam.threadRef !== null) ?? null)
      : null;
  const showEdgeDropStrips =
    draggingCam !== null &&
    draggingCam.camsId === camsId &&
    !isNarrow &&
    maximizedCam === null &&
    cams.length > 1;

  const bottomOverlayInsetPx =
    host && host.composerOverlayHeightPx > 0
      ? host.composerOverlayHeightPx
      : FALLBACK_COMPOSER_OVERLAY_INSET_PX;

  const dragContext: CamDragContextValue = {
    draggingCam,
    startCamDrag: (dragCamsId, dragCamId) =>
      setDraggingCam({ camsId: dragCamsId, camId: dragCamId }),
    endCamDrag: () => setDraggingCam(null),
  };

  const handleTabListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const tabs = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
    );
    const activeIndex = tabs.indexOf(document.activeElement as HTMLButtonElement);
    if (activeIndex === -1 || tabs.length < 2) return;
    event.preventDefault();
    const delta = event.key === "ArrowRight" ? 1 : -1;
    const nextTab = tabs[(activeIndex + delta + tabs.length) % tabs.length];
    nextTab?.focus();
    nextTab?.click();
  };

  return (
    <CamDragContext value={dragContext}>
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
              onKeyDown={handleTabListKeyDown}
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
            <div role="tabpanel" className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <CamCell
                camsId={camsId}
                cam={activeNarrowCam}
                focused={activeNarrowCam.id === focusedCamId}
                hostRef={hostRef}
                host={host}
                allowMaximize={false}
                extraBottomInsetPx={bottomOverlayInsetPx}
              />
            </div>
          </>
        ) : (
          <CamsSplitNode
            camsId={camsId}
            node={camsEntry.root}
            focusedCamId={focusedCamId}
            maximizedCamId={maximizedCam?.id ?? null}
            hostRef={hostRef}
            host={host}
            rects={rects}
            containerWidth={containerWidth}
            bottomOverlayInsetPx={bottomOverlayInsetPx}
          />
        )}
        {showEdgeDropStrips ? (
          <CamsGridEdgeDropStrips camsId={camsId} sourceCamId={draggingCam.camId} />
        ) : null}
      </div>
    </CamDragContext>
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
  const { endCamDrag } = useCamDrag();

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
    endCamDrag();
  };

  return (
    <>
      {hoveredSide !== null ? (
        <div
          aria-hidden
          data-cams-grid-edge-preview={hoveredSide}
          className={cn(
            "pointer-events-none absolute z-40 rounded-sm border-2 border-primary bg-primary/20 transition-opacity",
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
      tabIndex={focused ? 0 : -1}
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
      <CamStatusIndicator color={cam.color} focused={focused} thread={thread} variant="sidebar" />
      <span className="min-w-0 truncate">{label}</span>
    </button>
  );
}

function CamsSplitNode({
  camsId,
  node,
  focusedCamId,
  maximizedCamId,
  hostRef,
  host,
  rects,
  containerWidth,
  bottomOverlayInsetPx,
  hidden = false,
}: {
  readonly camsId: string;
  readonly node: CamNode;
  readonly focusedCamId: string;
  readonly maximizedCamId: string | null;
  readonly hostRef: ScopedThreadRef;
  readonly host?: CamsGridRenderHost | undefined;
  readonly rects: ReadonlyMap<string, { readonly y: number; readonly h: number }>;
  readonly containerWidth: number;
  readonly bottomOverlayInsetPx: number;
  readonly hidden?: boolean;
}) {
  if (node.kind === "cam") {
    const isFocused = node.id === focusedCamId;
    const isMaximizedSelf = maximizedCamId === node.id;
    return (
      <CamCell
        camsId={camsId}
        cam={node}
        focused={isFocused}
        hostRef={hostRef}
        host={host}
        allowMaximize
        hidden={hidden}
        extraBottomInsetPx={
          isMaximizedSelf || isBottomEdgeCam(rects.get(node.id)) ? bottomOverlayInsetPx : 0
        }
      />
    );
  }

  return (
    <CamsSplitGroup
      camsId={camsId}
      split={node}
      focusedCamId={focusedCamId}
      maximizedCamId={maximizedCamId}
      hostRef={hostRef}
      host={host}
      rects={rects}
      containerWidth={containerWidth}
      bottomOverlayInsetPx={bottomOverlayInsetPx}
      hidden={hidden}
    />
  );
}

function CamsSplitGroup({
  camsId,
  split,
  focusedCamId,
  maximizedCamId,
  hostRef,
  host,
  rects,
  containerWidth,
  bottomOverlayInsetPx,
  hidden = false,
}: {
  readonly camsId: string;
  readonly split: CamSplit;
  readonly focusedCamId: string;
  readonly maximizedCamId: string | null;
  readonly hostRef: ScopedThreadRef;
  readonly host?: CamsGridRenderHost | undefined;
  readonly rects: ReadonlyMap<string, { readonly y: number; readonly h: number }>;
  readonly containerWidth: number;
  readonly bottomOverlayInsetPx: number;
  readonly hidden?: boolean;
}) {
  const isRow = split.direction === "row";
  const groupRef = useRef<GroupImperativeHandle | null>(null);
  const lastStructureKeyRef = useRef<string | null>(null);
  const structureKey = split.children.map((child) => child.id).join(",");
  const fallbackSize = 100 / split.children.length;
  const hasMaximized = maximizedCamId !== null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- updates panel sizes imperatively when children change so sibling ChatViews stay mounted
  useLayoutEffect(() => {
    const prevKey = lastStructureKeyRef.current;
    lastStructureKeyRef.current = structureKey;
    if (prevKey === null || prevKey === structureKey) return;
    const handle = groupRef.current;
    if (!handle) return;
    const desiredLayout: Layout = {};
    for (let index = 0; index < split.children.length; index++) {
      desiredLayout[split.children[index]!.id] = split.sizes[index] ?? fallbackSize;
    }
    try {
      handle.setLayout(desiredLayout);
    } catch {
      // Panel registration may settle on the following frame during nested splits.
    }
  }, [fallbackSize, split.children, split.sizes, structureKey]);

  const handleLayoutChanged = (layout: Layout, meta: LayoutChangedMeta) => {
    if (!meta.isUserInteraction || hasMaximized) {
      return;
    }
    const source = meta.requestedLayout ?? layout;
    const nextSizes = split.children.map(
      (child, index) => source[child.id] ?? split.sizes[index] ?? fallbackSize,
    );
    useCamsStore.getState().setSplitSizes(camsId, split.id, nextSizes);
  };

  const maxSafeMinPercent = Math.floor(100 / split.children.length);
  const minPanelPercent = isRow
    ? Math.min(
        maxSafeMinPercent,
        containerWidth > 0 ? Math.max(10, Math.ceil((220 / containerWidth) * 100)) : 10,
      )
    : Math.min(10, maxSafeMinPercent);

  return (
    <Group
      groupRef={groupRef}
      id={split.id}
      orientation={isRow ? "horizontal" : "vertical"}
      onLayoutChanged={handleLayoutChanged}
      className="relative min-h-0 min-w-0 flex-1"
    >
      {split.children.map((child, index) => {
        const defaultPercent = split.sizes[index] ?? fallbackSize;
        const containsMaximized = !hasMaximized || nodeContainsCam(child, maximizedCamId);
        const childHidden = hidden || !containsMaximized;
        return (
          <Fragment key={child.id}>
            {index > 0 ? (
              <PanelSeparator
                className={cn(
                  "group flex shrink-0",
                  isRow ? "w-1 cursor-col-resize" : "h-1 cursor-row-resize",
                  hasMaximized && "hidden",
                )}
              >
                <div className="size-full bg-border/60 transition-colors group-hover:bg-primary/50 group-data-[separator=active]:bg-primary" />
              </PanelSeparator>
            ) : null}
            <Panel
              id={child.id}
              defaultSize={`${defaultPercent}%`}
              minSize={`${minPanelPercent}%`}
              data-cam-panel-state={
                hasMaximized ? (containsMaximized ? "maximized" : "hidden") : undefined
              }
              className="flex min-h-0 min-w-0 flex-col"
            >
              <div
                aria-hidden={childHidden || undefined}
                inert={childHidden}
                className="flex h-full min-h-0 min-w-0 flex-col"
              >
                <CamsSplitNode
                  camsId={camsId}
                  node={child}
                  focusedCamId={focusedCamId}
                  maximizedCamId={maximizedCamId}
                  hostRef={hostRef}
                  host={host}
                  rects={rects}
                  containerWidth={containerWidth}
                  bottomOverlayInsetPx={bottomOverlayInsetPx}
                  hidden={childHidden}
                />
              </div>
            </Panel>
          </Fragment>
        );
      })}
    </Group>
  );
}
