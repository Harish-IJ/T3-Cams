import { scopeProjectRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { canSnooze } from "@t3tools/client-runtime/state/thread-settled";
import {
  AuthOrchestrationOperateScope,
  type ContextMenuItem,
  type ContextMenuSource,
  type EnvironmentId,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { T, useGT, useMessages } from "gt-react";
import { CheckIcon, ChevronRightIcon } from "lucide-react";
import {
  memo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";

import {
  hasUnseenCompletion,
  resolveSidebarRowStatus,
  resolveThreadStatusPill,
  type SidebarThreadStatus,
} from "../components/Sidebar.logic";
import type { SnoozePreset } from "../components/Sidebar.snooze";
import { SnoozeMenuButton } from "../components/sidebar/SidebarThreadRow";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { contextMenuSourceOf } from "../contextMenuSource";
import { useIncrementalTimelineEntries } from "../hooks/useIncrementalTimelineEntries";
import { cn } from "../lib/utils";
import { readLocalApi } from "../localApi";
import { readThreadShell, useProject, useThreadVisibleTurnItems } from "../state/entities";
import { useEnvironmentScopeDenied } from "../state/session";
import type { ChatMessage } from "../types";
import { CamStatusIndicator, resolveCamThreadActivity } from "./CamStatusIndicator";
import { lastPrintedLine } from "./camLastLine";
import { useOpenCam } from "./camsRoute";
import { type Cams, type CamsStatus, combineCamsStatus, useCamsStore } from "./camsStore";
import { type CamLeaf, listCams } from "./camsTree";

type CamsContextMenuId = "rename" | "delete";

const EMPTY_MESSAGES: ReadonlyArray<ChatMessage> = Object.freeze([]);

export interface CamsSidebarRowProps {
  readonly cams: Cams;
  readonly active: boolean;
  readonly focusedThreadKey?: string | null;
  readonly threadByKey: ReadonlyMap<string, EnvironmentThreadShell>;
  readonly timestampFormat?: TimestampFormat;
  readonly snoozeNow?: string;
  readonly supportsTriage?: (environmentId: EnvironmentId) => boolean;
  readonly onSettleThread?: (threadRef: ScopedThreadRef) => void;
  readonly onSnoozeThread?: (
    threadRef: ScopedThreadRef,
    preset: Pick<SnoozePreset, "snoozedUntil">,
  ) => void;
  readonly onThreadContextMenu?: (
    threadRef: ScopedThreadRef,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
}

const STATUS_DOT_CLASS: Record<CamsStatus, string> = {
  "needs-you": "bg-warning",
  working: "bg-info",
  settled: "bg-muted-foreground/45",
};

function CamsRenameInput(props: {
  readonly title: string;
  readonly onTitleChange: (title: string) => void;
  readonly onCommit: () => void;
  readonly onCancel: () => void;
}) {
  // Enter and Escape blur the input as it unmounts; that blur must not commit again.
  const settledRef = useRef(false);
  const gt = useGT();
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      event.preventDefault();
      settledRef.current = true;
      props.onCommit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      settledRef.current = true;
      props.onCancel();
    }
  };

  return (
    <input
      autoFocus
      value={props.title}
      dir="auto"
      aria-label={gt`Cams name`}
      onChange={(event) => props.onTitleChange(event.target.value)}
      onFocus={(event) => event.currentTarget.select()}
      onKeyDown={handleKeyDown}
      onBlur={() => {
        if (!settledRef.current) props.onCommit();
      }}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      className="min-w-0 flex-1 rounded-sm bg-card px-1 text-sm font-medium text-card-foreground outline-none ring-1 ring-inset ring-input focus:ring-foreground"
    />
  );
}

interface CamsSidebarChildRowProps {
  readonly camsId: string;
  readonly cam: CamLeaf & { readonly threadRef: ScopedThreadRef };
  readonly thread: EnvironmentThreadShell | null;
  readonly focused: boolean;
  readonly timestampFormat: TimestampFormat;
  readonly snoozeNow: string | undefined;
  readonly triageSupported: boolean;
  readonly onOpen: (camsId: string, camId: string) => void;
  readonly onSettleThread?: ((threadRef: ScopedThreadRef) => void) | undefined;
  readonly onSnoozeThread?:
    | ((threadRef: ScopedThreadRef, preset: Pick<SnoozePreset, "snoozedUntil">) => void)
    | undefined;
  readonly onThreadContextMenu?:
    | ((
        threadRef: ScopedThreadRef,
        position: { x: number; y: number },
        source: ContextMenuSource,
      ) => void)
    | undefined;
}

const CamsSidebarChildRow = memo(function CamsSidebarChildRow({
  camsId,
  cam,
  thread,
  focused,
  timestampFormat,
  snoozeNow,
  triageSupported,
  onOpen,
  onSettleThread,
  onSnoozeThread,
  onThreadContextMenu,
}: CamsSidebarChildRowProps) {
  const gt = useGT();
  const messages = useMessages();
  const [snoozeMenuOpenRaw, setSnoozeMenuOpen] = useState(false);
  const [fallbackNow] = useState(() => new Date().toISOString());

  const threadKey = scopedThreadKey(cam.threadRef);
  const visibleTurnItems = useThreadVisibleTurnItems(cam.threadRef);
  const timelineEntries = useIncrementalTimelineEntries(threadKey, {
    visibleTurnItems,
    optimisticMessages: EMPTY_MESSAGES,
    anchoredMessages: EMPTY_MESSAGES,
  });
  const project = useProject(
    thread ? scopeProjectRef(thread.environmentId, thread.projectId) : null,
  );
  const workspaceRoot = thread?.worktreePath ?? project?.workspaceRoot ?? undefined;
  const lastLine = lastPrintedLine(timelineEntries, workspaceRoot);

  const canTriageThread = !useEnvironmentScopeDenied(
    cam.threadRef.environmentId,
    AuthOrchestrationOperateScope,
  );
  const effectiveSnoozeNow = snoozeNow ?? fallbackNow;
  const showSnoozeButton =
    thread !== null &&
    canTriageThread &&
    triageSupported &&
    onSnoozeThread !== undefined &&
    canSnooze(thread, { now: effectiveSnoozeNow });
  const showSettleButton =
    thread !== null &&
    canTriageThread &&
    triageSupported &&
    onSettleThread !== undefined &&
    thread.settledOverride !== "settled";
  if (snoozeMenuOpenRaw && !showSnoozeButton) setSnoozeMenuOpen(false);
  const snoozeMenuOpen = snoozeMenuOpenRaw && showSnoozeButton;
  const hasRowActions = showSnoozeButton || showSettleButton;

  const title = thread?.title ?? cam.threadRef.threadId;
  const { isWorking } = resolveCamThreadActivity(thread);
  const rawStatusPill = thread ? resolveThreadStatusPill({ thread }) : null;
  const isCompletedPill =
    thread !== null &&
    hasUnseenCompletion(thread) &&
    resolveSidebarRowStatus(thread) === "ready" &&
    !(thread.interactionMode === "plan" && thread.hasActionableProposedPlan);
  const statusPill =
    rawStatusPill !== null && !isWorking && !isCompletedPill ? rawStatusPill : null;

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onOpen(camsId, cam.id);
    }
  };

  return (
    <li className="list-none">
      <div
        role="button"
        tabIndex={0}
        aria-current={focused ? "page" : undefined}
        data-cams-sidebar-child={cam.id}
        data-cams-sidebar-child-active={focused ? "true" : "false"}
        onClick={() => onOpen(camsId, cam.id)}
        onKeyDown={handleKeyDown}
        onContextMenu={(event) => {
          if (!onThreadContextMenu) return;
          event.preventDefault();
          event.stopPropagation();
          onThreadContextMenu(
            cam.threadRef,
            { x: event.clientX, y: event.clientY },
            contextMenuSourceOf(event),
          );
        }}
        className={cn(
          "group/cams-child flex w-full cursor-pointer flex-col gap-0.5 rounded-md px-2 py-1.5 text-left transition-colors outline-none select-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          focused
            ? "bg-accent text-foreground"
            : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
        )}
      >
        <div className="relative flex min-h-4 items-center gap-1.5">
          <CamStatusIndicator
            color={cam.color}
            focused={focused}
            thread={thread}
            variant="sidebar"
          />
          <span
            className={cn(
              "min-w-0 flex-1 truncate text-xs font-medium",
              focused ? "text-foreground" : "text-sidebar-foreground",
            )}
          >
            {title}
          </span>
          {statusPill !== null || hasRowActions ? (
            <span className="relative flex shrink-0 items-center">
              {statusPill !== null ? (
                <span
                  data-cams-sidebar-child-status={cam.id}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1 text-3xs font-medium",
                    statusPill.colorClass,
                    hasRowActions &&
                      "group-hover/cams-child:opacity-0 group-focus-within/cams-child:opacity-0",
                    snoozeMenuOpen && "opacity-0",
                  )}
                >
                  <span aria-hidden className={cn("size-1.5 rounded-full", statusPill.dotClass)} />
                  {messages(statusPill.label)}
                </span>
              ) : null}
              {hasRowActions ? (
                <span
                  className={cn(
                    "pointer-events-none flex items-center opacity-0 transition-opacity group-hover/cams-child:pointer-events-auto group-hover/cams-child:opacity-100 group-focus-within/cams-child:pointer-events-auto group-focus-within/cams-child:opacity-100",
                    statusPill !== null && "absolute right-0",
                    snoozeMenuOpen && "pointer-events-auto opacity-100",
                  )}
                >
                  {showSnoozeButton ? (
                    <SnoozeMenuButton
                      open={snoozeMenuOpen}
                      onOpenChange={setSnoozeMenuOpen}
                      onSnooze={(preset) => onSnoozeThread(cam.threadRef, preset)}
                      timestampFormat={timestampFormat}
                      environmentId={cam.threadRef.environmentId}
                    />
                  ) : null}
                  {showSettleButton ? (
                    <SharedTooltipTrigger
                      side="right"
                      render={
                        <button
                          type="button"
                          aria-label={gt`Settle thread`}
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            onSettleThread(cam.threadRef);
                          }}
                          className="inline-flex cursor-pointer items-center rounded-md bg-transparent px-1.5 py-0.5 text-xs text-muted-foreground hover:text-foreground"
                        />
                      }
                      label={
                        <>
                          <T>Settle thread</T>
                        </>
                      }
                    >
                      <CheckIcon className="size-3" />
                    </SharedTooltipTrigger>
                  ) : null}
                </span>
              ) : null}
            </span>
          ) : null}
        </div>
        <div className="truncate pl-5 text-2xs text-muted-foreground">
          {lastLine ?? gt`No messages yet`}
        </div>
      </div>
    </li>
  );
});

