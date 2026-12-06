import {
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import {
  AuthOrchestrationOperateScope,
  DEFAULT_SERVER_SETTINGS,
  type EnvironmentId,
  type ScopedThreadRef,
  type T3ProjectFile,
  type ThreadId,
} from "@t3tools/contracts";
import { resolveNewThreadEnvMode, resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { T, useGT } from "gt-react";
import { PlusIcon } from "lucide-react";
import { useEffect, useRef, useSyncExternalStore } from "react";

import { Button } from "../components/ui/button";
import { toastManager } from "../components/ui/toast";
import { markPromotedDraftThreadByRef, useComposerDraftStore } from "../composerDraftStore";
import { useHandleNewThread } from "../hooks/useHandleNewThread";
import { resolveNewDraftStartFromOrigin } from "../lib/chatThreadActions";
import { peekT3ProjectFile, readT3ProjectFile } from "../lib/t3ProjectFileDefaults";
import { newDraftId, newThreadId } from "../lib/utils";
import { resolveProjectDefaultProviderModelSelection } from "../providerInstances";
import { appAtomRegistry } from "../rpc/atomRegistry";
import {
  readThreadShells,
  useProject,
  useQuietThreadShell,
  useVisibleThreadShells,
} from "../state/entities";
import { readUnloadedThreadCount } from "../state/olderSettledShelf";
import { environmentSummaries } from "../state/presentation";
import { environmentServerConfigsAtom } from "../state/server";
import { useEnvironmentScopeDenied } from "../state/session";
import { threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { DEFAULT_INTERACTION_MODE, DEFAULT_RUNTIME_MODE } from "../types";
import { assignThreadToCam } from "./camsActions";
import { useOpenCam } from "./camsRoute";
import { useCamsStore } from "./camsStore";
import { listCams } from "./camsTree";

const MAX_RECENT_THREADS = 8;
const THREAD_SHELL_WAIT_TIMEOUT_MS = 10_000;
const PROJECT_FILE_READ_TIMEOUT_MS = 2_000;

const pendingCamCreations = new Set<string>();
const pendingCamCreationListeners = new Set<() => void>();

function pendingCreationKey(camsId: string, camId: string): string {
  return `${camsId}:${camId}`;
}

function setCamCreationPending(key: string, pending: boolean): void {
  const has = pendingCamCreations.has(key);
  if (has === pending) return;
  if (pending) {
    pendingCamCreations.add(key);
  } else {
    pendingCamCreations.delete(key);
  }
  for (const listener of pendingCamCreationListeners) {
    listener();
  }
}

function subscribePendingCamCreations(listener: () => void): () => void {
  pendingCamCreationListeners.add(listener);
  return () => {
    pendingCamCreationListeners.delete(listener);
  };
}

function useCamCreationPending(camsId: string, camId: string): boolean {
  const key = pendingCreationKey(camsId, camId);
  return useSyncExternalStore(
    subscribePendingCamCreations,
    () => pendingCamCreations.has(key),
    () => false,
  );
}

function isCamStillEmpty(camsId: string, camId: string): boolean {
  const latestCams = useCamsStore.getState().cams[camsId];
  return (
    latestCams !== undefined &&
    listCams(latestCams.root).some(
      (candidate) => candidate.id === camId && candidate.threadRef === null,
    )
  );
}

function waitForThreadShell(
  environmentId: EnvironmentId,
  threadId: ThreadId,
  sequence: number,
  camsId: string,
  camId: string,
): Promise<boolean> {
  if (!isCamStillEmpty(camsId, camId)) {
    return Promise.resolve(false);
  }
  const snapshotAtom = threadEnvironment.snapshotAtom(environmentId);
  const current = appAtomRegistry.get(snapshotAtom);
  if (
    current !== null &&
    (current.snapshotSequence >= sequence ||
      current.threads.some((thread) => thread.id === threadId))
  ) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ready: boolean) => {
      if (settled) return;
      settled = true;
      unsubscribeSnapshot();
      unsubscribeCams();
      window.clearTimeout(timer);
      resolve(ready);
    };
    const unsubscribeCams = useCamsStore.subscribe(() => {
      if (!isCamStillEmpty(camsId, camId)) {
        finish(false);
      }
    });
    const unsubscribeSnapshot = appAtomRegistry.subscribe(snapshotAtom, (snapshot) => {
      if (
        snapshot !== null &&
        (snapshot.snapshotSequence >= sequence ||
          snapshot.threads.some((thread) => thread.id === threadId))
      ) {
        finish(true);
      }
    });
    const timer = window.setTimeout(() => finish(false), THREAD_SHELL_WAIT_TIMEOUT_MS);
  });
}

