import { scopeProjectRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { canSnooze } from "@t3tools/client-runtime/state/thread-settled";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";
import {
  AuthOrchestrationOperateScope,
  type ContextMenuItem,
  type ContextMenuSource,
  type EnvironmentId,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import { T, useGT, useMessages } from "gt-react";
import { CheckIcon, ChevronRightIcon } from "lucide-react";
import {
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";

import { resolveThreadStatusPill } from "../components/Sidebar.logic";
import type { SnoozePreset } from "../components/Sidebar.snooze";
import { SnoozeMenuButton } from "../components/sidebar/SidebarThreadRow";
import { Button } from "../components/ui/button";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { contextMenuSourceOf } from "../contextMenuSource";
import { useIncrementalTimelineEntries } from "../hooks/useIncrementalTimelineEntries";
import { useNowMinute } from "../hooks/useNowMinute";
import { cn } from "../lib/utils";
import { readLocalApi } from "../localApi";
import { readThreadShell, useProject, useThreadVisibleTurnItems } from "../state/entities";
import { useEnvironmentScopeDenied } from "../state/session";
import type { ChatMessage } from "../types";
import { deleteCamsWithUndo } from "./camsActions";
import { lastPrintedLine } from "./camLastLine";
import { camsCombinedStatus } from "./camsMenu.logic";
import { useOpenCam } from "./camsRoute";
import { CamStatusIndicator, resolveCamThreadActivity } from "./CamStatusIndicator";
import { type Cams, type CamsStatus, useCamsStore } from "./camsStore";
import { type CamLeaf, listCams } from "./camsTree";

type CamsContextMenuId = "rename" | "delete";

const EMPTY_MESSAGES: ReadonlyArray<ChatMessage> = Object.freeze([]);

interface CamsSidebarRowProps {
  readonly cams: Cams;
  readonly active: boolean;
  readonly focusedThreadKey?: string | null | undefined;
  readonly parentRowId?: string | undefined;
  readonly threadByKey: ReadonlyMap<string, EnvironmentThreadShell>;
  readonly timestampFormat?: TimestampFormat | undefined;
  readonly snoozeNow?: string | undefined;
  readonly supportsTriage?: ((environmentId: EnvironmentId) => boolean) | undefined;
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

function CamsSidebarChildRow({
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
  const lastLine =
    visibleTurnItems.length > 0 ? lastPrintedLine(timelineEntries, workspaceRoot) : null;

  const canTriageThread = !useEnvironmentScopeDenied(
    cam.threadRef.environmentId,
    AuthOrchestrationOperateScope,
  );
  const nowMinute = useNowMinute();
  const effectiveSnoozeNow = snoozeNow ?? nowMinute;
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
    resolveThreadListRowStatus(thread) === "ready" &&
    !backgroundWorkHoldsCompletion(thread.pendingBackgroundTasks ?? []) &&
    !(thread.interactionMode === "plan" && thread.hasActionableProposedPlan);
  const statusPill =
    rawStatusPill !== null && !isWorking && !isCompletedPill ? rawStatusPill : null;

  const childRowId = `cams:${camsId}:${cam.id}`;
  const groupRowId = `cams:${camsId}`;

  return (
    <li className="list-none">
      <div
        data-cams-sidebar-child={cam.id}
        data-cams-sidebar-child-active={focused ? "true" : "false"}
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
          "group/cams-child relative flex w-full items-start gap-1 rounded-md px-2 py-1.5 text-left transition-colors select-none",
          focused
            ? "bg-accent text-foreground"
            : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
        )}
      >
        <button
          type="button"
          data-sidebar-row={childRowId}
          data-sidebar-parent={groupRowId}
          aria-current={focused ? "page" : undefined}
          onClick={() => onOpen(camsId, cam.id)}
          className="flex min-w-0 flex-1 cursor-pointer flex-col gap-0.5 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <span className="flex min-h-4 w-full items-center gap-1.5">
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
          </span>
          {lastLine !== null ? (
            <span className="w-full truncate pl-5 text-2xs text-muted-foreground">{lastLine}</span>
          ) : null}
        </button>

        {statusPill !== null || hasRowActions ? (
          <span className="relative flex min-h-4 shrink-0 items-center">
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
                      <Button
                        type="button"
                        variant="ghost-muted"
                        size="icon-micro"
                        data-sidebar-action-for={childRowId}
                        aria-label={gt`Settle thread`}
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          onSettleThread(cam.threadRef);
                        }}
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
    </li>
  );
}

function CamsSidebarRow({
  cams,
  active,
  focusedThreadKey = null,
  parentRowId,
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

  const status = camsCombinedStatus(cams, (threadRef) => {
    const shell = threadByKey.get(scopedThreadKey(threadRef)) ?? readThreadShell(threadRef);
    return shell ? resolveThreadListRowStatus(shell) : null;
  });
  const camCount = threadedCams.length;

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

  const handleRowKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "F2" && !isRenaming) {
      event.preventDefault();
      startRename();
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
        deleteCamsWithUndo(cams.id);
      }
    })();
  };

  const groupRowId = `cams:${cams.id}`;

  return (
    <li className="list-none" data-cams-sidebar-group={cams.id}>
      <div
        data-cams-sidebar-row={cams.id}
        data-cams-status={status}
        onContextMenu={handleContextMenu}
        className={cn(
          "group/cams-row flex h-8 w-full items-center gap-1 rounded-lg px-2 text-start text-sm transition-colors select-none",
          active && !cams.expanded
            ? "bg-accent text-accent-foreground"
            : active
              ? "bg-accent/40 text-sidebar-foreground"
              : "text-sidebar-foreground hover:bg-accent/60",
        )}
      >
        <button
          type="button"
          data-sidebar-action-for={groupRowId}
          data-sidebar-toggle-for={groupRowId}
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
          <button
            type="button"
            data-sidebar-row={groupRowId}
            data-sidebar-parent={parentRowId}
            aria-current={active && !cams.expanded ? "page" : undefined}
            onClick={() => void openCam(cams.id)}
            onKeyDown={handleRowKeyDown}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-sm text-start outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <span className="min-w-0 flex-1 truncate font-medium">{cams.name}</span>
            <span className="shrink-0 tabular-nums text-2xs font-medium text-muted-foreground">
              {camCount}
            </span>
          </button>
        )}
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

