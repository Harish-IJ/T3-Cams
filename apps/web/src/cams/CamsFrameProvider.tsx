import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, type ReactNode } from "react";

import {
  selectThreadPanelVisibility,
  selectThreadRightPanelState,
  useRightPanelStore,
} from "../rightPanelStore";
import { selectThreadTerminalUiState, useTerminalUiStateStore } from "../terminalUiStateStore";
import { CAM_COLOR_STYLES, type CamColor } from "./camColors";
import { warnIfPastSoftLimit } from "./camsActions";
import { registerCamsCommands } from "./camsCommands";
import { CamsFrameContext, type CamsFrame } from "./camsFrameContext";
import { CamsGrid } from "./CamsGrid";
import { camThreadLink, resolveOpenCams, useOpenCam, useOpenCamsId } from "./camsRoute";
import { useCamsStore } from "./camsStore";
import { findCamByThread } from "./camsTree";
import { useCamsSupported } from "./camsViewport";

export interface CamsFrameProviderProps {
  readonly threadRef: ScopedThreadRef | null;
  readonly background?: boolean;
  readonly children: ReactNode;
}

export function CamsFrameProvider({
  threadRef,
  background = false,
  children,
}: CamsFrameProviderProps) {
  const navigate = useNavigate();
  const openCamsId = useOpenCamsId();
  const openCam = useOpenCam();
  const camsSupported = useCamsSupported();
  const previousFocusRef = useRef<{
    readonly camsId: string;
    readonly threadRef: ScopedThreadRef;
  } | null>(null);
  const lastSyncedRouteRef = useRef<string | null>(null);

  const routeThreadKey = threadRef ? scopedThreadKey(threadRef) : null;
  const activeCamsId = camsSupported && threadRef !== null ? openCamsId : null;

  const focusedCamId = useCamsStore((state) => {
    if (activeCamsId === null || routeThreadKey === null) return null;
    const resolved = resolveOpenCams(state.cams[activeCamsId], routeThreadKey);
    return resolved?.focusedCamId ?? null;
  });

  const focusedCamColor = useCamsStore((state): CamColor | null => {
    if (activeCamsId === null || routeThreadKey === null) return null;
    const entry = state.cams[activeCamsId];
    if (!entry) return null;
    return findCamByThread(entry.root, routeThreadKey)?.color ?? null;
  });

  const resolvedCamsId = focusedCamId !== null ? activeCamsId : null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- strips stale or mismatched ?cams search params from the router URL
  useEffect(() => {
    if (background || !camsSupported || threadRef === null) return;
    if (openCamsId === null || resolvedCamsId !== null) return;
    void navigate({ ...camThreadLink(threadRef, null), replace: true });
  }, [background, camsSupported, navigate, openCamsId, resolvedCamsId, threadRef]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- carries open terminal/right-panel visibility across cam switches in the same Cams
  useEffect(() => {
    const previous = previousFocusRef.current;
    if (resolvedCamsId === null || threadRef === null || routeThreadKey === null) {
      previousFocusRef.current = null;
      return;
    }
    previousFocusRef.current = { camsId: resolvedCamsId, threadRef };
    if (
      previous === null ||
      previous.camsId !== resolvedCamsId ||
      scopedThreadKey(previous.threadRef) === routeThreadKey
    ) {
      return;
    }

    const terminalStore = useTerminalUiStateStore.getState();
    const prevTerminal = selectThreadTerminalUiState(
      terminalStore.terminalUiStateByThreadKey,
      previous.threadRef,
    );
    const nextTerminal = selectThreadTerminalUiState(
      terminalStore.terminalUiStateByThreadKey,
      threadRef,
    );
    if (prevTerminal.terminalOpen !== nextTerminal.terminalOpen) {
      terminalStore.setTerminalOpen(threadRef, prevTerminal.terminalOpen);
    }

    const rightPanelStore = useRightPanelStore.getState();
    const prevRightPanel = selectThreadRightPanelState(
      rightPanelStore.byThreadKey,
      previous.threadRef,
    );
    const nextRightPanel = selectThreadRightPanelState(rightPanelStore.byThreadKey, threadRef);
    if (prevRightPanel.isOpen && !nextRightPanel.isOpen) {
      rightPanelStore.show(threadRef);
    } else if (!prevRightPanel.isOpen && nextRightPanel.isOpen) {
      rightPanelStore.close(threadRef);
    }

    const prevThreadPanel = selectThreadPanelVisibility(
      rightPanelStore.threadPanelVisibilityByThreadKey,
      previous.threadRef,
    );
    const nextThreadPanel = selectThreadPanelVisibility(
      rightPanelStore.threadPanelVisibilityByThreadKey,
      threadRef,
    );
    if (prevThreadPanel.inlineOpen !== nextThreadPanel.inlineOpen) {
      rightPanelStore.setThreadPanelOpen(threadRef, "inline", prevThreadPanel.inlineOpen);
    }
    if (prevThreadPanel.popoverOpen !== nextThreadPanel.popoverOpen) {
      rightPanelStore.setThreadPanelOpen(threadRef, "popover", prevThreadPanel.popoverOpen);
    }
  }, [resolvedCamsId, routeThreadKey, threadRef]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- aligns persisted Cams focus when route navigation lands on a cam thread
  useEffect(() => {
    if (resolvedCamsId === null || focusedCamId === null || routeThreadKey === null) {
      lastSyncedRouteRef.current = null;
      return;
    }
    const syncKey = `${resolvedCamsId}:${routeThreadKey}`;
    if (lastSyncedRouteRef.current === syncKey) {
      return;
    }
    lastSyncedRouteRef.current = syncKey;
    const entry = useCamsStore.getState().cams[resolvedCamsId];
    if (entry && entry.lastFocusedCamId !== focusedCamId) {
      useCamsStore.getState().focusCam(resolvedCamsId, focusedCamId);
    }
  }, [focusedCamId, resolvedCamsId, routeThreadKey]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes Cams keyboard shortcuts while active on desktop
  useEffect(() => {
    if (background || !camsSupported || threadRef === null) return;
    return registerCamsCommands({
      getOpen: () =>
        resolvedCamsId !== null && focusedCamId !== null
          ? { camsId: resolvedCamsId, focusedCamId }
          : null,
      getActiveThread: () => threadRef,
      openCam,
      navigateToCam: (targetRef, targetCamsId) =>
        Promise.resolve(
          navigate({ ...camThreadLink(targetRef, targetCamsId), replace: true }),
        ).then(() => undefined),
      onSoftLimit: warnIfPastSoftLimit,
    });
  }, [background, camsSupported, focusedCamId, navigate, openCam, resolvedCamsId, threadRef]);

  const colorStyle = focusedCamColor ? CAM_COLOR_STYLES[focusedCamColor] : null;
  const frame: CamsFrame | null =
    resolvedCamsId !== null && focusedCamId !== null && threadRef !== null
      ? {
          renderGrid: (host) => (
            <CamsGrid
              camsId={resolvedCamsId}
              focusedCamId={focusedCamId}
              hostRef={threadRef}
              host={host}
            />
          ),
          activeColorHex: colorStyle?.swatchHex ?? null,
          activeSendTextClass: colorStyle?.sendTextClass ?? null,
        }
      : null;

  return <CamsFrameContext value={frame}>{children}</CamsFrameContext>;
}
