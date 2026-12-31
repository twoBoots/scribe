import type { ScribeTranscriptEvent, ScribeTranscriptEventKind } from "../../src/core/types.js";

export interface HistorySentenceEntry {
  id: number;
  text: string;
  timestampMs: number;
  revised: boolean;
}

export const EVENT_KIND_LABELS: Record<ScribeTranscriptEventKind, string> = {
  partial: "Partial",
  commit: "VAD commit",
  replace: "Rewrite",
  final: "Final",
};

export function deriveCommittedHistory(
  events: readonly ScribeTranscriptEvent[],
): HistorySentenceEntry[] {
  const history: HistorySentenceEntry[] = [];

  for (const event of events) {
    const trimmed = event.text.trim();
    if (!trimmed) {
      continue;
    }

    if (event.kind === "commit") {
      history.push({
        id: event.id,
        text: trimmed,
        timestampMs: event.timestampMs,
        revised: false,
      });
    } else if (event.kind === "replace") {
      if (history.length > 0) {
        const last = history[history.length - 1]!;
        history[history.length - 1] = {
          id: event.id,
          text: trimmed,
          timestampMs: event.timestampMs,
          revised: true,
        };
        if (last.text === trimmed) {
          history[history.length - 1] = {
            ...history[history.length - 1]!,
            revised: last.revised,
          };
        }
      } else {
        history.push({
          id: event.id,
          text: trimmed,
          timestampMs: event.timestampMs,
          revised: true,
        });
      }
    } else if (event.kind === "final") {
      const combined = history.map((entry) => entry.text).join(" ");
      if (history.length === 0) {
        history.push({
          id: event.id,
          text: trimmed,
          timestampMs: event.timestampMs,
          revised: false,
        });
      } else if (combined !== trimmed && !combined.endsWith(trimmed)) {
        history.push({
          id: event.id,
          text: trimmed,
          timestampMs: event.timestampMs,
          revised: false,
        });
      }
    }
  }

  return history;
}

export function formatRelativeTime(timestampMs: number, sessionStartMs: number): string {
  const deltaSeconds = Math.max(0, (timestampMs - sessionStartMs) / 1000);
  return `+${deltaSeconds.toFixed(1)}s`;
}