export function CamsSidebarSection(props: {
  readonly rows: ReadonlyArray<Cams>;
  readonly openCamsId: string | null;
  readonly focusedThreadKey: string | null;
  readonly parentRowId?: string | undefined;
  readonly showHeader?: boolean | undefined;
  readonly hasRemainingThreads?: boolean | undefined;
  readonly threadByKey: ReadonlyMap<string, EnvironmentThreadShell>;
  readonly timestampFormat?: TimestampFormat | undefined;
  readonly snoozeNow?: string | undefined;
  readonly supportsTriage?: ((environmentId: EnvironmentId) => boolean) | undefined;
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
}) {
  const gt = useGT();
  if (props.rows.length === 0) return null;

  return (
    <>
      {props.showHeader ? (
        <li className="list-none px-2 pt-1 pb-0.5 text-3xs font-medium tracking-wider text-muted-foreground/70 uppercase">
          {gt`Cams`}
        </li>
      ) : null}
      {props.rows.map((entry) => (
        <CamsSidebarRow
          key={`cams:${entry.id}`}
          cams={entry}
          active={props.openCamsId === entry.id}
          focusedThreadKey={props.openCamsId === entry.id ? props.focusedThreadKey : null}
          parentRowId={props.parentRowId}
          threadByKey={props.threadByKey}
          timestampFormat={props.timestampFormat}
          snoozeNow={props.snoozeNow}
          supportsTriage={props.supportsTriage}
          onSettleThread={props.onSettleThread}
          onSnoozeThread={props.onSnoozeThread}
          onThreadContextMenu={props.onThreadContextMenu}
        />
      ))}
      {props.hasRemainingThreads ? (
        <li role="separator" className="my-1.5 list-none border-t border-sidebar-border/60" />
      ) : null}
    </>
  );
}
