import { createContext, type ReactNode } from "react";

import type { SideChatParentPanel } from "../lib/sideChatPane";

export interface CamsGridRenderHost {
  readonly openToolDiff: SideChatParentPanel["openToolDiff"];
  readonly runShellCommand: SideChatParentPanel["runShellCommand"];
  readonly composerOverlayHeightPx: number;
}

export interface CamsFrame {
  readonly renderGrid: (host: CamsGridRenderHost) => ReactNode;
  readonly activeColorHex: string | null;
  readonly activeSendTextClass: string | null;
}

export const CamsFrameContext = createContext<CamsFrame | null>(null);
