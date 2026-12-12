// POST /api/rounds/:id/answers/:slot -> run one model for one slot.
// The browser calls this once per slot, in parallel, so each model gets its own
// function call and answers show up as each one finishes.
import type { Config, Context } from "@netlify/functions";
import { estimateCost, findModel } from "../../lib/models.js";
import { complete } from "../../lib/providers.js";
import { db, handle, HttpError, json, LIMITS, requireMember } from "../../lib/http.js";

interface Row { id: string; model: string; status: string; text: string | null; prompt: string }

export default (req: Request, context: Context) =>
  handle(async () => {
    if (req.method !== "POST") throw new HttpError(405, "Use POST.");
    const me = await requireMember(req);
    const { id, slot } = context.params as { id: string; slot: string };

    // Claim the slot. A run stuck for over 2 minutes can be claimed again.
    const claimed = await db().sql<Row>`
      UPDATE answers a SET status = 'running', started_at = now()
      FROM rounds r
      WHERE a.round_id = r.id AND r.id = ${id} AND r.team_id = ${me.team_id} AND a.slot = ${slot}
        AND (a.status = 'pending' OR (a.status = 'running' AND a.started_at < now() - interval '2 minutes'))
      RETURNING a.id, a.model, a.status, a.text, r.prompt`;
    const row = claimed[0];
    if (!row) {
      const [cur] = await db().sql<{ status: string; text: string | null }>`
        SELECT a.status, a.text FROM answers a JOIN rounds r ON r.id = a.round_id
        WHERE r.id = ${id} AND r.team_id = ${me.team_id} AND a.slot = ${slot}`;
      if (!cur) throw new HttpError(404, "No such tasting.");
      return json({ slot, status: cur.status, text: cur.text });
    }

    const spec = findModel(row.model);
    if (!spec) throw new HttpError(500, "This model is no longer in the lineup.");
    const t0 = Date.now();
    try {
      const out = await complete(spec, row.prompt, AbortSignal.timeout(LIMITS.modelCallTimeoutMs));
      const latency = Date.now() - t0;
      const cost = estimateCost(spec, out.inputTokens, out.outputTokens);
      const body = out.text.trim();
      const text = !body
        ? out.cutOff
          ? "(The model used its whole length limit on thinking and gave no answer.)"
          : "(The model returned an empty answer.)"
        : out.cutOff
          ? `${body}\n\n(Cut off at the length limit.)`
          : body;
      await db().sql`
        UPDATE answers SET status = 'done', text = ${text}, latency_ms = ${latency},
          input_tokens = ${out.inputTokens}, output_tokens = ${out.outputTokens},
          est_cost_usd = ${cost}, finished_at = now()
        WHERE id = ${row.id}`;
      return json({ slot, status: "done", text });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error(`model ${row.model} failed`, msg);
      await db().sql`
        UPDATE answers SET status = 'failed', error = ${msg.slice(0, 500)}, latency_ms = ${Date.now() - t0}, finished_at = now()
        WHERE id = ${row.id}`;
      return json({ slot, status: "failed", text: null });
    }
  });

export const config: Config = { path: "/api/rounds/:id/answers/:slot" };
