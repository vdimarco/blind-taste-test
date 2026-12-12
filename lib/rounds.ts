// Read one tasting for one member. Model names stay hidden until that member votes.
import { findModel } from "./models.js";
import { db, HttpError, type Member } from "./http.js";

interface AnswerRow {
  slot: string; model: string; maker: string; status: string; text: string | null;
  latency_ms: number | null; input_tokens: number | null; output_tokens: number | null; est_cost_usd: string | null;
}

export async function loadRound(id: string, me: Member) {
  const [round] = await db().sql<{ id: string; task_type: string; prompt: string; created_at: string; author: string }>`
    SELECT r.id, r.task_type, r.prompt, r.created_at, m.display_name AS author
    FROM rounds r JOIN members m ON m.id = r.author_id
    WHERE r.id = ${id} AND r.team_id = ${me.team_id}`;
  if (!round) throw new HttpError(404, "No such tasting.");

  const answers = await db().sql<AnswerRow>`
    SELECT slot, model, maker, status, text, latency_ms, input_tokens, output_tokens, est_cost_usd
    FROM answers WHERE round_id = ${id} ORDER BY slot`;
  const votes = await db().sql<{ member_id: string; ranking: string[]; name: string }>`
    SELECT v.member_id, v.ranking, m.display_name AS name
    FROM votes v JOIN members m ON m.id = v.member_id WHERE v.round_id = ${id}`;
  const mine = votes.find((v) => v.member_id === me.id);

  // Average place per slot across everyone who voted (1 = best).
  const places: Record<string, number[]> = {};
  for (const v of votes) v.ranking.forEach((s, i) => (places[s] ??= []).push(i + 1));

  return {
    round,
    voters: votes.map((v) => v.name),
    myRanking: mine?.ranking ?? null,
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
      };
    }),
  };
}
