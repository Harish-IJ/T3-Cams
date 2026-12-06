import type { AssistantCitation, ResponseContextRecord } from "@t3tools/contracts";
import { afterEach, describe, expect, it } from "vite-plus/test";

import type { AssistantCitationSourceAnchor } from "../lib/assistantTextSelection";
import {
  clearPendingCamComposerActionsForTests,
  enqueuePendingCamComposerAction,
  MAX_PENDING_CAM_COMPOSER_ACTIONS_PER_THREAD,
  PENDING_CAM_COMPOSER_ACTION_TTL_MS,
  takePendingCamComposerActions,
} from "./pendingCamComposerActions";

function makeCitation(id: string): {
  citation: AssistantCitation;
  sourceAnchor: AssistantCitationSourceAnchor;
} {
  return {
    citation: {
      id,
      quotedText: `quote-${id}`,
      messageId: `msg-${id}`,
    } as unknown as AssistantCitation,
    sourceAnchor: {
      messageId: `msg-${id}`,
      startOffset: 0,
      endOffset: 5,
    } as unknown as AssistantCitationSourceAnchor,
  };
}

function makeResponse(id: string): ResponseContextRecord {
  return {
    id,
    messageId: `msg-${id}`,
    text: `reply-${id}`,
  } as unknown as ResponseContextRecord;
}

describe("pendingCamComposerActions", () => {
  afterEach(() => {
    clearPendingCamComposerActionsForTests();
  });

  it("retains multiple queued citations and replies per thread and isolates other targets", () => {
    const c1 = makeCitation("1");
    const r1 = makeResponse("2");
    const cOther = makeCitation("3");

    expect(
      enqueuePendingCamComposerAction("env-1:thread-b", { kind: "cite", ...c1 }, undefined, 1_000),
    ).toBe(true);
    expect(
      enqueuePendingCamComposerAction(
        "env-1:thread-b",
        { kind: "reply", response: r1 },
        undefined,
        1_100,
      ),
    ).toBe(true);
    expect(
      enqueuePendingCamComposerAction(
        "env-1:thread-c",
        { kind: "cite", ...cOther },
        undefined,
        1_200,
      ),
    ).toBe(true);

    const flushedB = takePendingCamComposerActions("env-1:thread-b", 1_500);
    expect(flushedB.map((entry) => entry.kind)).toEqual(["cite", "reply"]);
    expect(takePendingCamComposerActions("env-1:thread-b", 1_500)).toEqual([]);

    // Entries queued for another target thread remain intact.
    const flushedC = takePendingCamComposerActions("env-1:thread-c", 1_500);
    expect(flushedC).toHaveLength(1);
    expect(flushedC[0]?.kind).toBe("cite");
  });

  it("preserves queued citations and replies across a host remount after draft promotion", async () => {
    const c1 = makeCitation("handoff-cite");
    const r1 = makeResponse("handoff-reply");

    let resolveNav!: () => void;
    const navigation = new Promise<void>((resolve) => {
      resolveNav = resolve;
    });

    // Host ChatView #1 (mounted with a draft-promotion handoffKey on thread A) queues actions for thread B.
    expect(
      enqueuePendingCamComposerAction("env-1:thread-b", { kind: "cite", ...c1 }, navigation, 1_000),
    ).toBe(true);
    expect(
      enqueuePendingCamComposerAction(
        "env-1:thread-b",
        { kind: "reply", response: r1 },
        navigation,
        1_050,
      ),
    ).toBe(true);

    // Navigation finishes, ThreadRouteView drops handoffKey, old host ChatView unmounts,
    // and a freshly mounted host ChatView for thread B drains the module-scoped queue.
    resolveNav();
    await navigation;

    const drained = takePendingCamComposerActions("env-1:thread-b", 1_200);
    expect(drained.map((entry) => entry.kind)).toEqual(["cite", "reply"]);
  });

  it("removes only the rejected entry when openCam navigation fails", async () => {
    const c1 = makeCitation("failed");
    const r1 = makeResponse("succeeded");
    let rejectNav!: (error: Error) => void;
    const failedNav = new Promise<void>((_resolve, reject) => {
      rejectNav = reject;
    });
    const okNav = Promise.resolve();

    expect(
      enqueuePendingCamComposerAction("env-1:thread-b", { kind: "cite", ...c1 }, failedNav, 1_000),
    ).toBe(true);
    expect(
      enqueuePendingCamComposerAction(
        "env-1:thread-b",
        { kind: "reply", response: r1 },
        okNav,
        1_050,
      ),
    ).toBe(true);

    rejectNav(new Error("navigation aborted"));
    await Promise.resolve();
    await Promise.resolve();

    const drained = takePendingCamComposerActions("env-1:thread-b", 1_100);
    expect(drained).toHaveLength(1);
    expect(drained[0]?.kind).toBe("reply");
  });

  it("returns false when the per-thread queue cap is reached and expires stale actions", () => {
    for (let i = 0; i < MAX_PENDING_CAM_COMPOSER_ACTIONS_PER_THREAD; i++) {
      expect(
        enqueuePendingCamComposerAction(
          "env-1:thread-b",
          { kind: "reply", response: makeResponse(String(i)) },
          undefined,
          1_000,
        ),
      ).toBe(true);
    }

    expect(
      enqueuePendingCamComposerAction(
        "env-1:thread-b",
        { kind: "reply", response: makeResponse("overflow") },
        Promise.reject(new Error("ignored")),
        1_000,
      ),
    ).toBe(false);

    // Past TTL, stale actions are pruned automatically.
    expect(
      takePendingCamComposerActions(
        "env-1:thread-b",
        1_000 + PENDING_CAM_COMPOSER_ACTION_TTL_MS + 1,
      ),
    ).toEqual([]);
  });
});
