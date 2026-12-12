// The lineup for every tasting. All four are served by Netlify AI Gateway
// (model names checked against the AI Gateway docs on 2026-12-12).
// Swap models here; nothing else needs to change.

export type Provider = "anthropic" | "openai" | "gemini" | "openrouter";

export interface ModelSpec {
  id: string; // the model name sent to the provider
  label: string; // what the reveal shows
  maker: string;
  provider: Provider;
  // US dollars per million tokens, from the maker's published price list.
  // Leave null until checked: the reveal then shows tokens but no cost.
  priceIn: number | null;
  priceOut: number | null;
}

export const LINEUP: ModelSpec[] = [
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", maker: "Anthropic", provider: "anthropic", priceIn: null, priceOut: null },
  { id: "gpt-6.1-sol", label: "GPT-6.1 Sol", maker: "OpenAI", provider: "openai", priceIn: null, priceOut: null },
  { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", maker: "Google", provider: "gemini", priceIn: null, priceOut: null },
  { id: "qwen/qwen4-35b-a3b", label: "Qwen4 35B", maker: "Qwen (open model)", provider: "openrouter", priceIn: null, priceOut: null },
];

export const TASK_TYPES = ["email", "code", "summary", "analysis", "brainstorm"] as const;
export type TaskType = (typeof TASK_TYPES)[number];

export const SLOTS = ["A", "B", "C", "D"] as const;
export type Slot = (typeof SLOTS)[number];

export const MAX_OUTPUT_TOKENS = 900;
export const MAX_PROMPT_CHARS = 4000;

export function findModel(id: string): ModelSpec | undefined {
  return LINEUP.find((m) => m.id === id);
}

export function estimateCost(spec: ModelSpec, inputTokens: number, outputTokens: number): number | null {
  if (spec.priceIn == null || spec.priceOut == null) return null;
  return (inputTokens * spec.priceIn + outputTokens * spec.priceOut) / 1_000_000;
}

// Fisher-Yates shuffle with an injectable random source, so tests can fix it.
export function shuffled<T>(items: readonly T[], rand: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
