import { createContext, type ReactNode } from "react";

export interface CamsFrame {
  readonly renderGrid: () => ReactNode;
  readonly activeColorHex: string | null;
}

export const CamsFrameContext = createContext<CamsFrame | null>(null);
