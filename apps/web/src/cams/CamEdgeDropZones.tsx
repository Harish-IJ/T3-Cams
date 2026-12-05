import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useRef } from "react";

import {
  threadContextDropTargetProps,
  useIsThreadContextDragging,
  useThreadContextDrop,
} from "../components/chat/threadContextDrag";
import type { ThreadContextDropRef } from "../components/chat/threadContextDrop.logic";
import { cn } from "../lib/utils";
import { assignThreadToCam, warnIfPastSoftLimit } from "./camsActions";
import { useOpenCam } from "./camsRoute";
import { useCamsStore } from "./camsStore";
import { listCams, type CamLeaf, type SplitSide } from "./camsTree";

export interface CamEdgeDropZonesProps {
  readonly camsId: string;
  readonly cam: CamLeaf;
  readonly hostRef: ScopedThreadRef;
}

function toScopedThreadRef(dropRef: ThreadContextDropRef): ScopedThreadRef {
  return {
    environmentId: dropRef.environmentId,
    threadId: dropRef.threadId,
  };
}

export function CamEdgeDropZones(props: CamEdgeDropZonesProps) {
  const isDragging = useIsThreadContextDragging();
  if (!isDragging) {
    return null;
  }
  return <CamEdgeDropZonesOverlay {...props} />;
}

function CamEdgeDropZonesOverlay({ camsId, cam, hostRef }: CamEdgeDropZonesProps) {
  const gt = useGT();
  const openCam = useOpenCam();
  const rightRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const centerRef = useRef<HTMLDivElement | null>(null);

  const environmentId = cam.threadRef?.environmentId ?? hostRef.environmentId;

  const handleSplitDrop = (
    side: SplitSide,
    refs: ReadonlyArray<ThreadContextDropRef>,
    isActive: () => boolean,
  ) => {
    if (!isActive() || refs.length === 0) return;
    let anchorCamId = cam.id;
    let lastOpenedCamId = "";
    let addedAny = false;
    const store = useCamsStore.getState();
    const now = Date.now();
    for (const dropped of refs) {
      const { camId, existed } = store.addCam(
        camsId,
        { threadRef: toScopedThreadRef(dropped), nextTo: anchorCamId, side },
        now,
      );
      if (!camId) continue;
      anchorCamId = camId;
      lastOpenedCamId = camId;
      if (!existed) addedAny = true;
    }
    if (!lastOpenedCamId) return;
    const updated = useCamsStore.getState().cams[camsId];
    if (addedAny && updated) {
      warnIfPastSoftLimit(listCams(updated.root).length);
    }
    void openCam(camsId, lastOpenedCamId);
  };

  useThreadContextDrop(rightRef, environmentId, `${camsId}:${cam.id}:right`, (refs, isActive) =>
    handleSplitDrop("right", refs, isActive),
  );

  useThreadContextDrop(bottomRef, environmentId, `${camsId}:${cam.id}:down`, (refs, isActive) =>
    handleSplitDrop("down", refs, isActive),
  );

  useThreadContextDrop(centerRef, environmentId, `${camsId}:${cam.id}:center`, (refs, isActive) => {
    if (!isActive() || cam.threadRef !== null) return;
    const dropped = refs[0];
    if (!dropped) return;
    assignThreadToCam({
      camsId,
      camId: cam.id,
      threadRef: toScopedThreadRef(dropped),
      openCam,
    });
  });

  const zoneClassName =
    "group/drop-zone pointer-events-auto absolute flex items-center justify-center border-2 border-dashed border-transparent bg-transparent transition-colors data-[thread-context-over=true]:border-primary data-[thread-context-over=true]:bg-primary/15";
  const badgeClassName =
    "pointer-events-none rounded-md bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground opacity-0 shadow-xs transition-opacity group-data-[thread-context-over=true]/drop-zone:opacity-100";

  return (
    <div
      data-cam-drop-zones={cam.id}
      className="pointer-events-none absolute inset-0 z-20 overflow-hidden"
    >
      {cam.threadRef === null ? (
        <div
          ref={centerRef}
          data-cam-drop-zone="center"
          {...threadContextDropTargetProps()}
          className={cn(zoneClassName, "inset-0 z-10")}
        >
          <span className={badgeClassName}>{gt`Place here`}</span>
        </div>
      ) : null}

      <div
        ref={rightRef}
        data-cam-drop-zone="right"
        {...threadContextDropTargetProps()}
        className={cn(zoneClassName, "inset-y-0 right-0 z-20 w-1/4")}
      >
        <span className={badgeClassName}>{gt`Split right`}</span>
      </div>

      <div
        ref={bottomRef}
        data-cam-drop-zone="down"
        {...threadContextDropTargetProps()}
        className={cn(zoneClassName, "inset-x-0 bottom-0 z-20 h-1/4")}
      >
        <span className={badgeClassName}>{gt`Split down`}</span>
      </div>
    </div>
  );
}
