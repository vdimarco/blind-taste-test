// POST /api/rounds/:id/share -> let anyone with the link taste this round blind
import type { Config, Context } from "@netlify/functions";
import { db, handle, HttpError, json, requireMember } from "../../lib/http.js";

export default (req: Request, context: Context) =>
  handle(async () => {
    if (req.method !== "POST") throw new HttpError(405, "Use POST.");
    const me = await requireMember(req);
    const { id } = context.params as { id: string };
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, "No such tasting.");
    const rows = await db().sql<{ id: string; visibility: string }>`
      UPDATE rounds SET visibility = CASE WHEN visibility = 'private' THEN 'shared' ELSE visibility END
      WHERE id = ${id} AND (team_id = ${me.team_id} OR visibility <> 'private')
      RETURNING id, visibility`;
    if (!rows[0]) throw new HttpError(404, "No such tasting.");
    return json({ id: rows[0].id, visibility: rows[0].visibility });
  });

export const config: Config = { path: "/api/rounds/:id/share" };
