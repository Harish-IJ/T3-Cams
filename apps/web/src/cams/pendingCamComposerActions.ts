import type { AssistantCitation, ResponseContextRecord } from "@t3tools/contracts";

import type { AssistantCitationSourceAnchor } from "../lib/assistantTextSelection";

export type PendingCamComposerActionPayload =
  | {
      readonly kind: "cite";
      readonly citation: AssistantCitation;
      readonly sourceAnchor: AssistantCitationSourceAnchor;
    }
  | {
      readonly kind: "reply";
      readonly response: ResponseContextRecord;
    };

export type PendingCamComposerAction = PendingCamComposerActionPayload & {
  readonly id: number;
  readonly queuedAt: number;
};

export const MAX_PENDING_CAM_COMPOSER_ACTIONS_PER_THREAD = 32;
export const PENDING_CAM_COMPOSER_ACTION_TTL_MS = 30_000;

let nextActionId = 0;
// Module-scoped so queued Cam citations/replies survive ThreadRouteView's handoffKey
// remount when leaving a freshly promoted draft thread for another Cam.
const pendingByThreadKey = new Map<string, Array<PendingCamComposerAction>>();

function pruneExpired(now: number): void {
  for (const [key, entries] of pendingByThreadKey) {
    const fresh = entries.filter(
      (entry) => now - entry.queuedAt <= PENDING_CAM_COMPOSER_ACTION_TTL_MS,
    );
    if (fresh.length === 0) {
      pendingByThreadKey.delete(key);
    } else if (fresh.length !== entries.length) {
      pendingByThreadKey.set(key, fresh);
    }
  }
}

export function enqueuePendingCamComposerAction(
  targetThreadKey: string,
  payload: PendingCamComposerActionPayload,
  navigation?: Promise<void>,
  now = Date.now(),
): boolean {
  pruneExpired(now);
  const existing = pendingByThreadKey.get(targetThreadKey) ?? [];
  if (existing.length >= MAX_PENDING_CAM_COMPOSER_ACTIONS_PER_THREAD) {
    void navigation?.catch(() => {});
    return false;
  }

  const action: PendingCamComposerAction = {
    ...payload,
    id: ++nextActionId,
    queuedAt: now,
  };
  pendingByThreadKey.set(targetThreadKey, [...existing, action]);

  if (navigation !== undefined) {
    void navigation.catch(() => {
      removePendingCamComposerAction(targetThreadKey, action.id);
    });
  }
  return true;
}

function removePendingCamComposerAction(targetThreadKey: string, actionId: number): void {
  const existing = pendingByThreadKey.get(targetThreadKey);
  if (!existing) return;
  const remaining = existing.filter((entry) => entry.id !== actionId);
  if (remaining.length === 0) {
    pendingByThreadKey.delete(targetThreadKey);
  } else {
    pendingByThreadKey.set(targetThreadKey, remaining);
  }
}

export function takePendingCamComposerActions(
  targetThreadKey: string,
  now = Date.now(),
): ReadonlyArray<PendingCamComposerAction> {
  pruneExpired(now);
  const actions = pendingByThreadKey.get(targetThreadKey);
  if (!actions || actions.length === 0) {
    return [];
  }
  pendingByThreadKey.delete(targetThreadKey);
  return actions;
}

export function clearPendingCamComposerActionsForTests(): void {
  pendingByThreadKey.clear();
  nextActionId = 0;
}
