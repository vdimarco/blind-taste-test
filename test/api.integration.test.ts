// Runs the real functions against a real Postgres, with the model calls faked.
// Skipped unless NETLIFY_DB_URL points at a database with the migrations applied:
//   NETLIFY_DB_URL=postgres://... npx vitest run
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const enabled = !!process.env.NETLIFY_DB_URL;
const d = enabled ? describe : describe.skip;

type Handler = (req: Request, ctx?: unknown) => Promise<Response>;
const ctx = (params: Record<string, string> = {}) => ({ params }) as unknown;

function req(path: string, opts: { method?: string; token?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = {};
  if (opts.token) headers["x-member-token"] = opts.token;
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  return new Request(`http://localhost${path}`, {
    method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}

d("API with a real database", () => {
  let teams: Handler, me: Handler, rounds: Handler, round: Handler, answer: Handler, vote: Handler, board: Handler, ask: Handler, daily: Handler, share: Handler;
  const seen: string[] = [];

  beforeAll(async () => {
    for (const [k, v] of Object.entries({
      ANTHROPIC_BASE_URL: "https://gw.test/anthropic", ANTHROPIC_API_KEY: "k",
      OPENAI_BASE_URL: "https://gw.test/openai", OPENAI_API_KEY: "k",
      GOOGLE_GEMINI_BASE_URL: "https://gw.test/gemini", GEMINI_API_KEY: "k",
      OPENROUTER_BASE_URL: "https://gw.test/openrouter", OPENROUTER_API_KEY: "k",
      ROUNDS_PER_TEAM_PER_DAY: "3",
      ASKS_PER_TEAM_PER_DAY: "4",
    })) process.env[k] = v;

    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      if (!u.startsWith("https://gw.test/")) return realFetch(url, init);
      seen.push(u);
      if (u.includes("/anthropic/")) return Response.json({ content: [{ type: "text", text: "claude says hi" }], usage: { input_tokens: 10, output_tokens: 20 } });
      if (u.includes("/gemini/")) return Response.json({ candidates: [{ content: { parts: [{ text: "gemini says hi" }] } }], usageMetadata: { promptTokenCount: 11, candidatesTokenCount: 21 } });
      if (u.includes("/openrouter/")) return new Response("upstream busy", { status: 503 });
      return Response.json({ choices: [{ message: { content: "gpt says hi" } }], usage: { prompt_tokens: 12, completion_tokens: 22 } });
    });

    const { getDatabase } = await import("@netlify/database");
    await getDatabase().sql`TRUNCATE teams CASCADE`;
    teams = (await import("../netlify/functions/teams.js")).default as Handler;
    me = (await import("../netlify/functions/me.js")).default as Handler;
    rounds = (await import("../netlify/functions/rounds.js")).default as Handler;
    round = (await import("../netlify/functions/round.js")).default as Handler;
    answer = (await import("../netlify/functions/answer.js")).default as Handler;
    vote = (await import("../netlify/functions/vote.js")).default as Handler;
    board = (await import("../netlify/functions/board.js")).default as Handler;
    ask = (await import("../netlify/functions/ask.js")).default as Handler;
    daily = (await import("../netlify/functions/daily.js")).default as Handler;
    share = (await import("../netlify/functions/share.js")).default as Handler;
  });

  afterAll(() => vi.unstubAllGlobals());

  let ana = "", ben = "", outsider = "", joinCode = "", roundId = "";

  it("creates and joins a team", async () => {
    const r1 = await teams(req("/api/teams", { body: { name: "Ops", displayName: "Ana" } }));
    expect(r1.status).toBe(201);
    const j1 = await r1.json();
    ana = j1.token;
    joinCode = j1.team.joinCode;
    expect(joinCode).toMatch(/^[A-Z0-9]{6}$/);

    const r2 = await teams(req("/api/join", { body: { joinCode: joinCode.toLowerCase(), displayName: "Ben" } }));
    expect(r2.status).toBe(201);
    ben = (await r2.json()).token;

    const r3 = await teams(req("/api/teams", { body: { name: "Other", displayName: "Zed" } }));
    outsider = (await r3.json()).token;

    const m = await (await me(req("/api/me", { token: ben }))).json();
    expect(m).toMatchObject({ member: { displayName: "Ben" }, team: { name: "Ops", joinCode } });

    expect((await teams(req("/api/join", { body: { joinCode: "NOPE00", displayName: "X" } }))).status).toBe(404);
    expect((await me(req("/api/me"))).status).toBe(401);
  });

  it("starts a tasting and keeps models hidden", async () => {
    expect((await rounds(req("/api/rounds", { token: ana, body: { taskType: "poetry", prompt: "x" } }))).status).toBe(400);
    const r = await rounds(req("/api/rounds", { token: ana, body: { taskType: "email", prompt: "Write a short thank-you note." } }));
    expect(r.status).toBe(201);
    const j = await r.json();
    roundId = j.id;
    expect(j.slots).toEqual(["A", "B", "C", "D"]);

    const results = await Promise.all(
      ["A", "B", "C", "D"].map(async (s) => (await answer(req(`/api/rounds/${roundId}/answers/${s}`, { method: "POST", token: ana }), ctx({ id: roundId, slot: s }))).json()),
    );
    expect(results.filter((x) => x.status === "done")).toHaveLength(3);
    expect(results.filter((x) => x.status === "failed")).toHaveLength(1);
    expect(seen).toHaveLength(4);

    // Running a slot again does not call the model again.
    await answer(req(`/api/rounds/${roundId}/answers/A`, { method: "POST", token: ana }), ctx({ id: roundId, slot: "A" }));
    expect(seen).toHaveLength(4);

    const view = await (await round(req(`/api/rounds/${roundId}`, { token: ben }), ctx({ id: roundId }))).json();
    expect(view.myRanking).toBeNull();
    for (const a of view.answers) expect(a).not.toHaveProperty("model");
    expect(JSON.stringify(view)).not.toMatch(/claude-sonnet|gpt-6|gemini-3|qwen/);

    const other = await round(req(`/api/rounds/${roundId}`, { token: outsider }), ctx({ id: roundId }));
    expect(other.status).toBe(404);
  });

  it("checks the ranking, records one vote each, and reveals", async () => {
    const view = await (await round(req(`/api/rounds/${roundId}`, { token: ana }), ctx({ id: roundId }))).json();
    const done: string[] = view.answers.filter((a: { status: string }) => a.status === "done").map((a: { slot: string }) => a.slot);

    const bad = await vote(req(`/api/rounds/${roundId}/vote`, { token: ana, body: { ranking: [done[0], done[0], done[1]] } }), ctx({ id: roundId }));
    expect(bad.status).toBe(400);

    const ok = await vote(req(`/api/rounds/${roundId}/vote`, { token: ana, body: { ranking: done } }), ctx({ id: roundId }));
    expect(ok.status).toBe(200);
    const reveal = await ok.json();
    expect(reveal.myRanking).toEqual(done);
    const top = reveal.answers.find((a: { slot: string }) => a.slot === done[0]);
    expect(top.model).toBeTruthy();
    expect(top.latencyMs).toBeGreaterThanOrEqual(0);
    expect(top.avgPlace).toBe(1);

    const again = await vote(req(`/api/rounds/${roundId}/vote`, { token: ana, body: { ranking: done } }), ctx({ id: roundId }));
    expect(again.status).toBe(409);

    const benVote = await vote(req(`/api/rounds/${roundId}/vote`, { token: ben, body: { ranking: [...done].reverse() } }), ctx({ id: roundId }));
    expect(benVote.status).toBe(200);
    expect((await benVote.json()).votes).toBe(2);
  });

  it("builds the board and lists tastings", async () => {
    const b = await (await board(req("/api/board", { token: ana }))).json();
    const email = b.boards.find((x: { taskType: string }) => x.taskType === "email");
    expect(email.rows).toHaveLength(3);
    expect(email.rows.every((r: { games: number }) => r.games === 4)).toBe(true);
    const sum = email.rows.reduce((s: number, r: { elo: number }) => s + r.elo, 0);
    expect(Math.abs(sum - 3000)).toBeLessThanOrEqual(2);

    const list = await (await rounds(req("/api/rounds", { token: ben }))).json();
    expect(list.rounds).toHaveLength(1);
    expect(list.rounds[0]).toMatchObject({ votes: 2, done: 3, i_voted: true });
    const outsiderList = await (await rounds(req("/api/rounds", { token: outsider }))).json();
    expect(outsiderList.rounds).toHaveLength(0);
  });

  it("caps tastings per team per day", async () => {
    for (let i = 0; i < 2; i++)
      expect((await rounds(req("/api/rounds", { token: ana, body: { taskType: "code", prompt: `p${i}` } }))).status).toBe(201);
    const capped = await rounds(req("/api/rounds", { token: ana, body: { taskType: "code", prompt: "one too many" } }));
    expect(capped.status).toBe(429);
  });

  it("answers asks with the team's own pick", async () => {
    // A team with no votes gets the default model.
    const fresh = await ask(req("/api/ask", { token: outsider, body: { taskType: "email", prompt: "Say hi." } }));
    expect(fresh.status).toBe(201);
    const f = (await fresh.json()).ask;
    expect(f).toMatchObject({ basis: "default", model: "Claude Sonnet 5.5", status: "done", text: "claude says hi" });

    // Ana's team voted on email, so its top-rated email model answers.
    const b = await (await board(req("/api/board", { token: ana }))).json();
    const email = b.boards.find((x: { taskType: string }) => x.taskType === "email");
    const r = await ask(req("/api/ask", { token: ben, body: { taskType: "email", prompt: "Say thanks." } }));
    const a = (await r.json()).ask;
    expect(a.basis).toBe("task");
    expect(a.model).toBe(email.rows[0].model);
    expect(email.pick).toEqual({ model: email.rows[0].model, basis: "task" });
    expect(a.estCostUsd).toBeGreaterThan(0);

    // No code votes yet: the team's best model overall answers.
    const c = (await (await ask(req("/api/ask", { token: ana, body: { taskType: "code", prompt: "Sum a list." } }))).json()).ask;
    expect(c.basis).toBe("team");

    const list = await (await ask(req("/api/ask", { token: ana }))).json();
    expect(list.asks).toHaveLength(2);
    expect(list.asks.map((x: { author: string }) => x.author).sort()).toEqual(["Ana", "Ben"]);

    expect((await ask(req("/api/ask", { token: ana, body: { taskType: "poetry", prompt: "x" } }))).status).toBe(400);
    for (let i = 0; i < 2; i++) expect((await ask(req("/api/ask", { token: ana, body: { taskType: "email", prompt: `p${i}` } }))).status).toBe(201);
    expect((await ask(req("/api/ask", { token: ana, body: { taskType: "email", prompt: "one too many" } }))).status).toBe(429);
  });

  it("starts a personal space with no sign-up", async () => {
    const r = await teams(req("/api/start", { method: "POST" }));
    expect(r.status).toBe(201);
    const j = await r.json();
    expect(j.token).toBeTruthy();
    const m = await (await me(req("/api/me", { token: j.token }))).json();
    expect(m.member.displayName).toBe("You");
    const list = await (await rounds(req("/api/rounds", { token: j.token }))).json();
    expect(list.rounds).toHaveLength(0);
  });

  it("serves one daily taste to everyone and scores guesses", async () => {
    const d1 = await (await daily(req("/api/daily", { token: ana }))).json();
    const d2 = await (await daily(req("/api/daily", { token: outsider }))).json();
    expect(d1.id).toBe(d2.id);

    // Anyone can pour and see it; nobody sees models before voting.
    await Promise.all(["A", "B", "C", "D"].map((s) => answer(req(`/api/rounds/${d1.id}/answers/${s}`, { method: "POST", token: outsider }), ctx({ id: d1.id, slot: s }))));
    const view = await (await round(req(`/api/rounds/${d1.id}`, { token: ana }), ctx({ id: d1.id }))).json();
    expect(view.round.visibility).toBe("daily");
    expect(view.round.isMine).toBe(false);
    const done = view.answers.filter((a: { status: string }) => a.status === "done").map((a: { slot: string }) => a.slot);
    expect(done).toHaveLength(3);

    // Guess right for every slot by reading the makers back after a throwaway vote by the outsider.
    const first = await (await vote(req(`/api/rounds/${d1.id}/vote`, { token: outsider, body: { ranking: done, guesses: { [done[0]]: "Nobody" } } }), ctx({ id: d1.id }))).json();
    expect(first.myGuess).toBeNull();
    const makers = Object.fromEntries(first.answers.filter((a: { status: string }) => a.status === "done").map((a: { slot: string; maker: string }) => [a.slot, a.maker]));
    const guesses = { ...makers, [done[0]]: makers[done[1]] };
    const v = await (await vote(req(`/api/rounds/${d1.id}/vote`, { token: ana, body: { ranking: [...done].reverse(), guesses } }), ctx({ id: d1.id }))).json();
    expect(v.myGuess).toMatchObject({ right: 2, total: 3 });
    expect(v.votes).toBe(2);
    const sumFirst = v.answers.reduce((s: number, a: { firstPct?: number | null }) => s + (a.firstPct ?? 0), 0);
    expect(sumFirst).toBe(100);

    const m = await (await me(req("/api/me", { token: ana }))).json();
    expect(m.stats.guessRight).toBeGreaterThanOrEqual(2);
  });

  it("shares a private tasting as a friend challenge", async () => {
    const r = await (await rounds(req("/api/rounds", { token: outsider, body: { taskType: "email", prompt: "Say hello warmly." } }))).json();
    await Promise.all(["A", "B", "C", "D"].map((s) => answer(req(`/api/rounds/${r.id}/answers/${s}`, { method: "POST", token: outsider }), ctx({ id: r.id, slot: s }))));
    // Private: a stranger can't see or vote on it.
    expect((await round(req(`/api/rounds/${r.id}`, { token: ben }), ctx({ id: r.id }))).status).toBe(404);
    expect((await share(req(`/api/rounds/${r.id}/share`, { method: "POST", token: ben }), ctx({ id: r.id }))).status).toBe(404);

    const view = await (await round(req(`/api/rounds/${r.id}`, { token: outsider }), ctx({ id: r.id }))).json();
    const done = view.answers.filter((a: { status: string }) => a.status === "done").map((a: { slot: string }) => a.slot);
    await vote(req(`/api/rounds/${r.id}/vote`, { token: outsider, body: { ranking: done } }), ctx({ id: r.id }));
    const sh = await share(req(`/api/rounds/${r.id}/share`, { method: "POST", token: outsider }), ctx({ id: r.id }));
    expect((await sh.json()).visibility).toBe("shared");

    const friendView = await (await round(req(`/api/rounds/${r.id}`, { token: ben }), ctx({ id: r.id }))).json();
    expect(friendView.round.isMine).toBe(false);
    expect(friendView.challenger).toBeNull();
    for (const a of friendView.answers) expect(a).not.toHaveProperty("model");
    const fv = await (await vote(req(`/api/rounds/${r.id}/vote`, { token: ben, body: { ranking: done } }), ctx({ id: r.id }))).json();
    expect(fv.challenger.ranking).toEqual(done);
  });

  it("builds the crowd leaderboard from everyone's votes", async () => {
    const c = await (await board(req("/api/board?scope=crowd", { token: ana }))).json();
    expect(c.tasters).toBeGreaterThanOrEqual(3);
    expect(c.overall.length).toBeGreaterThan(0);
    for (const r of c.overall) expect(r.winRate).toBeGreaterThanOrEqual(0);
    const email = c.boards.find((b: { taskType: string }) => b.taskType === "email");
    expect(email.rows.length).toBeGreaterThan(0);
  });
});
