import type { AssistantCitation, ResponseContextRecord, ScopedThreadRef } from "@t3tools/contracts";
import { createContext, type ReactNode } from "react";

import type { AssistantCitationSourceAnchor } from "../lib/assistantTextSelection";
import type { SideChatParentPanel } from "../lib/sideChatPane";

export interface CamsGridRenderHost {
  readonly openToolDiff: SideChatParentPanel["openToolDiff"];
  readonly runShellCommand: SideChatParentPanel["runShellCommand"];
  readonly citeAssistantText?: (
    sourceThreadRef: ScopedThreadRef,
    citation: AssistantCitation,
    sourceAnchor: AssistantCitationSourceAnchor,
    navigation?: Promise<void>,
  ) => boolean;
  readonly replyToResponse?: (
    sourceThreadRef: ScopedThreadRef,
    response: ResponseContextRecord,
    navigation?: Promise<void>,
  ) => boolean;
  readonly composerOverlayHeightPx: number;
}

export interface CamsFrame {
  readonly renderGrid: (host: CamsGridRenderHost) => ReactNode;
  readonly activeColorHex: string | null;
  readonly activeSendTextClass: string | null;
}

export const CamsFrameContext = createContext<CamsFrame | null>(null);
