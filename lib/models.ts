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
  // Prices checked 2026-12-12:
  //   Claude Sonnet 5.5: $2 / $10 (Anthropic API pricing)
  //   GPT-6.1 Sol: $2 / $10 (OpenAI standard rate, as reported Oct 2026)
  //   Gemini 3.8 Flash: $0.75 / $3.75 until 2026-12-31, then $1.50 / $7.50 (Google AI Studio pricing)
  //   Qwen4 35B A3B: $0.024 / $0.144 (OpenRouter listing; the routed provider can vary)
  // AI Gateway bills in credits, so these are estimates, not what Netlify charges.
  priceIn: number | null;
  priceOut: number | null;
}

export const LINEUP: ModelSpec[] = [
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", maker: "Anthropic", provider: "anthropic", priceIn: 2, priceOut: 10 },
  { id: "gpt-6.1-sol", label: "GPT-6.1 Sol", maker: "OpenAI", provider: "openai", priceIn: 2, priceOut: 10 },
  { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", maker: "Google", provider: "gemini", priceIn: 0.75, priceOut: 3.75 },
  { id: "qwen/qwen4-35b-a3b", label: "Qwen4 35B", maker: "Qwen (open model)", provider: "openrouter", priceIn: 0.024, priceOut: 0.144 },
];

export const TASK_TYPES = ["email", "code", "summary", "analysis", "brainstorm"] as const;
export type TaskType = (typeof TASK_TYPES)[number];

export const SLOTS = ["A", "B", "C", "D"] as const;
export type Slot = (typeof SLOTS)[number];

// Room for the answer plus the model's own thinking, which counts against
// this limit on most providers. 900 was too low: thinking used it all up.
export const MAX_OUTPUT_TOKENS = 4000;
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
