// GET /api/me -> the member and team for this browser's pass
import type { Config } from "@netlify/functions";
import { db, handle, json, requireMember } from "../../lib/http.js";

export default (req: Request) =>
  handle(async () => {
    const me = await requireMember(req);
    const [team] = await db().sql<{ id: string; name: string; join_code: string }>`
      SELECT id, name, join_code FROM teams WHERE id = ${me.team_id}`;
    return json({
      member: { id: me.id, displayName: me.display_name },
      team: { id: team!.id, name: team!.name, joinCode: team!.join_code },
    });
  });

export const config: Config = { path: "/api/me" };
