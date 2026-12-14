import "./style.css";
import { api, clearToken, getToken, setToken, type Answer, type Ask, type BoardResp, type CrowdResp, type CrowdRow, type MeResp, type RoundResp, type RoundSummary } from "./api";
import { ago, dot, fmtCost, fmtMs, GUESSES, guessLabel, h, makerColor, mount, SAMPLES, TASK_LABELS } from "./dom";
import { renderMarkdown } from "./md";

const app = document.getElementById("app")!;
let me: MeResp | null = null;

// ---------- routing ----------
window.addEventListener("hashchange", route);
route();

async function route() {
  const hash = location.hash.replace(/^#/, "") || "/";
  const m = hash.match(/^\/r\/([0-9a-f-]+)$/);
  if (!getToken()) {
    // A friend's link or today's taste: start a space quietly so they can taste right away.
    if (!(m || hash === "/today") || !(await quickStart())) return welcome();
  }
  if (!me) {
    try {
      me = await api<MeResp>("/api/me");
    } catch {
      me = null;
      return welcome();
    }
  }
  if (m) return roundPage(m[1]!);
  if (hash === "/today") return todayPage();
  if (hash === "/board") return boardPage("mine");
  if (hash === "/board/everyone") return boardPage("crowd");
  return homePage();
}

async function quickStart(): Promise<boolean> {
  try {
    const r = await api<{ token: string }>("/api/start", { method: "POST" });
    setToken(r.token);
    return true;
  } catch {
    return false;
  }
}

async function todayPage() {
  shell(h("p", { class: "muted" }, "Loading today's prompt…"));
  try {
    const d = await api<{ id: string }>("/api/daily");
    roundPage(d.id);
  } catch (e) {
    shell(errorBox((e as Error).message));
  }
}

function go(path: string) {
  if (location.hash === `#${path}`) route();
  else location.hash = path;
}

function themeToggle() {
  const b = h("button", { type: "button", class: "theme-toggle" }) as HTMLButtonElement;
  const paint = () => {
    const dark = document.documentElement.dataset.theme === "dark";
    b.textContent = dark ? "☀" : "☾";
    b.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
  };
  b.onclick = () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("btt.theme", next);
    paint();
  };
  paint();
  return b;
}

