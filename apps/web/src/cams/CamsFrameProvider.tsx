import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, type ReactNode } from "react";

import {
  selectThreadPanelVisibility,
  selectThreadRightPanelState,
  useRightPanelStore,
} from "../rightPanelStore";
import { useQuietThreadShell } from "../state/entities";
import { selectThreadTerminalUiState, useTerminalUiStateStore } from "../terminalUiStateStore";
import { CAM_COLOR_STYLES } from "./camColors";
import { registerCamsCommands } from "./camsCommands";
import { CamsFrameContext, type CamsFrame } from "./camsFrameContext";
import { CamsGrid } from "./CamsGrid";
import { warnIfPastSoftLimit } from "./camsSoftLimit";
import { camThreadLink, resolveOpenCams, useOpenCam, useOpenCamsId } from "./camsRoute";
import { useCamsStore } from "./camsStore";
import { listCams } from "./camsTree";

export interface CamsFrameProviderProps {
  readonly threadRef: ScopedThreadRef;
  readonly children: ReactNode;
}

export function CamsFrameProvider({ threadRef, children }: CamsFrameProviderProps) {
  const navigate = useNavigate();
  const openCamsId = useOpenCamsId();
  const openCam = useOpenCam();
  const previousFocusRef = useRef<{
    readonly camsId: string;
    readonly threadRef: ScopedThreadRef;
  } | null>(null);
  const activeThread = useQuietThreadShell(threadRef);
  const activeThreadTitle = activeThread?.title ?? threadRef.threadId;
  const camsEntry = useCamsStore((state) => (openCamsId ? state.cams[openCamsId] : undefined));
  const routeThreadKey = scopedThreadKey(threadRef);
  const resolved = openCamsId ? resolveOpenCams(camsEntry, routeThreadKey) : null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- strips stale or mismatched ?cams search params from the router URL
  useEffect(() => {
    if (openCamsId === null || resolved !== null) return;
    void navigate({ ...camThreadLink(threadRef, null), replace: true });
  }, [navigate, openCamsId, resolved, threadRef]);

  const resolvedCamsId = resolved?.cams.id ?? null;
  const resolvedFocusedCamId = resolved?.focusedCamId ?? null;
  const storedLastFocusedCamId = resolved?.cams.lastFocusedCamId ?? null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- carries open terminal/right-panel visibility across cam switches in the same Cams
  useEffect(() => {
    const previous = previousFocusRef.current;
    if (resolvedCamsId === null) {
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
      if (nextRightPanel.surfaces.length > 0) {
        rightPanelStore.closeAllSurfaces(threadRef);
      }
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
  }, [previousFocusRef, resolvedCamsId, routeThreadKey, threadRef]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the persisted Cams focus aligned with the active route thread
  useEffect(() => {
    if (
      resolvedCamsId === null ||
      resolvedFocusedCamId === null ||
      storedLastFocusedCamId === resolvedFocusedCamId
    ) {
      return;
    }
    useCamsStore.getState().focusCam(resolvedCamsId, resolvedFocusedCamId);
  }, [resolvedCamsId, resolvedFocusedCamId, storedLastFocusedCamId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes Cams keyboard shortcuts to the global dispatcher
  useEffect(() => {
    return registerCamsCommands({
      getOpen: () =>
        resolvedCamsId !== null && resolvedFocusedCamId !== null
          ? { camsId: resolvedCamsId, focusedCamId: resolvedFocusedCamId }
          : null,
      getActiveThread: () => ({ threadRef, title: activeThreadTitle }),
      openCam,
      exitCams: (fallbackRef) => {
        void navigate({ ...camThreadLink(fallbackRef, null), replace: true });
      },
      onSoftLimit: warnIfPastSoftLimit,
    });
  }, [activeThreadTitle, navigate, openCam, resolvedCamsId, resolvedFocusedCamId, threadRef]);

  if (resolved === null) {
    return children;
  }

  const focusedCam =
    listCams(resolved.cams.root).find((cam) => cam.id === resolved.focusedCamId) ?? null;

  const frame: CamsFrame = {
    renderGrid: () => (
      <CamsGrid
        camsId={resolved.cams.id}
        focusedCamId={resolved.focusedCamId}
        hostRef={threadRef}
      />
    ),
    activeColorHex: focusedCam ? CAM_COLOR_STYLES[focusedCam.color].swatchHex : null,
  };

  return <CamsFrameContext value={frame}>{children}</CamsFrameContext>;
}