export function CamsSidebarRow({
  cams,
  active,
  focusedThreadKey = null,
  threadByKey,
  timestampFormat = "locale",
  snoozeNow,
  supportsTriage,
  onSettleThread,
  onSnoozeThread,
  onThreadContextMenu,
}: CamsSidebarRowProps) {
  const gt = useGT();
  const openCam = useOpenCam();
  const [isRenaming, setIsRenaming] = useState(false);
  const [renamingTitle, setRenamingTitle] = useState("");

  const allCams = listCams(cams.root);
  const threadedCams = allCams.filter(
    (cam): cam is typeof cam & { readonly threadRef: ScopedThreadRef } => cam.threadRef !== null,
  );

  const childStatuses: Array<SidebarThreadStatus> = [];
  for (const cam of threadedCams) {
    const threadKey = scopedThreadKey(cam.threadRef);
    const shell = threadByKey.get(threadKey) ?? readThreadShell(cam.threadRef);
    if (shell) {
      childStatuses.push(resolveSidebarRowStatus(shell));
    }
  }
  const status = combineCamsStatus(childStatuses);
  const camCount = allCams.length;

  const startRename = () => {
    setRenamingTitle(cams.name);
    setIsRenaming(true);
  };

  const commitRename = () => {
    const trimmed = renamingTitle.trim();
    if (trimmed.length > 0 && trimmed !== cams.name) {
      useCamsStore.getState().renameCams(cams.id, trimmed);
    }
    setIsRenaming(false);
  };

  const cancelRename = () => {
    setIsRenaming(false);
  };

  const handleRowClick = () => {
    if (isRenaming) return;
    void openCam(cams.id);
  };

  const handleRowKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "F2" && !isRenaming) {
      event.preventDefault();
      startRename();
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      void openCam(cams.id);
    }
  };

  const handleToggleExpanded = (event: ReactMouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    useCamsStore.getState().setExpanded(cams.id, !cams.expanded);
  };

  const handleOpenChild = (camsId: string, camId: string) => {
    void openCam(camsId, camId);
  };

  const handleContextMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const api = readLocalApi();
    if (!api) return;
    const position = { x: event.clientX, y: event.clientY };
    const source = contextMenuSourceOf(event);
    const items: ReadonlyArray<ContextMenuItem<CamsContextMenuId>> = [
      { id: "rename", label: gt`Rename`, icon: "pencil" },
      {
        id: "delete",
        label: gt`Delete Cams`,
        icon: "trash",
        destructive: true,
        separatorBefore: true,
      },
    ];
    void (async () => {
      const clicked = await settlePromise(() => api.contextMenu.show(items, position, source));
      if (clicked._tag === "Failure" || clicked.value === null) return;
      if (clicked.value === "rename") {
        startRename();
      } else if (clicked.value === "delete") {
        useCamsStore.getState().deleteCams(cams.id);
      }
    })();
  };

  return (
    <li className="list-none" data-cams-sidebar-group={cams.id}>
      <div
        role="button"
        tabIndex={0}
        aria-current={active && !cams.expanded ? "page" : undefined}
        data-cams-sidebar-row={cams.id}
        data-cams-status={status}
        onClick={handleRowClick}
        onKeyDown={handleRowKeyDown}
        onContextMenu={handleContextMenu}
        className={cn(
          "group/cams-row flex h-8 w-full cursor-pointer items-center gap-1.5 rounded-lg px-2 text-start text-sm transition-colors outline-none select-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          active && !cams.expanded
            ? "bg-accent text-accent-foreground"
            : active
              ? "bg-accent/40 text-sidebar-foreground"
              : "text-sidebar-foreground hover:bg-accent/60",
        )}
      >
        <button
          type="button"
          aria-label={cams.expanded ? gt`Collapse Cams` : gt`Expand Cams`}
          aria-expanded={cams.expanded}
          data-cams-sidebar-toggle={cams.id}
          onClick={handleToggleExpanded}
          className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <ChevronRightIcon
            aria-hidden
            className={cn("size-3.5 transition-transform", cams.expanded && "rotate-90")}
          />
        </button>

        <span
          aria-hidden
          className={cn("size-2 shrink-0 rounded-full", STATUS_DOT_CLASS[status])}
        />

        {isRenaming ? (
          <CamsRenameInput
            title={renamingTitle}
            onTitleChange={setRenamingTitle}
            onCommit={commitRename}
            onCancel={cancelRename}
          />
        ) : (
          <span className="min-w-0 flex-1 truncate font-medium">{cams.name}</span>
        )}

        <span className="shrink-0 tabular-nums text-2xs font-medium text-muted-foreground">
          {camCount}
        </span>
      </div>

      {cams.expanded && threadedCams.length > 0 ? (
        <ul
          data-cams-sidebar-children={cams.id}
          className="mt-0.5 ml-3 flex flex-col gap-0.5 border-l border-sidebar-border/60 pl-2"
        >
          {threadedCams.map((cam) => {
            const threadKey = scopedThreadKey(cam.threadRef);
            const thread = threadByKey.get(threadKey) ?? readThreadShell(cam.threadRef);
            return (
              <CamsSidebarChildRow
                key={cam.id}
                camsId={cams.id}
                cam={cam}
                thread={thread}
                focused={active && focusedThreadKey === threadKey}
                timestampFormat={timestampFormat}
                snoozeNow={snoozeNow}
                triageSupported={supportsTriage?.(cam.threadRef.environmentId) ?? false}
                onOpen={handleOpenChild}
                onSettleThread={onSettleThread}
                onSnoozeThread={onSnoozeThread}
                onThreadContextMenu={onThreadContextMenu}
              />
            );
          })}
        </ul>
      ) : null}
    </li>
  );
}
