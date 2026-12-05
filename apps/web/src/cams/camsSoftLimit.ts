import { msg } from "gt-react";

import { toastManager } from "../components/ui/toast";
import { m } from "../i18n/messages";
import { CAMS_SOFT_LIMIT } from "./camsStore";

export function warnIfPastSoftLimit(camCount: number): void {
  if (camCount <= CAMS_SOFT_LIMIT) {
    return;
  }
  toastManager.add({
    type: "warning",
    title: m(msg("Many cams open")),
    description: m(
      msg(
        "You have {count} cams open. Consider closing some or switching them to live feed for smoother performance.",
      ),
      { count: camCount },
    ),
  });
}
