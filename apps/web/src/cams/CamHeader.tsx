import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowLeftRightIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  CheckIcon,
  Maximize2Icon,
  Minimize2Icon,
  MoveIcon,
  XIcon,
} from "lucide-react";
import { useState, type DragEvent, type MouseEvent } from "react";

import { resolveThreadStatusPill } from "../components/Sidebar.logic";
import { Button } from "../components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../components/ui/menu";
import { Popover, PopoverPopup, PopoverTrigger } from "../components/ui/popover";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { cn } from "../lib/utils";
import { readThreadShell, useProject, useQuietThreadShell } from "../state/entities";
import { CAM_COLORS, CAM_COLOR_STYLES, type CamColor } from "./camColors";
import { closeCamWithNavigation } from "./camsActions";
import { useCamDrag } from "./CamsGrid";
import { CamStatusIndicator, resolveCamThreadActivity } from "./CamStatusIndicator";
import { camThreadLink, useOpenCam } from "./camsRoute";
import { useCamsStore } from "./camsStore";
import { listCams, type CamLeaf } from "./camsTree";

export interface CamHeaderProps {
  readonly camsId: string;
  readonly cam: CamLeaf;
  readonly focused: boolean;
  readonly hostRef: ScopedThreadRef;
  readonly allowMaximize?: boolean;
  readonly onActivate?: () => void;
}

