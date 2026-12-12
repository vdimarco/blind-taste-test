import "./style.css";
import { api, clearToken, getToken, setToken, type Answer, type BoardResp, type MeResp, type RoundResp, type RoundSummary } from "./api";
import { ago, fmtCost, fmtMs, h, mount, TASK_LABELS } from "./dom";

const app = document.getElementById("app")!;
let me: MeResp | null = null;

// ---------- routing ----------
window.addEventListener("hashchange", route);
route();

async function route() {
  const hash = location.hash.replace(/^#/, "") || "/";
  if (!getToken()) return welcome();
  if (!me) {
    try {
      me = await api<MeResp>("/api/me");
    } catch {
      me = null;
      return welcome();
    }
  }
  const m = hash.match(/^\/r\/([0-9a-f-]+)$/);
  if (m) return roundPage(m[1]!);
  if (hash === "/board") return boardPage();
  return homePage();
}

function go(path: string) {
  if (location.hash === `#${path}`) route();
  else location.hash = path;
}

function shell(...content: Node[]) {
  const nav = me
    ? h(
        "nav",
        { class: "nav" },
        h("a", { href: "#/", class: "brand" }, "Blind Taste Test"),
        h("a", { href: "#/" }, "Tastings"),
        h("a", { href: "#/board" }, "Leaderboard"),
        h(
          "span",
          { class: "team" },
          `${me.team.name} · code `,
          h(
            "button",
            {
              class: "code",
              title: "Copy the join code",
              onclick: () => navigator.clipboard?.writeText(me!.team.joinCode),
            },
            me.team.joinCode,
          ),
        ),
      )
    : h("nav", { class: "nav" }, h("a", { href: "#/", class: "brand" }, "Blind Taste Test"));
  mount(app, nav, h("main", {}, ...content));
}

function errorBox(msg: string) {
  return h("p", { class: "error", role: "alert" }, msg);
}

// ---------- welcome ----------
function welcome() {
  const startErr = h("div");
  const joinErr = h("div");
  const teamName = h("input", { placeholder: "Team name", maxlength: 60, required: true }) as HTMLInputElement;
  const yourName = h("input", { placeholder: "Your name", maxlength: 40, required: true }) as HTMLInputElement;
  const code = h("input", { placeholder: "Join code", maxlength: 12, required: true, class: "upper" }) as HTMLInputElement;
  const yourName2 = h("input", { placeholder: "Your name", maxlength: 40, required: true }) as HTMLInputElement;

  async function enter(path: string, payload: unknown, errEl: HTMLElement) {
    try {
      const r = await api<{ token: string }>(path, { body: payload });
      setToken(r.token);
      me = null;
      go("/");
    } catch (e) {
      mount(errEl, errorBox((e as Error).message));
    }
  }

  shell(
    h(
      "section",
      { class: "hero" },
      h("h1", {}, "Which AI model is best at ", h("em", {}, "your"), " team's work?"),
      h(
        "p",
        { class: "lede" },
        "Send a real prompt to four models from four makers. Your team ranks the answers without knowing who wrote them. Then the labels come off.",
      ),
      h(
        "ol",
        { class: "steps" },
        h("li", {}, h("b", {}, "Pour"), " one prompt into Claude, GPT, Gemini and Qwen at once."),
        h("li", {}, h("b", {}, "Taste"), " the four answers, labelled only A to D."),
        h("li", {}, h("b", {}, "Rank"), " them. Each vote moves your team's own leaderboard."),
        h("li", {}, h("b", {}, "Reveal"), " who wrote what, how fast it was, and what it cost."),
      ),
    ),
    h(
      "section",
      { class: "cards two" },
      h(
        "form",
        {
          class: "panel",
          onsubmit: (e: Event) => {
            e.preventDefault();
            enter("/api/teams", { name: teamName.value, displayName: yourName.value }, startErr);
          },
        },
        h("h2", {}, "Start a team"),
        teamName,
        yourName,
        h("button", { type: "submit", class: "primary" }, "Start tasting"),
        startErr,
      ),
      h(
        "form",
        {
          class: "panel",
          onsubmit: (e: Event) => {
            e.preventDefault();
            enter("/api/join", { joinCode: code.value, displayName: yourName2.value }, joinErr);
          },
        },
        h("h2", {}, "Join your team"),
        code,
        yourName2,
        h("button", { type: "submit" }, "Join"),
        joinErr,
      ),
    ),
  );
}

// ---------- home: waiting for your vote, new tasting, history ----------
async function homePage() {
  const waiting = h("div", { class: "list" }, h("p", { class: "muted" }, "Loading…"));
  const history = h("div", { class: "list" });
  shell(
    h("section", {}, h("h2", {}, "Waiting for your vote"), waiting),
    newTastingForm(),
    h("section", {}, h("h2", {}, "All tastings"), history),
  );
  try {
    const { rounds } = await api<{ rounds: RoundSummary[] }>("/api/rounds");
    // A tasting that finished with fewer than two answers has nothing to rank.
    const open = rounds.filter((r) => !r.i_voted && !(r.settled >= r.total && r.done < 2));
    mount(
      waiting,
      ...(open.length
        ? open.map(roundRow)
        : [h("p", { class: "muted" }, "Nothing to taste right now. Start a tasting below, or share your join code.")]),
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
      `${r.author} · ${ago(r.created_at)} · ${r.votes} vote${r.votes === 1 ? "" : "s"}`,
      r.i_voted ? " · voted" : "",
      r.settled >= r.total && r.done < 2 ? " · no answers came back" : "",
    ),
  );
}

function newTastingForm() {
  let taskType = "email";
  const err = h("div");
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
  const submit = h("button", { type: "submit", class: "primary" }, "Pour four answers") as HTMLButtonElement;

  return h(
    "form",
    {
      class: "panel",
      onsubmit: async (e: Event) => {
        e.preventDefault();
        submit.disabled = true;
        try {
          const r = await api<{ id: string }>("/api/rounds", { body: { taskType, prompt: prompt.value } });
          go(`/r/${r.id}`);
        } catch (e2) {
          mount(err, errorBox((e2 as Error).message));
          submit.disabled = false;
        }
      },
    },
    h("h2", {}, "New tasting"),
    chips,
    prompt,
    h("p", { class: "fine" }, "Your team and the four model makers see this prompt. Please don't paste anything confidential."),
    submit,
    err,
  );
}

// ---------- one tasting ----------
const started = new Set<string>();

async function roundPage(id: string) {
  const root = h("div", {}, h("p", { class: "muted" }, "Loading…"));
  shell(root);
  let ranking: string[] = [];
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

    const cards = h(
      "div",
      { class: `tasting${voted ? " revealed" : ""}` },
      ...data.answers.map((a) => answerCard(a, voted, data.myRanking, ranking, () => render(data))),
    );

    const err = h("div");
    const canSubmit = !voted && done.length >= 2 && ranking.length === done.length;
    const controls = voted
      ? revealSummary(data)
      : h(
          "div",
          { class: "controls" },
          h(
            "p",
            { class: "muted" },
            done.length < 2
              ? "The answers are being poured…"
              : ranking.length < done.length
                ? `Tap the answers from best to worst. ${ranking.length} of ${done.length} ranked.`
                : stillComing
                  ? "Ranked. You can submit now, or wait for the last answer."
                  : "Ranked. Submit to see who wrote what.",
          ),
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
                  const res = await api<RoundResp>(`/api/rounds/${id}/vote`, { body: { ranking } });
                  stop();
                  render(res);
                } catch (e2) {
                  mount(err, errorBox((e2 as Error).message));
                }
              },
            },
            "Submit and reveal",
          ),
          err,
        );

    mount(
      root,
      h(
        "section",
        { class: "prompt-box" },
        h("span", { class: `tag t-${data.round.task_type}` }, TASK_LABELS[data.round.task_type] ?? data.round.task_type),
        h("p", { class: "meta" }, `${data.round.author} · ${ago(data.round.created_at)}`),
        h("blockquote", {}, data.round.prompt),
      ),
      cards,
      controls,
    );
  }

  load();
}

