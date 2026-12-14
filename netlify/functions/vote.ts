// POST /api/rounds/:id/vote { ranking: ["C", "A", "D", "B"] } -> record a blind vote,
// with optional guesses of who wrote each answer, update the taster's own Elo
// ratings for this task type, and return the reveal.
import type { Config, Context } from "@netlify/functions";
import { applyRanking, type Rating } from "../../lib/elo.js";
import { body, db, handle, HttpError, json, requireMember } from "../../lib/http.js";
import { findVisibleRound, loadRound } from "../../lib/rounds.js";
import { LINEUP } from "../../lib/models.js";

export default (req: Request, context: Context) =>
  handle(async () => {
    if (req.method !== "POST") throw new HttpError(405, "Use POST.");
    const me = await requireMember(req);
    const { id } = context.params as { id: string };
    const b = await body<{ ranking?: unknown; guesses?: unknown }>(req);
    const ranking = Array.isArray(b.ranking) ? b.ranking.map(String) : [];

    const round = await findVisibleRound(id, me);
    const done = await db().sql<{ slot: string; model: string; maker: string }>`
      SELECT slot, model, maker FROM answers WHERE round_id = ${id} AND status = 'done' ORDER BY slot`;
    const doneSlots = done.map((d) => d.slot).sort();
    if (done.length < 2) throw new HttpError(409, "Wait until at least two answers are in.");
    if (ranking.length !== new Set(ranking).size || [...ranking].sort().join() !== doneSlots.join())
      throw new HttpError(400, `Rank every answer once: ${doneSlots.join(", ")}.`);

    // Optional guesses of who wrote each answer: { A: "OpenAI", ... }. Only known makers count.
    const makers = new Set(LINEUP.map((m) => m.maker));
    const raw = b.guesses && typeof b.guesses === "object" ? (b.guesses as Record<string, unknown>) : {};
    const guesses: Record<string, string> = {};
    for (const d of done) if (typeof raw[d.slot] === "string" && makers.has(raw[d.slot] as string)) guesses[d.slot] = raw[d.slot] as string;
    const guessTotal = Object.keys(guesses).length;
    const guessRight = done.filter((d) => guesses[d.slot] === d.maker).length;

    const modelBySlot = Object.fromEntries(done.map((d) => [d.slot, d.model]));
    const models = ranking.map((s) => modelBySlot[s]!);

    const client = await db().pool.connect();
    try {
      await client.query("BEGIN");
      const ins = await client.query(
        `INSERT INTO votes (round_id, member_id, ranking, guesses, guess_right, guess_total)
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING RETURNING round_id`,
        [id, me.id, ranking, guessTotal ? JSON.stringify(guesses) : null, guessTotal ? guessRight : null, guessTotal || null],
      );
      if (ins.rowCount === 0) {
        await client.query("ROLLBACK");
        throw new HttpError(409, "You already voted on this tasting.");
      }
      // Make sure each model has a row, then lock them so two votes can't race.
      for (const m of models) {
        await client.query(
          "INSERT INTO ratings (team_id, task_type, model) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
          [me.team_id, round.task_type, m],
        );
      }
      const cur = await client.query(
        "SELECT model, elo, games, wins FROM ratings WHERE team_id = $1 AND task_type = $2 AND model = ANY($3) FOR UPDATE",
        [me.team_id, round.task_type, models],
      );
      const current: Record<string, Rating> = {};
      for (const r of cur.rows) current[r.model] = { elo: Number(r.elo), games: r.games, wins: r.wins };
      const next = applyRanking(models, current);
      for (const [model, r] of Object.entries(next)) {
        await client.query(
          "UPDATE ratings SET elo = $4, games = $5, wins = $6 WHERE team_id = $1 AND task_type = $2 AND model = $3",
          [me.team_id, round.task_type, model, r.elo, r.games, r.wins],
        );
      }
      await client.query("COMMIT");
    } catch (e) {
      if (!(e instanceof HttpError)) await client.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      client.release();
    }
    return json(await loadRound(id, me));
  });

export const config: Config = { path: "/api/rounds/:id/vote" };
