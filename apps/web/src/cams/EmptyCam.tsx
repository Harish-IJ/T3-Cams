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
  type ThreadId,
} from "@t3tools/contracts";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { T, useGT } from "gt-react";
import { PlusIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "../components/ui/button";
import { useHandleNewThread } from "../hooks/useHandleNewThread";
import { newThreadId } from "../lib/utils";
import { resolveProjectDefaultProviderModelSelection } from "../providerInstances";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { useProject, useQuietThreadShell, useVisibleThreadShells } from "../state/entities";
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
const THREAD_SHELL_WAIT_TIMEOUT_MS = 2_000;

function waitForThreadShell(
  environmentId: EnvironmentId,
  threadId: ThreadId,
  sequence: number,
  signal: AbortSignal,
): Promise<boolean> {
  if (signal.aborted) {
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
      unsubscribe();
      signal.removeEventListener("abort", onAbort);
      window.clearTimeout(timer);
      resolve(ready);
    };
    const onAbort = () => finish(false);
    signal.addEventListener("abort", onAbort, { once: true });
    const unsubscribe = appAtomRegistry.subscribe(snapshotAtom, (snapshot) => {
      if (
        snapshot !== null &&
        (snapshot.snapshotSequence >= sequence ||
          snapshot.threads.some((thread) => thread.id === threadId))
      ) {
        finish(true);
      }
    });
    const timer = window.setTimeout(() => finish(!signal.aborted), THREAD_SHELL_WAIT_TIMEOUT_MS);
  });
}

export interface EmptyCamProps {
  readonly camsId: string;
  readonly camId: string;
  readonly focusedThreadRef: ScopedThreadRef | null;
}

export function EmptyCam({ camsId, camId, focusedThreadRef }: EmptyCamProps) {
  const gt = useGT();
  const [creating, setCreating] = useState(false);
  const createAbortRef = useRef<AbortController | null>(null);
  const openCam = useOpenCam();
  const visibleThreads = useVisibleThreadShells();
  const focusedShell = useQuietThreadShell(focusedThreadRef);
  const { defaultProjectRef, handleNewThread } = useHandleNewThread();
  const createServerThread = useOrchestrationCommand(threadEnvironment.create, {
    reportFailure: false,
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- aborts any in-flight thread shell wait if the empty cam unmounts
  useEffect(() => {
    return () => {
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

    if (modelSelection !== null) {
      const threadId = newThreadId();
      const result = await createServerThread({
        environmentId: targetProjectRef.environmentId,
        input: {
          threadId,
          projectId: targetProjectRef.projectId,
          title: gt`New thread`,
          modelSelection,
          runtimeMode:
            focusedShell?.runtimeMode ??
            projectSettings.settings.defaultRuntimeMode ??
            DEFAULT_RUNTIME_MODE,
          interactionMode: focusedShell?.interactionMode ?? DEFAULT_INTERACTION_MODE,
          branch: null,
          worktreePath: null,
        },
      });
      if (result._tag === "Success") {
        const stillActive = await waitForThreadShell(
          targetProjectRef.environmentId,
          threadId,
          result.value.sequence,
          controller.signal,
        );
        if (!stillActive || controller.signal.aborted) return;
        const latestCams = useCamsStore.getState().cams[camsId];
        const stillEmpty =
          latestCams !== undefined &&
          listCams(latestCams.root).some(
            (candidate) => candidate.id === camId && candidate.threadRef === null,
          );
        if (!stillEmpty) return;
        assignThread(scopeThreadRef(targetProjectRef.environmentId, threadId));
        return;
      }
    }

    if (controller.signal.aborted) return;
    await handleNewThread(targetProjectRef);
  };

  const handleCreateNewThread = () => {
    if (!targetProjectRef || !canCreateThread || creating) return;
    createAbortRef.current?.abort();
    const controller = new AbortController();
    createAbortRef.current = controller;
    setCreating(true);
    void runCreateNewThread(controller).finally(() => {
      if (createAbortRef.current === controller) {
        createAbortRef.current = null;
        setCreating(false);
      }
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
