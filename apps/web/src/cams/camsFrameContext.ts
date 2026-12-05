import { createContext, type ReactNode } from "react";

export interface CamsFrame {
  readonly renderTimeline: (timeline: ReactNode) => ReactNode;
  readonly composerBanner: ReactNode;
  readonly activeColorHex: string | null;
}

export const CamsFrameContext = createContext<CamsFrame | null>(null);
