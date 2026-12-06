import { useMediaQuery } from "../hooks/useMediaQuery";

/** Matches Sidebar's desktop breakpoint (`(min-width: 768px)`): Cams is desktop-only. */
const CAMS_SUPPORTED_MEDIA_QUERY = "(min-width: 768px)";

export function useCamsSupported(): boolean {
  return useMediaQuery(CAMS_SUPPORTED_MEDIA_QUERY);
}

export function isCamsViewportSupported(): boolean {
  if (typeof window === "undefined") return true;
  return window.matchMedia(CAMS_SUPPORTED_MEDIA_QUERY).matches;
}
