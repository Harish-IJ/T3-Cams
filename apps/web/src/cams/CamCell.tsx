import type { ScopedThreadRef } from "@t3tools/contracts";
import { useState, type DragEvent, type PointerEvent, type ReactNode } from "react";

import ChatView from "../components/ChatView";
import { BackgroundThreadContext } from "../components/chat/backgroundThread";
import { ComposerHandleContext } from "../composerHandleContext";
import type { SideChatParentPanel } from "../lib/sideChatPane";
import { cn } from "../lib/utils";
import { CAM_COLOR_STYLES } from "./camColors";
import { useCamDragStore } from "./camDragState";
import { CamEdgeDropZones } from "./CamEdgeDropZones";
import { CamHeader } from "./CamHeader";
import { useOpenCam } from "./camsRoute";
import { useCamsStore } from "./camsStore";
import type { CamDropPosition, CamLeaf } from "./camsTree";
import { EmptyCam } from "./EmptyCam";

const INTERACTIVE_TARGET_SELECTOR =
  'button, a, input, textarea, select, [role="menuitem"], [role="dialog"], [contenteditable="true"]';

const noop = () => {};

export interface CamCellProps {
  readonly camsId: string;
  readonly cam: CamLeaf;
  readonly focused: boolean;
  readonly hostRef: ScopedThreadRef;
  readonly timeline?: ReactNode;
  readonly extraBottomInsetPx?: number;
}

export function CamCell({ camsId, cam, focused, hostRef, extraBottomInsetPx = 0 }: CamCellProps) {
  const openCam = useOpenCam();
  const colorStyle = CAM_COLOR_STYLES[cam.color];
  const draggingCam = useCamDragStore((state) => state.draggingCam);
  const isDraggingSelf =
    draggingCam !== null && draggingCam.camsId === camsId && draggingCam.camId === cam.id;
  const isDropTarget =
    draggingCam !== null && draggingCam.camsId === camsId && draggingCam.camId !== cam.id;

  const handlePointerDownCapture = (event: PointerEvent<HTMLDivElement>) => {
    if (focused || cam.threadRef === null) return;
    if (
      event.target instanceof Element &&
      event.target.closest(INTERACTIVE_TARGET_SELECTOR) !== null
    ) {
      return;
    }
    openCam(camsId, cam.id);
  };

  const parentPanel: SideChatParentPanel = {
    hostRef,
    openToolDiff: noop,
    runShellCommand: noop,
  };

  return (
    <div
      data-cam-cell={cam.id}
      data-cam-focused={focused ? "true" : "false"}
      data-cam-color={cam.color}
      onPointerDownCapture={handlePointerDownCapture}
      className={cn(
        "relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-background",
        focused ? "z-10" : "border border-border/60",
        isDraggingSelf && "opacity-60",
      )}
    >
      {focused ? (
        <div
          aria-hidden
          data-cam-active-border={cam.id}
          className={cn(
            "pointer-events-none absolute inset-0 z-20 border-x-2 border-t-2",
            colorStyle.activeBorderClass,
          )}
          style={{
            maskImage:
              "linear-gradient(to bottom, black 0%, black 45%, rgba(0, 0, 0, 0.25) 62%, transparent 75%, transparent 100%)",
            WebkitMaskImage:
              "linear-gradient(to bottom, black 0%, black 45%, rgba(0, 0, 0, 0.25) 62%, transparent 75%, transparent 100%)",
          }}
        />
      ) : null}
      <CamHeader camsId={camsId} cam={cam} focused={focused} hostRef={hostRef} />
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {cam.threadRef === null ? (
          <EmptyCam camsId={camsId} camId={cam.id} focusedThreadRef={hostRef} />
        ) : (
          <div
            data-side-chat-pane={cam.threadRef.threadId}
            className="flex h-full min-h-0 flex-col"
          >
            <BackgroundThreadContext value={!focused}>
              <ComposerHandleContext value={null}>
                <ChatView
                  environmentId={cam.threadRef.environmentId}
                  threadId={cam.threadRef.threadId}
                  routeKind="server"
                  embedded={parentPanel}
                  composerVisibility="never"
                  extraBottomInsetPx={extraBottomInsetPx}
                />
              </ComposerHandleContext>
            </BackgroundThreadContext>
          </div>
        )}
      </div>
      <CamEdgeDropZones camsId={camsId} cam={cam} hostRef={hostRef} />
      {isDropTarget ? (
        <CamRearrangeDropOverlay
          camsId={camsId}
          sourceCamId={draggingCam.camId}
          targetCamId={cam.id}
        />
      ) : null}
    </div>
  );
}

function computeDropZone(clientX: number, clientY: number, rect: DOMRect): CamDropPosition {
  if (rect.width <= 0 || rect.height <= 0) {
    return "center";
  }
  const relX = (clientX - rect.left) / rect.width;
  const relY = (clientY - rect.top) / rect.height;
  if (relY < 0.25) return "top";
  if (relY > 0.75) return "bottom";
  if (relX < 0.25) return "left";
  if (relX > 0.75) return "right";
  return "center";
}

const DROP_ZONE_PREVIEW_CLASS: Record<CamDropPosition, string> = {
  top: "inset-x-0 top-0 h-1/2",
  bottom: "inset-x-0 bottom-0 h-1/2",
  left: "inset-y-0 left-0 w-1/2",
  right: "inset-y-0 right-0 w-1/2",
  center: "inset-1",
};

function CamRearrangeDropOverlay({
  camsId,
  sourceCamId,
  targetCamId,
}: {
  readonly camsId: string;
  readonly sourceCamId: string;
  readonly targetCamId: string;
}) {
  const [hoverZone, setHoverZone] = useState<CamDropPosition | null>(null);

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const zone = computeDropZone(
      event.clientX,
      event.clientY,
      event.currentTarget.getBoundingClientRect(),
    );
    if (zone !== hoverZone) {
      setHoverZone(zone);
    }
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) {
      return;
    }
    setHoverZone(null);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const zone =
      hoverZone ??
      computeDropZone(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect());
    setHoverZone(null);
    useCamsStore.getState().moveCam(camsId, sourceCamId, targetCamId, zone);
    useCamDragStore.getState().endCamDrag();
  };

  return (
    <div
      data-cam-rearrange-overlay={targetCamId}
      data-cam-rearrange-zone={hoverZone ?? ""}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="pointer-events-auto absolute inset-0 z-30"
    >
      {hoverZone !== null ? (
        <div
          aria-hidden
          data-cam-rearrange-preview={hoverZone}
          className={cn(
            "pointer-events-none absolute rounded-sm border-2 border-primary bg-primary/15 transition-all",
            DROP_ZONE_PREVIEW_CLASS[hoverZone],
          )}
        />
      ) : null}
    </div>
  );
}
