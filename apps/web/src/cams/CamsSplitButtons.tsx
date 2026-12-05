import { useAtomValue } from "@effect/atom-react";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { Columns2Icon, Rows2Icon } from "lucide-react";

import { Button } from "../components/ui/button";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { shortcutLabelForCommand } from "../keybindings";
import { primaryServerKeybindingsAtom } from "../state/server";
import { warnIfPastSoftLimit } from "./camsActions";
import { splitFromThread } from "./camsCommands";
import { useOpenCam, useOpenCamsId } from "./camsRoute";
import type { SplitSide } from "./camsTree";
import { useCamsSupported } from "./camsViewport";

export interface CamsSplitButtonsProps {
  readonly threadRef: ScopedThreadRef;
}

export function CamsSplitButtons({ threadRef }: CamsSplitButtonsProps) {
  const camsSupported = useCamsSupported();
  const gt = useGT();
  const openCamsId = useOpenCamsId();
  const openCam = useOpenCam();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);

  if (!camsSupported) {
    return null;
  }

  const splitRightShortcut = shortcutLabelForCommand(keybindings, "cams.splitRight");
  const splitDownShortcut = shortcutLabelForCommand(keybindings, "cams.splitDown");
  const splitRightLabel = gt`Split cam right`;
  const splitDownLabel = gt`Split cam down`;

  const handleSplit = (side: SplitSide) => {
    const { camsId, focusCamId, camCount } = splitFromThread({
      threadRef,
      openCamsId,
      side,
      now: Date.now(),
    });
    warnIfPastSoftLimit(camCount);
    void openCam(camsId, focusCamId);
  };

  return (
    <div className="flex shrink-0 items-center gap-0.5 [-webkit-app-region:no-drag]">
      <SharedTooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost-muted"
            size="icon-xs"
            aria-label={splitRightLabel}
            data-cams-split="right"
            onClick={() => handleSplit("right")}
          />
        }
        label={splitRightShortcut ? `${splitRightLabel} (${splitRightShortcut})` : splitRightLabel}
        side="bottom"
      >
        <Columns2Icon aria-hidden />
      </SharedTooltipTrigger>
      <SharedTooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost-muted"
            size="icon-xs"
            aria-label={splitDownLabel}
            data-cams-split="down"
            onClick={() => handleSplit("down")}
          />
        }
        label={splitDownShortcut ? `${splitDownLabel} (${splitDownShortcut})` : splitDownLabel}
        side="bottom"
      >
        <Rows2Icon aria-hidden />
      </SharedTooltipTrigger>
    </div>
  );
}
