import type { ScribeContext } from "../../src/core/types.js";

export const DEFAULT_CONTEXT_SCORE = 1.5;

export interface ContextBiasingFormInput {
  title: string;
  description: string;
  caption: string;
  score: string | number;
}

export interface ContextBiasingParseResult {
  context: ScribeContext | null;
  error: string | null;
}

export function createEmptyContextForm(): ContextBiasingFormInput {
  return {
    title: "",
    description: "",
    caption: "",
    score: "",
  };
}

export function normalizeContextForm(input: ContextBiasingFormInput): ContextBiasingParseResult {
  const title = input.title.trim();
  const description = input.description.trim();
  const caption = input.caption.trim();
  const rawScore = String(input.score ?? "").trim();

  let parsedScore: number | undefined;
  if (rawScore.length > 0) {
    const value = Number(rawScore);
    if (!Number.isFinite(value) || value < 0) {
      return {
        context: null,
        error: "Score must be a non-negative number (leave blank for default 1.5).",
      };
    }
    if (value > 0) {
      parsedScore = value;
    }
  }

  if (title.length === 0 && description.length === 0 && caption.length === 0) {
    return {
      context: null,
      error: null,
    };
  }

  const context: ScribeContext = {};
  if (title.length > 0) {
    context.title = title;
  }
  if (description.length > 0) {
    context.description = description;
  }
  if (caption.length > 0) {
    context.caption = caption;
  }
  if (parsedScore !== undefined) {
    context.score = parsedScore;
  }

  return {
    context,
    error: null,
  };
}

export function formatContextSummary(context: ScribeContext | null): string {
  if (!context) {
    return "Context biasing: off";
  }

  const slots: string[] = [];
  if (context.title?.trim()) {
    slots.push("title");
  }
  if (context.description?.trim()) {
    slots.push("description");
  }
  if (context.caption?.trim()) {
    slots.push("caption");
  }

  if (slots.length === 0) {
    return "Context biasing: off";
  }

  const hasCustomScore =
    typeof context.score === "number" && Number.isFinite(context.score) && context.score > 0;
  const scoreLabel = hasCustomScore
    ? `score ${context.score}`
    : `default score ${DEFAULT_CONTEXT_SCORE}`;

  return `Active: ${slots.join(", ")} (${scoreLabel})`;
}
