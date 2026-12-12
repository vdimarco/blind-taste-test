// GET /api/health -> which AI Gateway settings this function can see (names only, never values)
import type { Config } from "@netlify/functions";
import { readEnv } from "../../lib/providers.js";

const NAMES = [
  "ANTHROPIC_BASE_URL", "ANTHROPIC_API_KEY",
  "OPENAI_BASE_URL", "OPENAI_API_KEY",
  "GOOGLE_GEMINI_BASE_URL", "GEMINI_API_KEY",
  "OPENROUTER_BASE_URL", "OPENROUTER_API_KEY",
  "NETLIFY_AI_GATEWAY_URL", "NETLIFY_AI_GATEWAY_KEY",
];

export default () =>
  Response.json(
    Object.fromEntries(NAMES.map((n) => [n, !!readEnv(n)])),
    { headers: { "Cache-Control": "no-store" } },
  );

export const config: Config = { path: "/api/health" };
