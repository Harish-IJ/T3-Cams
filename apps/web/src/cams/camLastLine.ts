import { liveAnswerPreview } from "../components/chat/MessagesTimeline.logic";
import { turnDetail } from "../components/chat/turnDetailAnnouncement";
import type { TimelineEntry } from "../session-logic";

function lastNonEmptyLine(text: string): string | null {
  const lines = text.split(/\r?\n/);
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const trimmed = lines[index]!.trim();
    if (trimmed.length > 0) {
      return trimmed;
    }
  }
  return null;
}

export function lastPrintedLine(
  entries: ReadonlyArray<TimelineEntry>,
  workspaceRoot?: string,
): string | null {
  if (entries.length === 0) {
    return null;
  }
  const detail = turnDetail(entries, workspaceRoot, null);
  for (let index = detail.messages.length - 1; index >= 0; index -= 1) {
    const line = lastNonEmptyLine(detail.messages[index]!.text);
    if (line !== null) {
      return line;
    }
  }
  if (detail.activity !== null) {
    return detail.activity;
  }
  return liveAnswerPreview(entries);
}
