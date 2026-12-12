// POST /api/rounds { taskType, prompt } -> start a tasting (slots only, no model names)
// GET  /api/rounds                      -> this team's recent tastings, newest first
import type { Config } from "@netlify/functions";
import { LINEUP, MAX_PROMPT_CHARS, SLOTS, TASK_TYPES, shuffled, type TaskType } from "../../lib/models.js";
import { body, db, handle, HttpError, json, LIMITS, requireMember } from "../../lib/http.js";

export default (req: Request) =>
  handle(async () => {
    const me = await requireMember(req);

    if (req.method === "GET") {
      const rows = await db().sql<{
        id: string; task_type: string; prompt: string; created_at: string; author: string;
        votes: number; done: number; settled: number; total: number; i_voted: boolean;
      }>`
        SELECT r.id, r.task_type, left(r.prompt, 160) AS prompt, r.created_at, m.display_name AS author,
          (SELECT count(*)::int FROM votes v WHERE v.round_id = r.id) AS votes,
          (SELECT count(*)::int FROM answers a WHERE a.round_id = r.id AND a.status = 'done') AS done,
          (SELECT count(*)::int FROM answers a WHERE a.round_id = r.id AND a.status IN ('done', 'failed')) AS settled,
          (SELECT count(*)::int FROM answers a WHERE a.round_id = r.id) AS total,
          EXISTS (SELECT 1 FROM votes v WHERE v.round_id = r.id AND v.member_id = ${me.id}) AS i_voted
        FROM rounds r JOIN members m ON m.id = r.author_id
        WHERE r.team_id = ${me.team_id}
        ORDER BY r.created_at DESC LIMIT 40`;
      return json({ rounds: rows });
    }

    if (req.method !== "POST") throw new HttpError(405, "Use GET or POST.");
    const b = await body<{ taskType?: string; prompt?: string }>(req);
    const taskType = b.taskType as TaskType;
    if (!TASK_TYPES.includes(taskType)) throw new HttpError(400, "Pick a task type.");
    const prompt = typeof b.prompt === "string" ? b.prompt.trim() : "";
    if (!prompt) throw new HttpError(400, "Write a prompt first.");
    if (prompt.length > MAX_PROMPT_CHARS) throw new HttpError(400, `Prompts can be ${MAX_PROMPT_CHARS} characters at most.`);

    const [team] = await db().sql<{ n: number }>`
      SELECT count(*)::int AS n FROM rounds WHERE team_id = ${me.team_id} AND created_at > now() - interval '1 day'`;
    if (team!.n >= LIMITS.roundsPerTeamPerDay)
      throw new HttpError(429, `Your team has run ${LIMITS.roundsPerTeamPerDay} tastings in the last 24 hours. Vote on those, then come back tomorrow.`);
    const [all] = await db().sql<{ n: number }>`
      SELECT count(*)::int AS n FROM rounds WHERE created_at > now() - interval '1 day'`;
    if (all!.n >= LIMITS.roundsPerDayTotal)
      throw new HttpError(429, "The tasting room is full for today. Please come back tomorrow.");

    const order = shuffled(LINEUP);
    const client = await db().pool.connect();
    try {
      await client.query("BEGIN");
      const r = await client.query(
        "INSERT INTO rounds (team_id, author_id, task_type, prompt) VALUES ($1, $2, $3, $4) RETURNING id",
        [me.team_id, me.id, taskType, prompt],
      );
      const roundId: string = r.rows[0].id;
      for (let i = 0; i < order.length; i++) {
        await client.query("INSERT INTO answers (round_id, slot, model, maker) VALUES ($1, $2, $3, $4)", [
          roundId, SLOTS[i], order[i]!.id, order[i]!.maker,
        ]);
      }
      await client.query("COMMIT");
      return json({ id: roundId, slots: SLOTS.slice(0, order.length) }, 201);
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  });

export const config: Config = { path: "/api/rounds" };