function answerCard(a: Answer, voted: boolean, myRanking: string[] | null, ranking: string[], rerender: () => void) {
  const place = voted ? (myRanking?.indexOf(a.slot) ?? -1) + 1 : ranking.indexOf(a.slot) + 1;
  const clickable = !voted && a.status === "done";
  const body =
    a.status === "done"
      ? h("div", { class: "answer" }, a.text ?? "")
      : a.status === "failed"
        ? h("p", { class: "muted" }, "This model didn't answer in time. It sits this one out.")
        : h("div", { class: "pouring" }, h("span"), h("span"), h("span"));

  return h(
    "article",
    {
      class: `cup${place ? " ranked" : ""}${clickable ? " clickable" : ""}${a.status === "failed" ? " failed" : ""}`,
      tabindex: clickable ? 0 : null,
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
      place ? h("span", { class: "place" }, ordinal(place)) : null,
      voted && a.model ? h("span", { class: "who" }, h("b", {}, a.model), ` · ${a.maker}`) : null,
    ),
    body,
    voted && a.status === "done"
      ? h(
          "footer",
          {},
          h("span", {}, `⏱ ${fmtMs(a.latencyMs)}`),
          h("span", {}, `${(a.inputTokens ?? 0) + (a.outputTokens ?? 0)} tokens`),
          h("span", {}, fmtCost(a.estCostUsd)),
          a.avgPlace != null ? h("span", {}, `team avg place ${a.avgPlace.toFixed(1)}`) : null,
        )
      : null,
  );
}

