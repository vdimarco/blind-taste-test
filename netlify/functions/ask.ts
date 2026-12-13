// POST /api/ask { taskType, prompt } -> your team's current pick for that kind
//   of task answers the prompt. The pick comes from the team's own blind votes.
// GET  /api/ask                      -> the team's recent asks, newest first
import type { Config } from "@netlify/functions";
import { estimateCost, findModel, MAX_PROMPT_CHARS, TASK_TYPES, type TaskType } from "../../lib/models.js";
import { complete } from "../../lib/providers.js";
import { answerText } from "../../lib/answer-text.js";
import { choosePick, type RatingRow } from "../../lib/router.js";
import { body, db, handle, HttpError, json, LIMITS, requireMember } from "../../lib/http.js";

interface AskRow {
  id: string; task_type: string; prompt: string; model: string; basis: string; status: string;
  text: string | null; latency_ms: number | null; input_tokens: number | null; output_tokens: number | null;
  est_cost_usd: string | null; created_at: string; author: string;
}

function view(r: AskRow, elo: number | null = null, games: number | null = null) {
  const spec = findModel(r.model);
  return {
    id: r.id, taskType: r.task_type, prompt: r.prompt, author: r.author, createdAt: r.created_at,
    model: spec?.label ?? r.model, maker: spec?.maker ?? "", basis: r.basis, elo, games,
    status: r.status, text: r.text, latencyMs: r.latency_ms,
    tokens: (r.input_tokens ?? 0) + (r.output_tokens ?? 0),
    estCostUsd: r.est_cost_usd == null ? null : Number(r.est_cost_usd),
  };
}

export default (req: Request) =>
  handle(async () => {
    const me = await requireMember(req);

    if (req.method === "GET") {
      const rows = await db().sql<AskRow>`
        SELECT a.id, a.task_type, a.prompt, a.model, a.basis, a.status, a.text, a.latency_ms, a.input_tokens,
          a.output_tokens, a.est_cost_usd, a.created_at, m.display_name AS author
        FROM asks a JOIN members m ON m.id = a.member_id
        WHERE a.team_id = ${me.team_id}
        ORDER BY a.created_at DESC LIMIT 10`;
      return json({ asks: rows.map((r) => view(r)) });
    }

    if (req.method !== "POST") throw new HttpError(405, "Use GET or POST.");
    const b = await body<{ taskType?: string; prompt?: string }>(req);
    const taskType = b.taskType as TaskType;
    if (!TASK_TYPES.includes(taskType)) throw new HttpError(400, "Pick a task type.");
    const prompt = typeof b.prompt === "string" ? b.prompt.trim() : "";
    if (!prompt) throw new HttpError(400, "Write a prompt first.");
    if (prompt.length > MAX_PROMPT_CHARS) throw new HttpError(400, `Prompts can be ${MAX_PROMPT_CHARS} characters at most.`);

    const [team] = await db().sql<{ n: number }>`
      SELECT count(*)::int AS n FROM asks WHERE team_id = ${me.team_id} AND created_at > now() - interval '1 day'`;
    if (team!.n >= LIMITS.asksPerTeamPerDay)
      throw new HttpError(429, `Your team has asked ${LIMITS.asksPerTeamPerDay} times in the last 24 hours. Please come back tomorrow.`);
    const [all] = await db().sql<{ n: number }>`
      SELECT count(*)::int AS n FROM asks WHERE created_at > now() - interval '1 day'`;
    if (all!.n >= LIMITS.asksPerDayTotal) throw new HttpError(429, "The kitchen is closed for today. Please come back tomorrow.");

    const ratings = await db().sql<RatingRow>`
      SELECT task_type, model, elo, games FROM ratings WHERE team_id = ${me.team_id}`;
    const pick = choosePick(ratings, taskType);
    const spec = findModel(pick.model)!;

    const t0 = Date.now();
    let status = "done", text: string | null = null, error: string | null = null;
    let inputTokens: number | null = null, outputTokens: number | null = null, cost: number | null = null;
    try {
      const out = await complete(spec, prompt, AbortSignal.timeout(LIMITS.modelCallTimeoutMs));
      text = answerText(out);
      inputTokens = out.inputTokens;
      outputTokens = out.outputTokens;
      cost = estimateCost(spec, out.inputTokens, out.outputTokens);
    } catch (e) {
      status = "failed";
      error = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      console.error(`ask with ${spec.id} failed`, error);
    }
    const latency = Date.now() - t0;
    const [row] = await db().sql<AskRow>`
      INSERT INTO asks (team_id, member_id, task_type, prompt, model, basis, status, text, error,
        latency_ms, input_tokens, output_tokens, est_cost_usd)
      VALUES (${me.team_id}, ${me.id}, ${taskType}, ${prompt}, ${spec.id}, ${pick.basis}, ${status}, ${text}, ${error},
        ${latency}, ${inputTokens}, ${outputTokens}, ${cost})
      RETURNING id, task_type, prompt, model, basis, status, text, latency_ms, input_tokens, output_tokens,
        est_cost_usd, created_at, ${me.display_name}::text AS author`;
    return json({ ask: view(row!, pick.elo, pick.games) }, 201);
  });

export const config: Config = { path: "/api/ask" };