function navLink(href: string, label: string) {
  const here = (location.hash || "#/").replace(/^#/, "");
  const target = href.replace(/^#/, "");
  const on = target === "/" ? here === "/" : here.startsWith(target) || (target === "/today" && here.startsWith("/r/"));
  return h("a", { href, class: on ? "on" : "", "aria-current": on ? "page" : null }, label);
}

function shell(...content: Node[]) {
  const nav = me
    ? h(
        "nav",
        { class: "nav" },
        h("a", { href: "#/", class: "brand" }, "Blind Taste Test"),
        navLink("#/today", "Today"),
        navLink("#/", "Ask"),
        navLink("#/board", "Leaderboard"),
        themeToggle(),
      )
    : h("nav", { class: "nav" }, h("a", { href: "#/", class: "brand" }, "Blind Taste Test"), themeToggle());
  mount(app, nav, h("main", {}, ...content));
}

function errorBox(msg: string) {
  return h("p", { class: "error", role: "alert" }, msg);
}

// ---------- welcome ----------
function welcome() {
  const err = h("div");
  const start = h("button", { type: "button", class: "primary big" }, "Taste today's prompt") as HTMLButtonElement;
  start.onclick = async () => {
    start.disabled = true;
    try {
      const r = await api<{ token: string }>("/api/start", { method: "POST" });
      setToken(r.token);
      me = null;
      go("/today");
    } catch (e) {
      mount(err, errorBox((e as Error).message));
      start.disabled = false;
    }
  };

  // The picture: four blind answers, one already ranked first.
  const preview = h(
    "div",
    { class: "preview", "aria-hidden": "true" },
    ...["A", "B", "C", "D"].map((slot, i) =>
      h(
        "div",
        { class: "cup" },
        h("header", {}, h("span", { class: "slot" }, slot), i === 1 ? h("span", { class: "place" }, "1st") : null),
        h("div", { class: "bar m" }),
        h("div", { class: "bar" }),
        h("div", { class: "bar s" }),
        h("span", { class: "pick" }, ["Claude?", "Gemini?", "GPT?", "Qwen?"][i]),
      ),
    ),
  );

  shell(
    h(
      "section",
      { class: "hero" },
      h(
        "div",
        { class: "hero-inner" },
      h(
        "div",
        { class: "hero-copy" },
        h("h1", {}, "Can you tell Claude, GPT, Gemini and Qwen apart?"),
        h(
          "p",
          { class: "lede" },
          "Four models answer the same prompt. Rank the answers blind, guess who wrote each one, then see who it really was.",
        ),
        h("div", { class: "cta" }, start, h("span", { class: "fine" }, "No sign-up. Takes a minute.")),
        err,
      ),
      preview,
      ),
    ),
    h(
      "section",
      { class: "explain" },
      ...[
        ["Taste blind", "One prompt a day, the same four answers for everyone, labelled only A to D."],
        ["Guess and rank", "Tap who you think wrote each one, then order them best to worst."],
        ["Reveal and challenge", "See the models, their speed and cost, then send a friend the same four."],
      ].map(([t, d]) => h("div", {}, h("h3", {}, t), h("p", { class: "muted" }, d))),
    ),
  );
}

// ---------- home: waiting for your vote, new tasting, history ----------
async function homePage() {
  const waiting = h("div", { class: "list" }, h("p", { class: "muted" }, "Loading…"));
  const history = h("div", { class: "list" });
  const dailyCopy = h("div", { class: "hero-copy" }, h("p", { class: "fine" }, "Loading today's prompt…"));
  const stats = me?.stats.tastings
    ? h(
        "div",
        { class: "home-stats" },
        h("div", { class: "figure" }, h("span", { class: "label" }, "Tastings"), h("span", { class: "value" }, String(me.stats.tastings))),
        h(
          "div",
          { class: "figure" },
          h("span", { class: "label" }, "Guessed right"),
          h("span", { class: "value" }, me.stats.guessTotal ? `${Math.round((100 * me.stats.guessRight) / me.stats.guessTotal)}%` : "–"),
          h("span", { class: "note" }, me.stats.guessTotal ? `${me.stats.guessRight} of ${me.stats.guessTotal}` : "No guesses yet"),
        ),
      )
    : null;
  const daily = h("section", { class: "hero home-hero" }, h("div", { class: "hero-inner" }, dailyCopy, stats));
  shell(
    daily,
    workbench(),
    h("section", {}, h("h2", {}, "Waiting for your vote"), waiting),
    h("section", {}, h("h2", {}, "All tastings"), history),
  );
  api<{ id: string }>("/api/daily")
    .then((d) => api<RoundResp>(`/api/rounds/${d.id}`))
    .then((r) =>
      mount(
        dailyCopy,
        h("span", { class: "eyebrow" }, "Today's blind taste"),
        h("h1", {}, r.round.prompt),
        h(
          "div",
          { class: "cta" },
          h("a", { href: "#/today", class: "button primary big" }, r.myRanking ? "See how everyone ranked it" : "Taste it blind"),
          h("span", { class: "fine" }, `${r.votes} taster${r.votes === 1 ? "" : "s"} so far. Everyone gets the same four answers.`),
        ),
      ),
    )
    .catch((e) => mount(dailyCopy, errorBox((e as Error).message)));
  try {
    const { rounds } = await api<{ rounds: RoundSummary[] }>("/api/rounds");
    // A tasting that finished with fewer than two answers has nothing to rank.
    const open = rounds.filter((r) => !r.i_voted && !(r.settled >= r.total && r.done < 2));
    mount(
      waiting,
      ...(open.length
        ? open.map(roundRow)
        : [h("p", { class: "muted" }, "Nothing to taste right now. Blind-test a prompt above.")]),
    );
    mount(history, ...(rounds.length ? rounds.map(roundRow) : [h("p", { class: "muted" }, "No tastings yet.")]));
  } catch (e) {
    mount(waiting, errorBox((e as Error).message));
  }
}

function roundRow(r: RoundSummary) {
  return h(
    "a",
    { class: "row", href: `#/r/${r.id}` },
    h("span", { class: `tag t-${r.task_type}` }, TASK_LABELS[r.task_type] ?? r.task_type),
    h("span", { class: "prompt" }, r.prompt),
    h(
      "span",
      { class: "meta" },
      ago(r.created_at),
      r.i_voted ? " · voted" : "",
      r.settled >= r.total && r.done < 2 ? " · no answers came back" : "",
    ),
  );
}

const BASIS_NOTE: Record<string, (task: string) => string> = {
  task: (t) => `Your pick for ${t}, from your blind votes.`,
  team: (t) => `No ${t} votes yet, so your best model overall.`,
  default: () => "No votes yet, so the default model. Blind-test a few prompts and your winner takes over.",
};

// One prompt box, two ways to use it: ask your pick, or blind-test all four.
function workbench() {
  let taskType = "email";
  const err = h("div");
  const result = h("div");
  const chips = h(
    "div",
    { class: "chips", role: "radiogroup", "aria-label": "Task type" },
    ...Object.entries(TASK_LABELS).map(([k, label]) =>
      h(
        "button",
        {
          type: "button",
          class: `chip t-${k}${k === taskType ? " on" : ""}`,
          role: "radio",
          "aria-checked": k === taskType ? "true" : "false",
          onclick: (e: Event) => {
            taskType = k;
            chips.querySelectorAll(".chip").forEach((c) => {
              c.classList.remove("on");
              c.setAttribute("aria-checked", "false");
            });
            (e.currentTarget as HTMLElement).classList.add("on");
            (e.currentTarget as HTMLElement).setAttribute("aria-checked", "true");
          },
        },
        label,
      ),
    ),
  );
  const prompt = h("textarea", {
    rows: 5,
    maxlength: 4000,
    placeholder: "Paste a real request, like: Write a two-line reply declining a vendor's renewal, warmly.",
  }) as HTMLTextAreaElement;
  const samples = h(
    "div",
    { class: "samples" },
    h("span", { class: "muted" }, "Try one:"),
    ...SAMPLES.map((sm) =>
      h(
        "button",
        {
          type: "button",
          class: "sample",
          onclick: () => {
            prompt.value = sm.prompt;
            (chips.querySelector(`.t-${sm.taskType}`) as HTMLElement | null)?.click();
          },
        },
        sm.prompt.length > 44 ? `${sm.prompt.slice(0, 42)}…` : sm.prompt,
      ),
    ),
  );
  const askBtn = h("button", { type: "submit", class: "primary" }, "Ask your pick") as HTMLButtonElement;
  const tasteBtn = h("button", { type: "button" }, "Blind-test four models") as HTMLButtonElement;

  async function taste(text: string, type: string, btn: HTMLButtonElement) {
    btn.disabled = true;
    try {
      const r = await api<{ id: string }>("/api/rounds", { body: { taskType: type, prompt: text } });
      go(`/r/${r.id}`);
    } catch (e2) {
      mount(err, errorBox((e2 as Error).message));
      btn.disabled = false;
    }
  }
  tasteBtn.onclick = () => {
    mount(err);
    taste(prompt.value, taskType, tasteBtn);
  };

  return h(
    "section",
    { class: "workbench" },
    h(
      "form",
      {
        class: "panel",
        onsubmit: async (e: Event) => {
          e.preventDefault();
          mount(err);
          askBtn.disabled = tasteBtn.disabled = true;
          mount(result, h("div", { class: "panel" }, h("div", { class: "pouring" }, h("span"), h("span"), h("span"))));
          try {
            const { ask } = await api<{ ask: Ask }>("/api/ask", { body: { taskType, prompt: prompt.value } });
            mount(result, askCard(ask, (btn) => taste(ask.prompt, ask.taskType, btn)));
          } catch (e2) {
            mount(result);
            mount(err, errorBox((e2 as Error).message));
          }
          askBtn.disabled = tasteBtn.disabled = false;
        },
      },
      h("h2", {}, "Ask"),
      chips,
      prompt,
      samples,
      h("p", { class: "fine" }, "The model makers see this prompt. Please don't paste anything confidential."),
      h("div", { class: "row-buttons" }, askBtn, tasteBtn),
      err,
    ),
    result,
  );
}

function askCard(a: Ask, onTaste: (btn: HTMLButtonElement) => void) {
  const label = TASK_LABELS[a.taskType] ?? a.taskType;
  const tasteAgain = h("button", { type: "button" }, "Not sure? Blind-test this prompt") as HTMLButtonElement;
  tasteAgain.onclick = () => onTaste(tasteAgain);
  return h(
    "article",
    { class: "panel ask" },
    h(
      "header",
      {},
      h("span", { class: `tag t-${a.taskType}` }, label),
      h("span", { class: "who" }, h("b", {}, a.model), ` · ${a.maker}`),
    ),
    h("p", { class: "muted" }, BASIS_NOTE[a.basis]?.(label) ?? "", a.elo != null ? ` Elo ${a.elo}.` : ""),
    a.status === "done"
      ? h("div", { class: "answer" }, renderMarkdown(a.text ?? ""))
      : h("p", { class: "error" }, "The model didn't answer in time. Try again, or blind-test the prompt."),
    a.status === "done"
      ? h("footer", {}, h("span", {}, `⏱ ${fmtMs(a.latencyMs)}`), h("span", {}, `${a.tokens} tokens`), h("span", {}, fmtCost(a.estCostUsd)))
      : null,
    tasteAgain,
  );
}

// ---------- one tasting ----------
const started = new Set<string>();

async function roundPage(id: string) {
  const root = h("div", {}, h("p", { class: "muted" }, "Loading…"));
  shell(root);
  let ranking: string[] = [];
  const guesses: Record<string, string> = {};
  let timer: number | undefined;

  const stop = () => timer !== undefined && clearTimeout(timer);
  window.addEventListener("hashchange", stop, { once: true });

  async function load() {
    let data: RoundResp;
    try {
      data = await api<RoundResp>(`/api/rounds/${id}`);
    } catch (e) {
      return mount(root, errorBox((e as Error).message));
    }
    // Ask each pending slot's model to run, once per page visit.
    for (const a of data.answers) {
      const key = `${id}:${a.slot}`;
      if (a.status === "pending" && !started.has(key)) {
        started.add(key);
        api(`/api/rounds/${id}/answers/${a.slot}`, { method: "POST" }).then(load, load);
      }
    }
    render(data);
    if (data.answers.some((a) => a.status === "pending" || a.status === "running")) {
      stop();
      timer = window.setTimeout(load, 2500);
    }
  }

  function render(data: RoundResp) {
    const voted = !!data.myRanking;
    const done = data.answers.filter((a) => a.status === "done").map((a) => a.slot);
    const stillComing = data.answers.some((a) => a.status === "pending" || a.status === "running");
    ranking = ranking.filter((s) => done.includes(s));
    for (const s of Object.keys(guesses)) if (!done.includes(s)) delete guesses[s];

    const cards = h(
      "div",
      { class: `tasting${voted ? " revealed" : ""}` },
      ...data.answers.map((a) => answerCard(a, voted, data, ranking, guesses, () => render(data))),
    );

    const err = h("div");
    const canSubmit = !voted && done.length >= 2 && ranking.length === done.length;
    const guessed = Object.keys(guesses).length;
    const step = (label: string, n: number, of: number) =>
      h("span", { class: `progress${n === of && of > 0 ? " full" : ""}` }, h("b", {}, `${n}/${of}`), ` ${label}`);
    const bar = voted
      ? null
      : h(
          "div",
          { class: `actionbar${canSubmit ? " ready" : ""}` },
          h(
            "div",
            { class: "progress-row" },
            done.length < 2
              ? h("span", { class: "muted" }, "Waiting for the answers…")
              : [step("ranked", ranking.length, done.length), step("guessed", guessed, done.length)].reduce<HTMLElement>(
                  (row, el) => (row.append(el), row),
                  h("span", { class: "steps-row" }),
                ),
            h(
              "span",
              { class: "muted hint" },
              done.length < 2
                ? ""
                : ranking.length < done.length
                  ? "Tap the answers from best to worst."
                  : stillComing
                    ? "You can submit now, or wait for the last answer."
                    : guessed < done.length
                      ? "Guessing is optional."
                      : "All four ranked.",
            ),
          ),
          h(
            "div",
            { class: "row-buttons" },
            h("button", { type: "button", onclick: () => ((ranking = []), render(data)), disabled: ranking.length === 0 }, "Start over"),
            h(
              "button",
              {
                type: "button",
                class: "primary",
                disabled: !canSubmit,
                onclick: async (e: Event) => {
                  (e.currentTarget as HTMLButtonElement).disabled = true;
                  try {
                    const res = await api<RoundResp>(`/api/rounds/${id}/vote`, { body: { ranking, guesses } });
                    stop();
                    if (me) {
                      me.stats.tastings += 1;
                      me.stats.guessRight += res.myGuess?.right ?? 0;
                      me.stats.guessTotal += res.myGuess?.total ?? 0;
                    }
                    render(res);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  } catch (e2) {
                    mount(err, errorBox((e2 as Error).message));
                  }
                },
              },
              "Reveal who wrote what",
            ),
          ),
          err,
        );

    const label =
      data.round.visibility === "daily"
        ? `Today's blind taste · ${data.votes} taster${data.votes === 1 ? "" : "s"}`
        : !data.round.isMine
          ? "A friend's challenge"
          : ago(data.round.created_at);
    mount(
      root,
      h(
        "section",
        { class: "prompt-box" },
        h(
          "div",
          { class: "prompt-meta" },
          h("span", { class: `tag t-${data.round.task_type}` }, TASK_LABELS[data.round.task_type] ?? data.round.task_type),
          h("span", { class: "meta" }, label),
        ),
        h("blockquote", {}, data.round.prompt),
      ),
      ...(voted ? [revealSummary(data)] : []),
      cards,
      ...(bar ? [bar] : []),
    );
  }

  load();
}

function answerCard(
  a: Answer,
  voted: boolean,
  data: RoundResp,
  ranking: string[],
  guesses: Record<string, string>,
  rerender: () => void,
) {
  const myRanking = data.myRanking;
  const place = voted ? (myRanking?.indexOf(a.slot) ?? -1) + 1 : ranking.indexOf(a.slot) + 1;
  const clickable = !voted && a.status === "done";
  const long = (a.text ?? "").length > 650;
  const answer = h("div", { class: `answer${long ? " clip" : ""}` }, renderMarkdown(a.text ?? ""));
  const more = long
    ? (h(
        "button",
        {
          type: "button",
          class: "more",
          onclick: (e: Event) => {
            e.stopPropagation();
            const open = answer.classList.toggle("open");
            (e.currentTarget as HTMLElement).textContent = open ? "Show less" : "Show all";
          },
        },
        "Show all",
      ) as HTMLElement)
    : null;
  const body =
    a.status === "done"
      ? h("div", { class: "answer-wrap" }, answer, more)
      : a.status === "failed"
        ? h("p", { class: "muted" }, "This model didn't answer in time.")
        : h("div", { class: "pouring" }, h("span"), h("span"), h("span"));

  // Before the reveal: tap who you think wrote it. Each name goes to one answer.
  let guessEl: Node | null = null;
  if (!voted && a.status === "done") {
    guessEl = h(
      "div",
      { class: "guesses", role: "group", "aria-label": `Who wrote answer ${a.slot}?` },
      h("span", { class: "muted" }, "Who wrote it?"),
      ...GUESSES.map((g) =>
        h(
          "button",
          {
            type: "button",
            class: `pill${guesses[a.slot] === g.maker ? " on" : ""}`,
            "aria-pressed": guesses[a.slot] === g.maker ? "true" : "false",
            onclick: (e: Event) => {
              e.stopPropagation();
              if (guesses[a.slot] === g.maker) delete guesses[a.slot];
              else {
                for (const [s, m] of Object.entries(guesses)) if (m === g.maker) delete guesses[s];
                guesses[a.slot] = g.maker;
              }
              rerender();
            },
            onkeydown: (e: Event) => e.stopPropagation(),
          },
          g.label,
        ),
      ),
    );
  } else if (voted && a.maker && data.myGuess?.guesses[a.slot]) {
    const g = data.myGuess.guesses[a.slot]!;
    const right = g === a.maker;
    guessEl = h("p", { class: right ? "guess-right" : "guess-wrong" }, right ? `✓ You guessed ${guessLabel(g)}` : `✗ You guessed ${guessLabel(g)}`);
  }

  const card = h(
    "article",
    {
      class: `cup${place ? " ranked" : ""}${clickable ? " clickable" : ""}${a.status === "failed" ? " failed" : ""}`,
      tabindex: clickable ? 0 : null,
      "aria-label": clickable ? `Answer ${a.slot}. ${place ? `Ranked ${ordinal(place)}.` : "Tap to rank."}` : null,
      onclick: clickable
        ? () => {
            const i = ranking.indexOf(a.slot);
            if (i >= 0) ranking.splice(i, 1);
            else ranking.push(a.slot);
            rerender();
          }
        : null,
      onkeydown: clickable
        ? (e: KeyboardEvent) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              (e.currentTarget as HTMLElement).click();
            }
          }
        : null,
    },
    h(
      "header",
      {},
      h("span", { class: "slot" }, a.slot),
      voted && a.model ? h("span", { class: "who" }, dot(a.maker), h("b", {}, a.model)) : clickable && !place ? h("span", { class: "muted tap" }, "Tap to rank") : null,
      place ? h("span", { class: "place" }, ordinal(place)) : null,
    ),
    body,
    guessEl,
    voted && a.status === "done"
      ? h(
          "footer",
          {},
          h("span", {}, `${fmtMs(a.latencyMs)}`),
          h("span", {}, fmtCost(a.estCostUsd)),
          a.firstPct != null && data.votes > 1 ? h("span", {}, `${a.firstPct}% put it first`) : null,
        )
      : null,
  );
  if (voted && a.maker) card.style.setProperty("--maker", makerColor(a.maker));
  return card;
}

