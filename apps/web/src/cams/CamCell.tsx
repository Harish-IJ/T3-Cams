import type { ScopedThreadRef } from "@t3tools/contracts";
import { useState, type DragEvent, type FocusEvent, type PointerEvent } from "react";

import ChatView from "../components/ChatView";
import { BackgroundThreadContext } from "../components/chat/backgroundThread";
import { ComposerHandleContext } from "../composerHandleContext";
import type { SideChatParentPanel } from "../lib/sideChatPane";
import { cn } from "../lib/utils";
import { CAM_COLOR_STYLES } from "./camColors";
import { CamEdgeDropZones } from "./CamEdgeDropZones";
import { CamHeader } from "./CamHeader";
import { CamsFrameContext, type CamsGridRenderHost } from "./camsFrameContext";
import { useCamDrag } from "./CamsGrid";
import { useOpenCam } from "./camsRoute";
import { useCamsStore } from "./camsStore";
import type { CamDropPosition, CamLeaf } from "./camsTree";
import { EmptyCam } from "./EmptyCam";

const INTERACTIVE_TARGET_SELECTOR =
  'button, a, input, textarea, select, summary, label, [role="button"], [role="tab"], [role="checkbox"], [role="switch"], [role="menuitem"], [role="dialog"], [contenteditable="true"], [data-cam-header]';

const noop = () => {};

export interface CamCellProps {
  readonly camsId: string;
  readonly cam: CamLeaf;
  readonly focused: boolean;
  readonly hostRef: ScopedThreadRef;
  readonly host?: CamsGridRenderHost | undefined;
  readonly allowMaximize?: boolean;
  readonly hidden?: boolean;
  readonly extraBottomInsetPx?: number;
}

export function CamCell({
  camsId,
  cam,
  focused,
  hostRef,
  host,
  allowMaximize = true,
  hidden = false,
  extraBottomInsetPx = 0,
}: CamCellProps) {
  const openCam = useOpenCam();
  const colorStyle = CAM_COLOR_STYLES[cam.color];
  const { draggingCam } = useCamDrag();
  const isDraggingSelf =
    draggingCam !== null && draggingCam.camsId === camsId && draggingCam.camId === cam.id;
  const isDropTarget =
    draggingCam !== null && draggingCam.camsId === camsId && draggingCam.camId !== cam.id;

  const focusThisCam = () => {
    if (focused || cam.threadRef === null) return;
    void openCam(camsId, cam.id);
  };

  const handlePointerDownCapture = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || focused || cam.threadRef === null) return;
    if (
      event.target instanceof Element &&
      event.target.closest(INTERACTIVE_TARGET_SELECTOR) !== null
    ) {
      return;
    }
    focusThisCam();
  };

  const handleFocusCapture = (event: FocusEvent<HTMLDivElement>) => {
    if (focused || cam.threadRef === null) return;
    if (
      !(event.target instanceof Element) ||
      !event.target.matches(":focus-visible") ||
      event.target.closest("[data-cam-header]") !== null
    ) {
      return;
    }
    focusThisCam();
  };

  const parentPanel: SideChatParentPanel = {
    hostRef,
    openToolDiff: (target) => {
      const targetEnvironmentId = target.environmentId ?? cam.threadRef?.environmentId;
      host?.openToolDiff(
        targetEnvironmentId !== undefined
          ? { ...target, environmentId: targetEnvironmentId }
          : target,
      );
    },
    runShellCommand: host?.runShellCommand ?? noop,
    ...(cam.threadRef !== null && host?.citeAssistantText
      ? {
          citeAssistantText: (citation, sourceAnchor) => {
            const sourceRef = cam.threadRef;
            if (sourceRef === null || !host.citeAssistantText) return false;
            const navigation = focused ? undefined : openCam(camsId, cam.id);
            return host.citeAssistantText(sourceRef, citation, sourceAnchor, navigation);
          },
        }
      : {}),
    ...(cam.threadRef !== null && host?.replyToResponse
      ? {
          replyToResponse: (response) => {
            const sourceRef = cam.threadRef;
            if (sourceRef === null || !host.replyToResponse) return false;
            const navigation = focused ? undefined : openCam(camsId, cam.id);
            return host.replyToResponse(sourceRef, response, navigation);
          },
        }
      : {}),
  };

  return (
    <div
      data-cam-cell={cam.id}
      data-cam-focused={focused ? "true" : "false"}
      data-cam-hidden={hidden ? "true" : "false"}
      data-cam-color={cam.color}
      onPointerDownCapture={handlePointerDownCapture}
      onFocusCapture={handleFocusCapture}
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
            "cam-active-border-fade pointer-events-none absolute inset-0 z-20 border-x-2 border-t-2",
            colorStyle.activeBorderClass,
          )}
        />
      ) : null}
      <CamHeader
        camsId={camsId}
        cam={cam}
        focused={focused}
        hostRef={hostRef}
        allowMaximize={allowMaximize}
        onActivate={focusThisCam}
      />
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden pr-1">
        {cam.threadRef === null ? (
          <EmptyCam camsId={camsId} camId={cam.id} focusedThreadRef={hostRef} />
        ) : (
          <div data-cam-chat-pane={cam.threadRef.threadId} className="flex h-full min-h-0 flex-col">
            <BackgroundThreadContext value={!focused}>
              <CamsFrameContext value={null}>
                <ComposerHandleContext value={null}>
                  <ChatView
                    environmentId={cam.threadRef.environmentId}
                    threadId={cam.threadRef.threadId}
                    routeKind="server"
                    embedded={parentPanel}
                    hideComposer
                    extraBottomInsetPx={extraBottomInsetPx}
                  />
                </ComposerHandleContext>
              </CamsFrameContext>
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
  const { endCamDrag } = useCamDrag();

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
    endCamDrag();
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
            "pointer-events-none absolute rounded-sm border-2 border-primary bg-primary/15 transition-opacity",
            DROP_ZONE_PREVIEW_CLASS[hoverZone],
          )}
        />
      ) : null}
    </div>
  );
}
