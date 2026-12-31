import { describe, expect, it } from "vitest";
import {
  DEFAULT_CONTEXT_SCORE,
  createEmptyContextForm,
  formatContextSummary,
  normalizeContextForm,
} from "./context-biasing.js";

describe("context-biasing helper", () => {
  it("should return empty form defaults and null context when all slots are blank", () => {
    const empty = createEmptyContextForm();
    expect(empty).toEqual({
      title: "",
      description: "",
      caption: "",
      score: "",
    });
    expect(normalizeContextForm(empty)).toEqual({
      context: null,
      error: null,
    });
    expect(
      normalizeContextForm({
        title: "   ",
        description: "\n\t",
        caption: "",
        score: "",
      }),
    ).toEqual({
      context: null,
      error: null,
    });
  });

  it("should trim populated slots and parse valid positive scores", () => {
    const result = normalizeContextForm({
      title: "  twoBoots Scribe  ",
      description: " TinyASR WebAssembly ",
      caption: "",
      score: "2.25",
    });

    expect(result).toEqual({
      context: {
        title: "twoBoots Scribe",
        description: "TinyASR WebAssembly",
        score: 2.25,
      },
      error: null,
    });

    const defaultScoreResult = normalizeContextForm({
      title: "Cooper SDD",
      description: "",
      caption: "Spec-driven development",
      score: "",
    });
    expect(defaultScoreResult).toEqual({
      context: {
        title: "Cooper SDD",
        caption: "Spec-driven development",
      },
      error: null,
    });
  });

  it("should reject non-numeric or negative score values", () => {
    expect(
      normalizeContextForm({
        title: "twoBoots",
        description: "",
        caption: "",
        score: "abc",
      }),
    ).toEqual({
      context: null,
      error: "Score must be a non-negative number (leave blank for default 1.5).",
    });

    expect(
      normalizeContextForm({
        title: "twoBoots",
        description: "",
        caption: "",
        score: "-1",
      }),
    ).toEqual({
      context: null,
      error: "Score must be a non-negative number (leave blank for default 1.5).",
    });
  });

  it("should accept numeric score values produced by Vue number inputs", () => {
    expect(
      normalizeContextForm({
        title: "twoBoots",
        description: "",
        caption: "",
        score: 1.8,
      }),
    ).toEqual({
      context: { title: "twoBoots", score: 1.8 },
      error: null,
    });

    expect(
      normalizeContextForm({
        title: "twoBoots",
        description: "",
        caption: "",
        score: 0,
      }),
    ).toEqual({
      context: { title: "twoBoots" },
      error: null,
    });

    expect(
      normalizeContextForm({
        title: "twoBoots",
        description: "",
        caption: "",
        score: -1,
      }),
    ).toEqual({
      context: null,
      error: "Score must be a non-negative number (leave blank for default 1.5).",
    });
  });

  it("should format active and inactive context summaries", () => {
    expect(formatContextSummary(null)).toBe("Context biasing: off");
    expect(formatContextSummary({ title: "twoBoots" })).toBe(
      `Active: title (default score ${DEFAULT_CONTEXT_SCORE})`,
    );
    expect(
      formatContextSummary({
        title: "twoBoots",
        description: "TinyASR",
        caption: "Live",
        score: 2.1,
      }),
    ).toBe("Active: title, description, caption (score 2.1)");
  });
});
