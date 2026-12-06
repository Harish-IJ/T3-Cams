import { msg, part, plural } from "gt-react";
import { LayoutGridIcon } from "lucide-react";
import { createElement } from "react";

import type { CommandPaletteActionItem } from "../components/CommandPalette.logic";
import { m, type MessageResolver } from "../i18n/messages";
import { useOpenCam, useOpenCamsId } from "./camsRoute";
import { type Cams, useCamsStore } from "./camsStore";
import { listCams } from "./camsTree";
import { useCamsSupported } from "./camsViewport";

export function buildCamsActionItems(
  cams: ReadonlyArray<Cams>,
  open: (camsId: string) => void | Promise<void>,
  resolve: MessageResolver = m,
  excludeCamsId: string | null = null,
): CommandPaletteActionItem[] {
  return cams
    .filter((entry) => entry.id !== excludeCamsId)
    .map((entry) => {
      const count = listCams(entry.root).filter((cam) => cam.threadRef !== null).length;
      return {
        kind: "action",
        value: `cams:${entry.id}`,
        searchTerms: [entry.name, "cams"],
        title: entry.name,
        description: resolve(
          msg`${plural(
            { count },
            {
              one: part`${{ count }} cam`,
              other: part`${{ count }} cams`,
            },
          )}`,
        ),
        icon: createElement(LayoutGridIcon, { className: "size-4" }),
        run: async () => {
          await open(entry.id);
        },
      };
    });
}

export function useCamsPaletteItems(resolve: MessageResolver): CommandPaletteActionItem[] {
  const camsSupported = useCamsSupported();
  const openCam = useOpenCam();
  const openCamsId = useOpenCamsId();
  const camsById = useCamsStore((state) => (camsSupported ? state.cams : null));
  const camsOrder = useCamsStore((state) => (camsSupported ? state.order : null));

  if (!camsSupported || !camsById || !camsOrder || camsOrder.length === 0) {
    return [];
  }

  const camsList = camsOrder
    .map((id) => camsById[id])
    .filter((entry): entry is Cams => entry !== undefined);
  return buildCamsActionItems(camsList, (camsId) => openCam(camsId), resolve, openCamsId);
}