function ordinal(n: number) {
  return ["", "1st", "2nd", "3rd", "4th"][n] ?? `${n}th`;
}

function revealSummary(data: RoundResp) {
  const done = data.answers.filter((a) => a.status === "done" && a.model);
  const bySlot = Object.fromEntries(done.map((a) => [a.slot, a]));
  const mine = data.myRanking ?? [];
  const top = bySlot[mine[0] ?? ""];
  const fav = data.votes > 1 ? [...done].sort((x, y) => (y.firstPct ?? 0) - (x.firstPct ?? 0))[0] : undefined;

  const figure = (label: string, value: Node | string, note?: string) =>
    h("div", { class: "figure" }, h("span", { class: "label" }, label), h("span", { class: "value" }, value), note ? h("span", { class: "note" }, note) : null);
  const figures = h(
    "div",
    { class: "figures" },
    figure("Your favourite", top ? h("span", {}, dot(top.maker), top.model!) : "?"),
    data.myGuess ? figure("Your guesses", `${data.myGuess.right} of ${data.myGuess.total}`, data.myGuess.right === data.myGuess.total ? "All right" : undefined) : figure("Your guesses", "None"),
    fav ? figure("Tasters' favourite", h("span", {}, dot(fav.maker), fav.model!), `${fav.firstPct}% of ${data.votes} put it first`) : figure("Tasters so far", String(data.votes)),
  );

  const lines: Node[] = [];
  if (data.challenger) {
    const theirs = data.challenger.ranking;
    const same = mine.filter((s, i) => theirs[i] === s).length;
    const theirTop = bySlot[theirs[0] ?? ""];
    lines.push(
      h(
        "p",
        {},
        theirTop && top && theirTop.slot === top.slot
          ? `Your friend also put ${top.model} first.`
          : `Your friend put ${theirTop?.model ?? "another model"} first.`,
        ` You agreed on ${same} of ${mine.length} places.`,
        data.challenger.guessTotal ? ` They guessed ${data.challenger.guessRight} of ${data.challenger.guessTotal}.` : "",
      ),
    );
  }
  const fastest = [...done].sort((a, b) => (a.latencyMs ?? 1e9) - (b.latencyMs ?? 1e9))[0];
  if (top && fastest && fastest.slot === top.slot) lines.push(h("p", { class: "muted" }, "Your favourite was also the fastest to answer."));
  else if (fastest) lines.push(h("p", { class: "muted" }, `The fastest was ${fastest.model}, at ${fmtMs(fastest.latencyMs)}.`));

  const shareBtn = h("button", { type: "button", class: "primary" }, "Challenge a friend") as HTMLButtonElement;
  shareBtn.onclick = () => shareRound(data, shareBtn);
  return h(
    "section",
    { class: "reveal" },
    figures,
    ...lines,
    h("div", { class: "row-buttons" }, shareBtn, h("a", { href: "#/board/everyone", class: "button" }, "See the blind leaderboard")),
  );
}

