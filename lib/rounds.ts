// Read one tasting for one taster. Model names stay hidden until that taster votes.
// A tasting is visible to its owner, to anyone with the link once shared, and to
// everyone when it is the daily blind taste.
import { findModel } from "./models.js";
import { db, HttpError, type Member } from "./http.js";

interface AnswerRow {
  slot: string; model: string; maker: string; status: string; text: string | null;
  latency_ms: number | null; input_tokens: number | null; output_tokens: number | null; est_cost_usd: string | null;
}
interface RoundRow {
  id: string; task_type: string; prompt: string; created_at: string; team_id: string; author_id: string;
  visibility: "private" | "shared" | "daily"; day: string | null;
}
interface VoteRow { member_id: string; ranking: string[]; guesses: Record<string, string> | null; guess_right: number | null; guess_total: number | null }

export async function findVisibleRound(id: string, me: Member): Promise<RoundRow> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, "No such tasting.");
  const [round] = await db().sql<RoundRow>`
    SELECT id, task_type, prompt, created_at, team_id, author_id, visibility, day::text AS day
    FROM rounds WHERE id = ${id} AND (team_id = ${me.team_id} OR visibility <> 'private')`;
  if (!round) throw new HttpError(404, "No such tasting.");
  return round;
}

export async function loadRound(id: string, me: Member) {
  const round = await findVisibleRound(id, me);
  const answers = await db().sql<AnswerRow>`
    SELECT slot, model, maker, status, text, latency_ms, input_tokens, output_tokens, est_cost_usd
    FROM answers WHERE round_id = ${id} ORDER BY slot`;
  const votes = await db().sql<VoteRow>`
    SELECT member_id, ranking, guesses, guess_right, guess_total FROM votes WHERE round_id = ${id}`;
  const mine = votes.find((v) => v.member_id === me.id);
  const isMine = round.team_id === me.team_id;
  const owner = !isMine && round.visibility === "shared" ? votes.find((v) => v.member_id === round.author_id) : undefined;

  // Crowd stats per slot: average place (1 = best) and share who put it first.
  const places: Record<string, number[]> = {};
  const firsts: Record<string, number> = {};
  for (const v of votes) {
    v.ranking.forEach((s, i) => (places[s] ??= []).push(i + 1));
    if (v.ranking[0]) firsts[v.ranking[0]] = (firsts[v.ranking[0]] ?? 0) + 1;
  }

  return {
    round: {
      id: round.id, task_type: round.task_type, prompt: round.prompt, created_at: round.created_at,
      visibility: round.visibility, day: round.day, isMine,
    },
    votes: votes.length,
    myRanking: mine?.ranking ?? null,
    myGuess: mine?.guess_total ? { guesses: mine.guesses ?? {}, right: mine.guess_right ?? 0, total: mine.guess_total } : null,
    // A friend's challenge: show how the person who shared it ranked, once you've voted.
    challenger: mine && owner ? { ranking: owner.ranking, guessRight: owner.guess_right, guessTotal: owner.guess_total } : null,
    answers: answers.map((a) => {
      const base = { slot: a.slot, status: a.status, text: a.text };
      if (!mine) return base;
      const p = places[a.slot];
      return {
        ...base,
        model: findModel(a.model)?.label ?? a.model,
        maker: a.maker,
        latencyMs: a.latency_ms,
        inputTokens: a.input_tokens,
        outputTokens: a.output_tokens,
        estCostUsd: a.est_cost_usd == null ? null : Number(a.est_cost_usd),
        avgPlace: p ? p.reduce((x, y) => x + y, 0) / p.length : null,
        firstPct: votes.length ? Math.round((100 * (firsts[a.slot] ?? 0)) / votes.length) : null,
      };
    }),
  };
}