export interface EmptyCamProps {
  readonly camsId: string;
  readonly camId: string;
  readonly focusedThreadRef: ScopedThreadRef | null;
}

export function EmptyCam({ camsId, camId, focusedThreadRef }: EmptyCamProps) {
  const gt = useGT();
  const creating = useCamCreationPending(camsId, camId);
  const mountedRef = useRef(true);
  const createAbortRef = useRef<AbortController | null>(null);
  const openCam = useOpenCam();
  const visibleThreads = useVisibleThreadShells();
  const focusedShell = useQuietThreadShell(focusedThreadRef);
  const { defaultProjectRef, handleNewThread } = useHandleNewThread();
  const createServerThread = useOrchestrationCommand(threadEnvironment.create, {
    reportFailure: false,
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- aborts pre-commit creation state on unmount while letting already-committed threads finish assigning
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      createAbortRef.current?.abort();
    };
  }, []);

  const targetProjectRef = focusedShell
    ? scopeProjectRef(focusedShell.environmentId, focusedShell.projectId)
    : defaultProjectRef;
  const targetProject = useProject(targetProjectRef);
  const canCreateThread = !useEnvironmentScopeDenied(
    targetProjectRef?.environmentId ?? null,
    AuthOrchestrationOperateScope,
  );

  const camsEntry = useCamsStore((state) => state.cams[camsId]);
  const existingKeys = new Set(
    camsEntry
      ? listCams(camsEntry.root)
          .filter((cam) => cam.threadRef !== null)
          .map((cam) => scopedThreadKey(cam.threadRef!))
      : [],
  );

  const recentThreads = visibleThreads
    .filter(
      (thread) =>
        !existingKeys.has(scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))),
    )
    .toSorted((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .slice(0, MAX_RECENT_THREADS);

  const assignThread = (ref: ScopedThreadRef) => {
    createAbortRef.current?.abort();
    assignThreadToCam({ camsId, camId, threadRef: ref, openCam });
  };

  const runCreateNewThread = async (controller: AbortController) => {
    if (!targetProjectRef || !canCreateThread) return;
    const serverConfig = appAtomRegistry
      .get(environmentServerConfigsAtom)
      .get(targetProjectRef.environmentId);
    const serverSettings = serverConfig?.settings ?? DEFAULT_SERVER_SETTINGS;
    const projectSettings = resolveProjectSettings(
      serverSettings,
      targetProject?.id ?? targetProjectRef.projectId,
      targetProject,
    );
    const modelSelection =
      focusedShell?.modelSelection ??
      projectSettings.settings.defaultModelSelection ??
      resolveProjectDefaultProviderModelSelection(
        serverConfig?.providers ?? [],
        serverSettings,
        targetProjectRef.projectId,
      ) ??
      null;

    if (modelSelection === null) {
      if (controller.signal.aborted) return;
      await handleNewThread(targetProjectRef);
      return;
    }

    let projectFile: T3ProjectFile | null = null;
    if (
      targetProject !== null &&
      projectSettings.settings.defaultThreadEnvMode === null &&
      appAtomRegistry
        .get(environmentSummaries.connectedEnvironmentIdsAtom)
        .includes(targetProject.environmentId)
    ) {
      const cached = peekT3ProjectFile(targetProject.environmentId, targetProject.workspaceRoot);
      if (cached !== undefined) {
        projectFile = cached;
      } else {
        const readSignal = AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(PROJECT_FILE_READ_TIMEOUT_MS),
        ]);
        try {
          projectFile = await readT3ProjectFile(
            targetProject.environmentId,
            targetProject.workspaceRoot,
            readSignal,
          );
        } catch {
          projectFile = null;
        }
      }
    }
    if (controller.signal.aborted) return;

    const effectiveProjectSettings = resolveProjectSettings(
      serverSettings,
      targetProject?.id ?? targetProjectRef.projectId,
      targetProject,
      projectFile,
    );
    const initialEnvMode = resolveNewThreadEnvMode({
      projectSettings: effectiveProjectSettings,
      workspaceRoot: targetProject?.workspaceRoot ?? null,
      newProjectsRoot: serverConfig?.newProjectsRoot,
      projectHasThreads:
        readThreadShells().some(
          (thread) =>
            thread.environmentId === targetProjectRef.environmentId &&
            thread.projectId === targetProjectRef.projectId,
        ) ||
        readUnloadedThreadCount(
          [{ environmentId: targetProjectRef.environmentId, id: targetProjectRef.projectId }],
          [],
        ) > 0,
    });
    const startFromOrigin = resolveNewDraftStartFromOrigin({
      envMode: initialEnvMode,
      newWorktreesStartFromOrigin: effectiveProjectSettings.settings.newWorktreesStartFromOrigin,
    });
    const runtimeMode =
      focusedShell?.runtimeMode ??
      effectiveProjectSettings.settings.defaultRuntimeMode ??
      DEFAULT_RUNTIME_MODE;
    const interactionMode = focusedShell?.interactionMode ?? DEFAULT_INTERACTION_MODE;

    const threadId = newThreadId();
    const result = await createServerThread({
      environmentId: targetProjectRef.environmentId,
      input: {
        threadId,
        projectId: targetProjectRef.projectId,
        title: gt`New thread`,
        modelSelection,
        runtimeMode,
        interactionMode,
        branch: null,
        worktreePath: null,
      },
    });
    if (result._tag !== "Success") {
      if (mountedRef.current) {
        toastManager.add({
          type: "error",
          title: gt`Could not create thread`,
          description: gt`Try again or pick an existing thread.`,
        });
      }
      return;
    }

    const threadRef = scopeThreadRef(targetProjectRef.environmentId, threadId);
    if (initialEnvMode === "worktree") {
      const draftId = newDraftId();
      useComposerDraftStore
        .getState()
        .setLogicalProjectDraftThreadId(
          `cams:${scopedThreadKey(threadRef)}`,
          targetProjectRef,
          draftId,
          {
            threadId,
            createdAt: new Date().toISOString(),
            branch: null,
            worktreePath: null,
            envMode: "worktree",
            startFromOrigin,
            runtimeMode,
            interactionMode,
          },
        );
      markPromotedDraftThreadByRef(threadRef);
    }

    // Once created on the server, keep waiting even if the narrow tab unmounts EmptyCam,
    // stopping only if the cam is deleted/filled or the shell wait times out.
    const shellReady = await waitForThreadShell(
      targetProjectRef.environmentId,
      threadId,
      result.value.sequence,
      camsId,
      camId,
    );
    if (!shellReady) {
      if (mountedRef.current && isCamStillEmpty(camsId, camId)) {
        toastManager.add({
          type: "warning",
          title: gt`Thread is still syncing`,
          description: gt`Pick it from recent threads once it appears.`,
        });
      }
      return;
    }
    if (!isCamStillEmpty(camsId, camId)) return;

    if (mountedRef.current) {
      assignThreadToCam({ camsId, camId, threadRef, openCam });
    } else {
      useCamsStore.getState().setCamThread(camsId, camId, threadRef);
    }
  };

  const handleCreateNewThread = () => {
    if (!targetProjectRef || !canCreateThread || creating) return;
    createAbortRef.current?.abort();
    const controller = new AbortController();
    createAbortRef.current = controller;
    const creationKey = pendingCreationKey(camsId, camId);
    setCamCreationPending(creationKey, true);
    void runCreateNewThread(controller).finally(() => {
      if (createAbortRef.current === controller) {
        createAbortRef.current = null;
      }
      setCamCreationPending(creationKey, false);
    });
  };

  return (
    <div
      data-empty-cam={camId}
      className="scrollbar-gutter-both flex h-full min-h-0 flex-col items-center justify-center gap-4 overflow-y-auto p-4 text-center"
    >
      <div className="flex flex-col items-center gap-2">
        <p className="text-xs text-muted-foreground">
          <T>Pick a thread, drop one here, or start a new thread.</T>
        </p>
        <Button
          variant="outline"
          size="sm"
          disabled={targetProjectRef === null || !canCreateThread || creating}
          onClick={handleCreateNewThread}
        >
          <PlusIcon />
          <T>New thread</T>
        </Button>
      </div>

      {recentThreads.length > 0 ? (
        <div className="flex w-full max-w-xs flex-col gap-1 text-left">
          <p className="px-2 text-2xs font-medium text-muted-foreground">
            <T>Recent threads</T>
          </p>
          <ul aria-label={gt`Recent threads`} className="flex flex-col gap-0.5">
            {recentThreads.map((thread) => {
              const ref = scopeThreadRef(thread.environmentId, thread.id);
              return (
                <li key={scopedThreadKey(ref)}>
                  <button
                    type="button"
                    disabled={creating}
                    onClick={() => assignThread(ref)}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
                  >
                    <span className="min-w-0 flex-1 truncate">{thread.title}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