async function shareRound(data: RoundResp, btn: HTMLButtonElement) {
  btn.disabled = true;
  try {
    await api(`/api/rounds/${data.round.id}/share`, { method: "POST" });
    const url = `${location.origin}/#/r/${data.round.id}`;
    const text = data.myGuess
      ? `I blind-tasted 4 AI models and guessed ${data.myGuess.right} of ${data.myGuess.total}. Can you tell Claude, GPT, Gemini and Qwen apart?`
      : "I blind-tasted 4 AI models on a real prompt. Can you tell Claude, GPT, Gemini and Qwen apart?";
    const nav = navigator as Navigator & { share?: (d: { title: string; text: string; url: string }) => Promise<void> };
    if (nav.share) {
      await nav.share({ title: "Blind Taste Test", text, url }).catch(() => {});
      btn.textContent = "Challenge a friend";
    } else {
      await navigator.clipboard?.writeText(`${text} ${url}`);
      btn.textContent = "Link copied";
    }
  } catch (e) {
    btn.textContent = (e as Error).message;
  }
  btn.disabled = false;
}

// ---------- leaderboard ----------
interface BarRow { model: string; maker: string; value: number; label: string; sub: string; badge?: string }

// Bars read faster than a table: one row per model, the bar is its share of wins.
function bars(rows: BarRow[]) {
  return h(
    "ol",
    { class: "bars" },
    ...rows.map((r, i) => {
      const fill = h("span", { class: "fill" });
      fill.style.width = `${Math.max(2, Math.round(r.value * 100))}%`;
      fill.style.background = makerColor(r.maker);
      return h(
        "li",
        { class: i === 0 ? "lead" : "" },
        h("span", { class: "rank" }, i + 1),
        h(
          "div",
          { class: "bar-body" },
          h("div", { class: "bar-head" }, h("b", {}, r.model), r.badge ? h("span", { class: "badge" }, r.badge) : null, h("span", { class: "val" }, r.label)),
          h("div", { class: "track" }, fill),
          h("span", { class: "muted sub" }, r.sub),
        ),
      );
    }),
  );
}

