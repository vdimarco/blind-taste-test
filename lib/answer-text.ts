import type { Completion } from "./providers.js";

// What we store and show for one model's reply.
export function answerText(out: Completion): string {
  const body = out.text.trim();
  if (!body)
    return out.cutOff
      ? "(The model used its whole length limit on thinking and gave no answer.)"
      : "(The model returned an empty answer.)";
  return out.cutOff ? `${body}\n\n(Cut off at the length limit.)` : body;
}
