import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { part, plural, useGT } from "gt-react";
import { LayoutGridIcon } from "lucide-react";
import { useId } from "react";

import { ThreadDetailsControl } from "../components/chat/ThreadDetailsControl";
import { ThreadDetailsSection } from "../components/chat/ThreadDetailsSection";
import {
  THREAD_DETAILS_PANEL_ICON_CLASS,
  THREAD_DETAILS_PANEL_LABEL_CLASS,
} from "../components/chat/threadDetailsPanelStyles";
import { useOpenCam } from "./camsRoute";
import { camsForThread, useCamsStore } from "./camsStore";
import { listCams } from "./camsTree";
import { useCamsSupported } from "./camsViewport";

export interface ThreadCamsBlockProps {
  readonly threadRef: ScopedThreadRef;
}

export function ThreadCamsBlock({ threadRef }: ThreadCamsBlockProps) {
  const camsSupported = useCamsSupported();
  const gt = useGT();
  const headingId = useId();
  const openCam = useOpenCam();
  const cams = useCamsStore((state) => (camsSupported ? state.cams : null));
  const order = useCamsStore((state) => (camsSupported ? state.order : null));

  if (!camsSupported || !cams || !order || order.length === 0) {
    return null;
  }

  const matching = camsForThread({ cams, order }, scopedThreadKey(threadRef));
  if (matching.length === 0) {
    return null;
  }

  return (
    <ThreadDetailsSection headingId={headingId} title={gt`Cams`}>
      <div className="flex flex-col gap-0.5">
        {matching.map((entry) => {
          const count = listCams(entry.root).filter((cam) => cam.threadRef !== null).length;
          const countLabel = gt`${plural(
            { count },
            {
              one: part`${{ count }} cam`,
              other: part`${{ count }} cams`,
            },
          )}`;
          return (
            <ThreadDetailsControl
              key={entry.id}
              size="xs"
              variant="ghost"
              part="row"
              panel
              data-thread-cams-link={entry.id}
              onClick={() => openCam(entry.id)}
            >
              <LayoutGridIcon className={THREAD_DETAILS_PANEL_ICON_CLASS} aria-hidden />
              <span className={THREAD_DETAILS_PANEL_LABEL_CLASS}>{entry.name}</span>
              <span className="ml-auto shrink-0 text-2xs text-muted-foreground tabular-nums">
                {countLabel}
              </span>
            </ThreadDetailsControl>
          );
        })}
      </div>
    </ThreadDetailsSection>
  );
}
