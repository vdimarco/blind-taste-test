// GET /api/me -> the member and team for this browser's pass
import type { Config } from "@netlify/functions";
import { db, handle, json, requireMember } from "../../lib/http.js";

export default (req: Request) =>
  handle(async () => {
    const me = await requireMember(req);
    const [team] = await db().sql<{ id: string; name: string; join_code: string }>`
      SELECT id, name, join_code FROM teams WHERE id = ${me.team_id}`;
    const [g] = await db().sql<{ right: number; total: number; rounds: number }>`
      SELECT coalesce(sum(guess_right), 0)::int AS right, coalesce(sum(guess_total), 0)::int AS total,
        count(*)::int AS rounds
      FROM votes WHERE member_id = ${me.id}`;
    return json({
      member: { id: me.id, displayName: me.display_name },
      team: { id: team!.id, name: team!.name, joinCode: team!.join_code },
      stats: { tastings: g!.rounds, guessRight: g!.right, guessTotal: g!.total },
    });
  });

export const config: Config = { path: "/api/me" };
