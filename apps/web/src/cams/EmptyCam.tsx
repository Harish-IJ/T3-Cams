import {
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import {
  DEFAULT_SERVER_SETTINGS,
  type EnvironmentId,
  type ScopedThreadRef,
  type ThreadId,
} from "@t3tools/contracts";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { T, useGT } from "gt-react";
import { PlusIcon } from "lucide-react";
import { useRef, useState } from "react";

import {
  threadContextDropTargetProps,
  useThreadContextDrop,
} from "../components/chat/threadContextDrag";
import { Button } from "../components/ui/button";
import { useHandleNewThread } from "../hooks/useHandleNewThread";
import { newThreadId } from "../lib/utils";
import { resolveProjectDefaultProviderModelSelection } from "../providerInstances";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { useProject, useQuietThreadShell, useVisibleThreadShells } from "../state/entities";
import { environmentServerConfigsAtom } from "../state/server";
import { threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { DEFAULT_INTERACTION_MODE, DEFAULT_RUNTIME_MODE } from "../types";
import { useOpenCam } from "./camsRoute";
import { useCamsStore } from "./camsStore";
import { findCamByThread, listCams } from "./camsTree";

const MAX_RECENT_THREADS = 8;
const THREAD_SHELL_WAIT_TIMEOUT_MS = 2_000;

function waitForThreadShell(
  environmentId: EnvironmentId,
  threadId: ThreadId,
  sequence: number,
): Promise<void> {
  const snapshotAtom = threadEnvironment.snapshotAtom(environmentId);
  const current = appAtomRegistry.get(snapshotAtom);
  if (
    current === null ||
    current.snapshotSequence >= sequence ||
    current.threads.some((thread) => thread.id === threadId)
  ) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      unsubscribe();
      window.clearTimeout(timer);
      resolve();
    };
    const unsubscribe = appAtomRegistry.subscribe(snapshotAtom, (snapshot) => {
      if (
        snapshot === null ||
        snapshot.snapshotSequence >= sequence ||
        snapshot.threads.some((thread) => thread.id === threadId)
      ) {
        finish();
      }
    });
    const timer = window.setTimeout(finish, THREAD_SHELL_WAIT_TIMEOUT_MS);
  });
}

export interface EmptyCamProps {
  readonly camsId: string;
  readonly camId: string;
  readonly focusedThreadRef: ScopedThreadRef | null;
}

export function EmptyCam({ camsId, camId, focusedThreadRef }: EmptyCamProps) {
  const gt = useGT();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [creating, setCreating] = useState(false);
  const openCam = useOpenCam();
  const visibleThreads = useVisibleThreadShells();
  const focusedShell = useQuietThreadShell(focusedThreadRef);
  const { defaultProjectRef, handleNewThread } = useHandleNewThread();
  const createServerThread = useOrchestrationCommand(threadEnvironment.create, {
    reportFailure: false,
  });

  const targetProjectRef = focusedShell
    ? scopeProjectRef(focusedShell.environmentId, focusedShell.projectId)
    : defaultProjectRef;
  const targetProject = useProject(targetProjectRef);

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
    useCamsStore.getState().setCamThread(camsId, camId, ref);
    const updated = useCamsStore.getState().cams[camsId];
    const targetCamId =
      (updated ? findCamByThread(updated.root, scopedThreadKey(ref))?.id : null) ?? camId;
    void openCam(camsId, targetCamId);
  };

  useThreadContextDrop(
    containerRef,
    (focusedThreadRef?.environmentId ?? "") as EnvironmentId,
    `${camsId}:${camId}`,
    (refs, isActive) => {
      if (!isActive() || refs.length === 0) return;
      const dropped = refs[0]!;
      assignThread(scopeThreadRef(dropped.environmentId, dropped.threadId));
    },
  );

  const runCreateNewThread = async () => {
    if (!targetProjectRef) return;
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
        await waitForThreadShell(targetProjectRef.environmentId, threadId, result.value.sequence);
        assignThread(scopeThreadRef(targetProjectRef.environmentId, threadId));
        return;
      }
    }

    await handleNewThread(targetProjectRef);
  };

  const handleCreateNewThread = () => {
    if (!targetProjectRef || creating) return;
    setCreating(true);
    void runCreateNewThread().finally(() => {
      setCreating(false);
    });
  };

  return (
    <div
      ref={containerRef}
      {...threadContextDropTargetProps()}
      data-empty-cam={camId}
      className="scrollbar-gutter-both flex h-full min-h-0 flex-col items-center justify-center gap-4 overflow-y-auto p-4 text-center data-[thread-context-over=true]:bg-accent/30"
    >
      <div className="flex flex-col items-center gap-2">
        <p className="text-xs text-muted-foreground">
          <T>Pick a thread, drop one here, or start a new thread.</T>
        </p>
        <Button
          variant="outline"
          size="sm"
          disabled={targetProjectRef === null || creating}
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
                    onClick={() => assignThread(ref)}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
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