export function CamHeader({
  camsId,
  cam,
  focused,
  hostRef,
  allowMaximize = true,
  onActivate,
}: CamHeaderProps) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const openCam = useOpenCam();
  const isCoarsePointer = useMediaQuery({ pointer: "coarse" });
  const { startCamDrag, endCamDrag } = useCamDrag();
  const [colorPickerOpen, setColorPickerOpen] = useState(false);
  const [moveMenuOpen, setMoveMenuOpen] = useState(false);

  const camsEntry = useCamsStore((state) => state.cams[camsId]);
  const maximized = camsEntry?.maximizedCamId === cam.id;
  const hasMultipleCams = camsEntry?.root.kind === "split";
  const canDrag = !isCoarsePointer && !maximized && hasMultipleCams;
  const canMove = !maximized && hasMultipleCams;
  const canMaximize = allowMaximize && (maximized || (hasMultipleCams && cam.threadRef !== null));
  const otherCams =
    canMove && camsEntry
      ? listCams(camsEntry.root).filter((candidate) => candidate.id !== cam.id)
      : [];

  const thread = useQuietThreadShell(cam.threadRef);
  const project = useProject(
    thread ? scopeProjectRef(thread.environmentId, thread.projectId) : null,
  );

  const colorStyle = CAM_COLOR_STYLES[cam.color];
  const title = cam.threadRef === null ? gt`Empty cam` : (thread?.title ?? cam.threadRef.threadId);
  const { needsAttention: needsYou, isWorking } = resolveCamThreadActivity(thread);
  const rawStatusPill = thread ? resolveThreadStatusPill({ thread }) : null;
  const isCompletedPill =
    thread !== null &&
    hasUnseenCompletion(thread) &&
    resolveThreadListRowStatus(thread) === "ready" &&
    !backgroundWorkHoldsCompletion(thread.pendingBackgroundTasks ?? []) &&
    !(thread.interactionMode === "plan" && thread.hasActionableProposedPlan);
  const statusPill =
    rawStatusPill !== null && !isWorking && !isCompletedPill ? rawStatusPill : null;

  const handleSelectColor = (color: CamColor) => {
    useCamsStore.getState().setCamColor(camsId, cam.id, color);
    setColorPickerOpen(false);
  };

  const handleToggleMaximized = () => {
    const wasMaximized = maximized;
    useCamsStore.getState().toggleCamMaximized(camsId, cam.id);
    if (!wasMaximized && !focused && cam.threadRef !== null) {
      void openCam(camsId, cam.id);
    }
  };

  const handleClose = () => {
    closeCamWithNavigation({
      camsId,
      camId: cam.id,
      focused,
      fallbackRef: cam.threadRef ?? hostRef,
      navigateToCam: (targetRef, targetCamsId) =>
        Promise.resolve(
          navigate({ ...camThreadLink(targetRef, targetCamsId), replace: true }),
        ).then(() => undefined),
    });
  };

  const handleHeaderClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target instanceof Element && event.target.closest("button") !== null) {
      return;
    }
    onActivate?.();
  };

  const handleDragStart = (event: DragEvent<HTMLDivElement>) => {
    if (!canDrag) {
      event.preventDefault();
      return;
    }
    if (event.target instanceof Element && event.target.closest("button") !== null) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-t3-cam-id", cam.id);
    startCamDrag(camsId, cam.id);
  };

  const handleDragEnd = () => {
    endCamDrag();
  };

  const moveLabel = gt`Move cam`;
  const maximizeLabel = maximized ? gt`Restore cam` : gt`Maximize cam`;
  const closeLabel = gt`Close cam`;

  return (
    <div
      data-cam-header={cam.id}
      data-cam-focused={focused ? "true" : "false"}
      data-cam-color={cam.color}
      draggable={canDrag && !colorPickerOpen && !moveMenuOpen}
      onClick={handleHeaderClick}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      className={cn(
        "flex h-9 shrink-0 items-center gap-1.5 px-2 select-none transition-colors",
        canDrag && "cursor-grab active:cursor-grabbing",
        focused ? colorStyle.activeHeaderBgClass : "bg-muted/30",
      )}
    >
      <Popover open={colorPickerOpen} onOpenChange={setColorPickerOpen}>
        <PopoverTrigger
          render={
            <button
              type="button"
              aria-label={gt`Change cam color`}
              data-cam-color-trigger={cam.id}
              className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            />
          }
        >
          <CamStatusIndicator color={cam.color} focused={focused} thread={thread} />
        </PopoverTrigger>
        <PopoverPopup padding="compact" align="start" side="bottom">
          <div role="group" aria-label={gt`Cam color`} className="grid grid-cols-5 gap-1.5">
            {CAM_COLORS.map((color) => {
              const style = CAM_COLOR_STYLES[color];
              const selected = cam.color === color;
              return (
                <button
                  key={color}
                  type="button"
                  aria-label={m(style.label)}
                  aria-pressed={selected}
                  data-cam-color-option={color}
                  onClick={() => handleSelectColor(color)}
                  className={cn(
                    "inline-flex size-6 cursor-pointer items-center justify-center rounded-full outline-none transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    style.dotClass,
                    selected && "ring-2 ring-inset ring-foreground/80",
                  )}
                >
                  {selected ? (
                    <CheckIcon className={cn("size-3.5", style.sendTextClass)} strokeWidth={2.5} />
                  ) : null}
                </button>
              );
            })}
          </div>
        </PopoverPopup>
      </Popover>

      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        <span className="min-w-0 truncate text-xs font-medium text-foreground">{title}</span>
        {project?.title ? (
          <span className="hidden shrink-0 truncate text-2xs text-muted-foreground sm:inline">
            {project.title}
          </span>
        ) : null}
        {needsYou ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-warning-surface px-1.5 py-0.5 text-3xs font-medium text-warning-foreground">
            <span aria-hidden className="size-1.5 rounded-full bg-warning" />
            {gt`Needs you`}
          </span>
        ) : statusPill ? (
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1 text-3xs font-medium",
              statusPill.colorClass,
            )}
          >
            <span aria-hidden className={cn("size-1.5 rounded-full", statusPill.dotClass)} />
            {m(statusPill.label)}
          </span>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        {canMove ? (
          <Menu open={moveMenuOpen} onOpenChange={setMoveMenuOpen}>
            <MenuTrigger
              render={
                <Button
                  variant="ghost-muted"
                  size="icon-micro"
                  aria-label={moveLabel}
                  data-cam-move-trigger={cam.id}
                >
                  <MoveIcon />
                </Button>
              }
            />
            <MenuPopup align="end" side="bottom">
              <MenuItem
                onClick={() => useCamsStore.getState().moveCamToEdge(camsId, cam.id, "left")}
              >
                <ArrowLeftIcon />
                {gt`Move to left`}
              </MenuItem>
              <MenuItem
                onClick={() => useCamsStore.getState().moveCamToEdge(camsId, cam.id, "right")}
              >
                <ArrowRightIcon />
                {gt`Move to right`}
              </MenuItem>
              <MenuItem
                onClick={() => useCamsStore.getState().moveCamToEdge(camsId, cam.id, "top")}
              >
                <ArrowUpIcon />
                {gt`Move to top`}
              </MenuItem>
              <MenuItem
                onClick={() => useCamsStore.getState().moveCamToEdge(camsId, cam.id, "bottom")}
              >
                <ArrowDownIcon />
                {gt`Move to bottom`}
              </MenuItem>
              {otherCams.length > 0 ? <MenuSeparator /> : null}
              {otherCams.map((other) => {
                const otherTitle =
                  other.threadRef === null
                    ? gt`Empty cam`
                    : (readThreadShell(other.threadRef)?.title ?? other.threadRef.threadId);
                return (
                  <MenuItem
                    key={other.id}
                    onClick={() =>
                      useCamsStore.getState().moveCam(camsId, cam.id, other.id, "center")
                    }
                  >
                    <ArrowLeftRightIcon />
                    {gt`Swap with ${{ target: otherTitle }}`}
                  </MenuItem>
                );
              })}
            </MenuPopup>
          </Menu>
        ) : null}
        {canMaximize ? (
          <SharedTooltipTrigger
            render={
              <Button
                variant={maximized ? "secondary" : "ghost-muted"}
                size="icon-micro"
                aria-label={maximizeLabel}
                aria-pressed={maximized}
                onClick={handleToggleMaximized}
              >
                {maximized ? <Minimize2Icon /> : <Maximize2Icon />}
              </Button>
            }
            label={maximizeLabel}
            side="bottom"
          />
        ) : null}
        <SharedTooltipTrigger
          render={
            <Button
              variant="ghost-muted"
              size="icon-micro"
              aria-label={closeLabel}
              onClick={handleClose}
            >
              <XIcon />
            </Button>
          }
          label={closeLabel}
          side="bottom"
        />
      </div>
    </div>
  );
}