function ordinal(n: number) {
  return ["", "1st", "2nd", "3rd", "4th"][n] ?? `${n}th`;
}

function revealSummary(data: RoundResp) {
  const done = data.answers.filter((a) => a.status === "done" && a.model);
  const mine = data.myRanking ?? [];
  const top = done.find((a) => a.slot === mine[0]);
  const fastest = [...done].sort((a, b) => (a.latencyMs ?? 1e9) - (b.latencyMs ?? 1e9))[0];
  const priced = done.filter((a) => a.estCostUsd != null && a.estCostUsd > 0);
  const lines: Node[] = [];
  if (top) lines.push(h("p", { class: "big" }, "Your top pick was ", h("b", {}, top.model!), "."));
  if (top && fastest && fastest.slot === top.slot) lines.push(h("p", {}, "It was also the fastest to answer."));
  else if (fastest) lines.push(h("p", {}, `The fastest was ${fastest.model}, at ${fmtMs(fastest.latencyMs)}.`));
  if (top && top.estCostUsd && priced.length >= 2) {
    const dearest = priced.reduce((x, y) => (y.estCostUsd! > x.estCostUsd! ? y : x));
    if (dearest.slot !== top.slot && dearest.estCostUsd! / top.estCostUsd >= 2)
      lines.push(h("p", {}, `It cost ${Math.round(dearest.estCostUsd! / top.estCostUsd)} times less than ${dearest.model}.`));
  }
  lines.push(
    h(
      "p",
      { class: "muted" },
      `${data.voters.length} vote${data.voters.length === 1 ? "" : "s"} so far: ${data.voters.join(", ")}.`,
    ),
  );
  return h("section", { class: "reveal" }, ...lines, h("a", { href: "#/board", class: "button" }, "See the leaderboard"));
}

// ---------- leaderboard ----------
async function boardPage() {
  const root = h("div", {}, h("p", { class: "muted" }, "Loading…"));
  shell(h("h2", {}, "Your team's leaderboard"), root);
  try {
    const { boards } = await api<BoardResp>("/api/board");
    const filled = boards.filter((b) => b.rows.length);
    if (!filled.length) return mount(root, h("p", { class: "muted" }, "No votes yet. Rank a tasting to start the board."));
    mount(
      root,
      ...filled.map((b) =>
        h(
          "section",
          { class: "panel" },
          h("h3", {}, h("span", { class: `tag t-${b.taskType}` }, TASK_LABELS[b.taskType] ?? b.taskType)),
          h(
            "table",
            { class: "board" },
            h("thead", {}, h("tr", {}, ...["#", "Model", "Elo", "Games", "Win rate", "Speed", "Avg cost"].map((c) => h("th", {}, c)))),
            h(
              "tbody",
              {},
              ...b.rows.map((r, i) =>
                h(
                  "tr",
                  {},
                  h("td", {}, i + 1),
                  h(
                    "td",
                    {},
                    h("b", {}, r.model),
                    h("span", { class: "muted" }, ` ${r.maker}`),
                    b.bestValue === r.model ? h("span", { class: "badge" }, "best value") : null,
                  ),
                  h("td", {}, r.elo),
                  h("td", {}, r.games),
                  h("td", {}, r.winRate == null ? "?" : `${Math.round(r.winRate * 100)}%`),
                  h("td", {}, fmtMs(r.avgMs)),
                  h("td", {}, fmtCost(r.avgCostUsd)),
                ),
              ),
            ),
          ),
        ),
      ),
      h("p", { class: "fine" }, "Elo starts at 1000. Each ranking counts as head-to-head games between the answers. Costs are estimates from each maker's published prices."),
    );
  } catch (e) {
    mount(root, errorBox((e as Error).message));
  }
}

// Leave the team on this browser (handy for demos).
(window as unknown as { leaveTeam: () => void }).leaveTeam = () => {
  clearToken();
  me = null;
  go("/");
};
