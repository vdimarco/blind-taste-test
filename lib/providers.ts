// One call to one model through Netlify AI Gateway.
// AI Gateway injects each provider's key and base URL into Netlify Functions,
// so there are no secrets in this repo. It needs one production deploy first.
import type { ModelSpec } from "./models.js";
import { MAX_OUTPUT_TOKENS } from "./models.js";

export interface Completion {
  text: string;
  inputTokens: number;
  outputTokens: number;
  cutOff?: boolean; // the answer stopped at the length limit
}

const SYSTEM =
  "You are answering a real work request from a team. Answer directly and well. " +
  "Do not say which model or company you are, and do not refer to yourself.";

// Netlify Functions expose variables through Netlify.env; fall back to process.env.
export function readEnv(name: string): string | undefined {
  const netlify = (globalThis as { Netlify?: { env?: { get(n: string): string | undefined } } }).Netlify;
  return netlify?.env?.get(name) ?? process.env[name];
}

function env(name: string): string {
  const v = readEnv(name);
  if (!v) throw new Error(`${name} is not set. AI Gateway sets it on deploys made after the site's first production deploy, so redeploy once.`);
  return v.replace(/\/+$/, "");
}

async function postJson(url: string, headers: Record<string, string>, body: unknown, signal: AbortSignal) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

export async function complete(spec: ModelSpec, prompt: string, signal: AbortSignal): Promise<Completion> {
  switch (spec.provider) {
    case "anthropic": {
      const j = await postJson(
        `${env("ANTHROPIC_BASE_URL")}/v1/messages`,
        { "x-api-key": env("ANTHROPIC_API_KEY"), "anthropic-version": "2023-06-01" },
        { model: spec.id, max_tokens: MAX_OUTPUT_TOKENS, system: SYSTEM, messages: [{ role: "user", content: prompt }] },
        signal,
      );
      const text = (j.content ?? [])
        .filter((b: { type: string }) => b.type === "text")
        .map((b: { text: string }) => b.text)
        .join("");
      return {
        text,
        inputTokens: j.usage?.input_tokens ?? 0,
        outputTokens: j.usage?.output_tokens ?? 0,
        cutOff: j.stop_reason === "max_tokens",
      };
    }
    case "openai":
    case "openrouter": {
      const url =
        spec.provider === "openai"
          ? `${env("OPENAI_BASE_URL")}/v1/chat/completions`
          : `${env("OPENROUTER_BASE_URL")}/chat/completions`;
      const key = spec.provider === "openai" ? env("OPENAI_API_KEY") : env("OPENROUTER_API_KEY");
      const j = await postJson(
        url,
        { Authorization: `Bearer ${key}` },
        {
          model: spec.id,
          ...(spec.provider === "openai"
            ? { max_completion_tokens: MAX_OUTPUT_TOKENS }
            : { max_tokens: MAX_OUTPUT_TOKENS }),
          messages: [
            { role: "system", content: SYSTEM },
            { role: "user", content: prompt },
          ],
        },
        signal,
      );
      return {
        text: j.choices?.[0]?.message?.content ?? "",
        inputTokens: j.usage?.prompt_tokens ?? 0,
        outputTokens: j.usage?.completion_tokens ?? 0,
        cutOff: j.choices?.[0]?.finish_reason === "length",
      };
    }
    case "gemini": {
      const j = await postJson(
        `${env("GOOGLE_GEMINI_BASE_URL")}/v1beta/models/${encodeURIComponent(spec.id)}:generateContent`,
        { "x-goog-api-key": env("GEMINI_API_KEY") },
        {
          systemInstruction: { parts: [{ text: SYSTEM }] },
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { maxOutputTokens: MAX_OUTPUT_TOKENS },
        },
        signal,
      );
      const text = (j.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("");
      return {
        text,
        inputTokens: j.usageMetadata?.promptTokenCount ?? 0,
        // Thinking tokens are billed as output, so count them too.
        outputTokens: (j.usageMetadata?.candidatesTokenCount ?? 0) + (j.usageMetadata?.thoughtsTokenCount ?? 0),
        cutOff: j.candidates?.[0]?.finishReason === "MAX_TOKENS",
      };
    }
  }
}
