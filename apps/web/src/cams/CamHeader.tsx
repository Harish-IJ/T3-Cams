import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { CheckIcon, Maximize2Icon, Minimize2Icon, XIcon } from "lucide-react";
import { useState, type DragEvent } from "react";

import { resolveThreadStatusPill } from "../components/Sidebar.logic";
import { Button } from "../components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../components/ui/popover";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { cn } from "../lib/utils";
import { useProject, useQuietThreadShell } from "../state/entities";
import { CAM_COLORS, CAM_COLOR_STYLES, type CamColor } from "./camColors";
import { useCamDragStore } from "./camDragState";
import { camThreadLink, useOpenCam } from "./camsRoute";
import { useCamsStore } from "./camsStore";
import { listCams, type CamLeaf } from "./camsTree";

export interface CamHeaderProps {
  readonly camsId: string;
  readonly cam: CamLeaf;
  readonly focused: boolean;
  readonly hostRef?: ScopedThreadRef;
}

export function CamHeader({ camsId, cam, focused, hostRef }: CamHeaderProps) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const openCam = useOpenCam();
  const [colorPickerOpen, setColorPickerOpen] = useState(false);
  const maximized = useCamsStore((state) => state.cams[camsId]?.maximizedCamId === cam.id);
  const canDrag = useCamsStore((state) => {
    const entry = state.cams[camsId];
    return entry ? entry.maximizedCamId === null && listCams(entry.root).length > 1 : false;
  });

  const thread = useQuietThreadShell(cam.threadRef);
  const project = useProject(
    thread ? scopeProjectRef(thread.environmentId, thread.projectId) : null,
  );

  const colorStyle = CAM_COLOR_STYLES[cam.color];
  const title = cam.threadRef === null ? gt`Empty cam` : (thread?.title ?? cam.threadRef.threadId);
  const statusPill = thread ? resolveThreadStatusPill({ thread }) : null;
  const needsYou = thread !== null && (thread.hasPendingApprovals || thread.hasPendingUserInput);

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
    const store = useCamsStore.getState();
    const entry = store.cams[camsId];
    if (!entry) return;
    const nextThreaded =
      listCams(entry.root).find(
        (candidate) => candidate.id !== cam.id && candidate.threadRef !== null,
      ) ?? null;

    if (nextThreaded === null) {
      const fallbackRef = cam.threadRef ?? hostRef ?? null;
      store.closeCam(camsId, cam.id, Date.now());
      if (fallbackRef) {
        void navigate({ ...camThreadLink(fallbackRef, null), replace: true });
      }
      return;
    }

    if (!focused) {
      store.closeCam(camsId, cam.id, Date.now());
      return;
    }

    const nextRef = nextThreaded.threadRef!;
    void Promise.resolve(navigate({ ...camThreadLink(nextRef, camsId), replace: true })).then(
      () => {
        useCamsStore.getState().closeCam(camsId, cam.id, Date.now());
      },
    );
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
    useCamDragStore.getState().startCamDrag(camsId, cam.id);
  };

  const handleDragEnd = () => {
    useCamDragStore.getState().endCamDrag();
  };

  const maximizeLabel = maximized ? gt`Restore cam` : gt`Maximize cam`;
  const closeLabel = gt`Close cam`;

  return (
    <div
      data-cam-header={cam.id}
      data-cam-focused={focused ? "true" : "false"}
      data-cam-color={cam.color}
      draggable={canDrag && !colorPickerOpen}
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
              className={cn(
                "inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              )}
            />
          }
        >
          <span
            aria-hidden
            className={cn(
              "size-2.5 rounded-full transition-shadow",
              colorStyle.dotClass,
              focused &&
                cn("ring-2 ring-offset-1 ring-offset-background", colorStyle.activeRingClass),
            )}
          />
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
                    <CheckIcon className="size-3.5 text-white drop-shadow-xs" strokeWidth={2.5} />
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
