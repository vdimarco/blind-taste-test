// Tiny DOM helper. Text always goes in as text, never as HTML.
type Child = Node | string | number | null | undefined | false;
type Props = Record<string, unknown>;

export function h(tag: string, props: Props = {}, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k === "class") el.className = String(v);
    else if (k === "value" && "value" in el) (el as HTMLInputElement).value = String(v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

export function mount(root: HTMLElement, ...nodes: Node[]) {
  root.replaceChildren(...nodes);
}

export const TASK_LABELS: Record<string, string> = {
  email: "Email",
  code: "Code",
  summary: "Summary",
  analysis: "Analysis",
  brainstorm: "Brainstorm",
};

export function ago(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

export const fmtMs = (ms: number | null | undefined) => (ms == null ? "?" : `${(ms / 1000).toFixed(1)} s`);
export function fmtCost(usd: number | null | undefined): string {
  if (usd == null) return "cost not set";
  if (usd < 0.01) return `${(usd * 100).toFixed(2)}¢`;
  return `$${usd.toFixed(3)}`;
}

// Guess-the-model choices: the name a taster knows, mapped to the maker the server stores.
export const GUESSES: { label: string; maker: string }[] = [
  { label: "Claude", maker: "Anthropic" },
  { label: "GPT", maker: "OpenAI" },
  { label: "Gemini", maker: "Google" },
  { label: "Qwen", maker: "Qwen (open model)" },
];
export const guessLabel = (maker: string) => GUESSES.find((g) => g.maker === maker)?.label ?? maker;

// One example per kind of task, so a first visit needs no typing.
export const SAMPLES: { taskType: string; prompt: string }[] = [
  { taskType: "email", prompt: "Write a two-line reply turning down a meeting invite, kindly but firmly." },
  { taskType: "summary", prompt: "Explain what a 401(k) match is to a new hire in two sentences." },
  { taskType: "code", prompt: "Write a JavaScript function that turns 'hello world' into 'Hello World'." },
  { taskType: "brainstorm", prompt: "Give 5 names for a newsletter about remote work. One line each." },
];

// One colour per model maker, used for dots and bars after the reveal.
export const MAKER_COLORS: Record<string, string> = {
  Anthropic: "#d97757",
  OpenAI: "#10a37f",
  Google: "#4285f4",
  "Qwen (open model)": "#7c5cff",
};
export const makerColor = (maker: string | undefined) => MAKER_COLORS[maker ?? ""] ?? "#8a8f98";
export function dot(maker: string | undefined): HTMLElement {
  const el = h("span", { class: "dot", "aria-hidden": "true" });
  el.style.background = makerColor(maker);
  return el;
}