async function boardPage(scope: "mine" | "crowd") {
  const root = h("div", { class: "boards" }, h("p", { class: "muted" }, "Loading…"));
  shell(
    h(
      "div",
      { class: "board-head" },
      h("h2", {}, scope === "crowd" ? "The blind leaderboard" : "Your leaderboard"),
      h(
        "div",
        { class: "tabs" },
        h("a", { href: "#/board", class: scope === "mine" ? "on" : "" }, "Yours"),
        h("a", { href: "#/board/everyone", class: scope === "crowd" ? "on" : "" }, "Everyone"),
      ),
    ),
    root,
  );
  try {
    if (scope === "crowd") return mount(root, ...(await crowdBoard()));
    const { boards } = await api<BoardResp>("/api/board");
    const filled = boards.filter((b) => b.rows.length);
    if (!filled.length)
      return mount(
        root,
        h("section", { class: "panel empty" }, h("h3", {}, "Your board fills up as you taste"), h("p", { class: "muted" }, "Rank one set of answers and your own ranking of the four models starts here."), h("a", { href: "#/today", class: "button primary" }, "Taste today's prompt")),
      );
    const picks = h(
      "section",
      { class: "panel picks" },
      h("h3", {}, "Who answers when you ask"),
      h(
        "ul",
        {},
        ...boards.map((b) =>
          h(
            "li",
            {},
            h("span", { class: `tag t-${b.taskType}` }, TASK_LABELS[b.taskType] ?? b.taskType),
            h("b", {}, b.pick.model),
            h("span", { class: "muted" }, b.pick.basis === "task" ? "" : b.pick.basis === "team" ? "best overall so far" : "default until you vote"),
          ),
        ),
      ),
    );
    mount(
      root,
      picks,
      ...filled.map((b) =>
        h(
          "section",
          { class: "panel" },
          h("h3", {}, h("span", { class: `tag t-${b.taskType}` }, TASK_LABELS[b.taskType] ?? b.taskType)),
          bars(
            b.rows.map((r) => ({
              model: r.model,
              maker: r.maker,
              value: r.winRate ?? 0,
              label: `Elo ${r.elo}`,
              sub: `${r.winRate == null ? "?" : Math.round(r.winRate * 100)}% wins in ${r.games} head-to-heads · ${fmtMs(r.avgMs)} · ${fmtCost(r.avgCostUsd)}`,
              badge: b.bestValue === r.model ? "best value" : undefined,
            })),
          ),
        ),
      ),
      h("p", { class: "fine" }, "Elo starts at 1000. Each ranking counts as head-to-head games between the answers. Costs are estimates from each maker's published prices."),
    );
  } catch (e) {
    mount(root, errorBox((e as Error).message));
  }
}

