import { msg } from "gt-react";
import { LayoutGridIcon } from "lucide-react";
import { createElement } from "react";

import type { CommandPaletteActionItem } from "../components/CommandPalette.logic";
import { m, type MessageResolver } from "../i18n/messages";
import type { Cams } from "./camsStore";
import { listCams } from "./camsTree";

export function buildCamsActionItems(
  cams: ReadonlyArray<Cams>,
  open: (camsId: string) => void,
  resolve: MessageResolver = m,
): CommandPaletteActionItem[] {
  return cams.map((entry) => {
    const count = listCams(entry.root).length;
    return {
      kind: "action",
      value: `cams:${entry.id}`,
      searchTerms: [entry.name, "cams"],
      title: entry.name,
      description: count === 1 ? resolve(msg("1 cam")) : resolve(msg`${{ count }} cams`),
      icon: createElement(LayoutGridIcon, { className: "size-4" }),
      run: async () => {
        open(entry.id);
      },
    };
  });
}
