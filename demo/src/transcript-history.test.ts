import { describe, expect, it } from "vitest";
import type { ScribeTranscriptEvent } from "../../src/core/types.js";
import {
  EVENT_KIND_LABELS,
  deriveCommittedHistory,
  formatRelativeTime,
} from "./transcript-history.js";

describe("transcript-history", () => {
  it("should derive chronological committed sentences and handle full-context replace cleanly", () => {
    const events: ScribeTranscriptEvent[] = [
      { id: 1, kind: "partial", source: "model", text: "Hello", timestampMs: 1000 },
      { id: 2, kind: "commit", source: "vad", text: "Hello world.", timestampMs: 1500 },
      { id: 3, kind: "partial", source: "model", text: "This is a", timestampMs: 2000 },
      { id: 4, kind: "commit", source: "vad", text: "This is a test", timestampMs: 2500 },
      {
        id: 5,
        kind: "replace",
        source: "model",
        text: "Hello world. This is a test.",
        timestampMs: 2800,
      },
    ];

    expect(deriveCommittedHistory(events)).toEqual([
      { id: 2, text: "Hello world.", timestampMs: 1500, revised: false },
      { id: 5, text: "This is a test.", timestampMs: 2800, revised: true },
    ]);

    // Full rewrite that changes earlier sentences replaces history without duplicating
    const fullRewrite: ScribeTranscriptEvent[] = [
      ...events,
      {
        id: 6,
        kind: "replace",
        source: "model",
        text: "Hi world! This is a test.",
        timestampMs: 3100,
      },
    ];
    expect(deriveCommittedHistory(fullRewrite)).toEqual([
      { id: 6, text: "Hi world! This is a test.", timestampMs: 3100, revised: true },
    ]);
  });

  it("should fall back to final event when no mid-stream commit events arrived", () => {
    const events: ScribeTranscriptEvent[] = [
      { id: 1, kind: "partial", source: "model", text: "Quick clip", timestampMs: 1000 },
      { id: 2, kind: "final", source: "model", text: "Quick clip done.", timestampMs: 1600 },
    ];

    expect(deriveCommittedHistory(events)).toEqual([
      { id: 2, text: "Quick clip done.", timestampMs: 1600, revised: false },
    ]);
  });

  it("should not duplicate already committed text when matching final arrives", () => {
    const events: ScribeTranscriptEvent[] = [
      { id: 1, kind: "commit", source: "vad", text: "First sentence.", timestampMs: 1000 },
      { id: 2, kind: "commit", source: "vad", text: "Second sentence.", timestampMs: 2000 },
      {
        id: 3,
        kind: "final",
        source: "model",
        text: "First sentence. Second sentence.",
        timestampMs: 2500,
      },
    ];

    expect(deriveCommittedHistory(events)).toHaveLength(2);
  });

  it("should format relative timestamps and expose clean event kind labels without em-dashes", () => {
    expect(formatRelativeTime(1450, 1000)).toBe("+0.5s");
    expect(formatRelativeTime(500, 1000)).toBe("+0.0s");
    for (const label of Object.values(EVENT_KIND_LABELS)) {
      expect(label).not.toContain("\u2014");
    }
  });
});