async function crowdBoard(): Promise<Node[]> {
  const c = await api<CrowdResp>("/api/board?scope=crowd");
  if (!c.overall.length) return [h("section", { class: "panel empty" }, h("h3", {}, "No votes yet"), h("a", { href: "#/today", class: "button primary" }, "Be the first to taste"))];
  const toBars = (rows: CrowdRow[]) =>
    bars(rows.map((r) => ({ model: r.model, maker: r.maker, value: r.winRate, label: `${Math.round(r.winRate * 100)}%`, sub: `${r.games} head-to-heads` })));
  return [
    h(
      "section",
      { class: "panel hero-board" },
      h("p", { class: "muted" }, `Every blind vote from ${c.tasters} taster${c.tasters === 1 ? "" : "s"}. Nobody saw a model's name before ranking.`),
      toBars(c.overall),
    ),
    h(
      "div",
      { class: "board-grid" },
      ...c.boards
        .filter((b) => b.rows.length)
        .map((b) => h("section", { class: "panel" }, h("h3", {}, h("span", { class: `tag t-${b.taskType}` }, TASK_LABELS[b.taskType] ?? b.taskType)), toBars(b.rows))),
    ),
    h("p", { class: "fine" }, "The bar is the share of head-to-head games a model won: each ranking of four answers counts as six games."),
  ];
}

// Start over on this browser (handy for demos).
(window as unknown as { leaveTeam: () => void }).leaveTeam = () => {
  clearToken();
  me = null;
  go("/");
};
