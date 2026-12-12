// POST /api/teams  { name, displayName }  -> create a team and its first member
// POST /api/join   { joinCode, displayName } -> join a team
import type { Config } from "@netlify/functions";
import { body, db, handle, hashToken, HttpError, json, newJoinCode, newToken } from "../../lib/http.js";

function clean(s: unknown, max: number, what: string): string {
  const v = typeof s === "string" ? s.trim() : "";
  if (!v) throw new HttpError(400, `Please give a ${what}.`);
  if (v.length > max) throw new HttpError(400, `The ${what} can be ${max} characters at most.`);
  return v;
}

async function addMember(teamId: string, displayName: string) {
  const token = newToken();
  const [m] = await db().sql<{ id: string }>`
    INSERT INTO members (team_id, display_name, token_hash)
    VALUES (${teamId}, ${displayName}, ${hashToken(token)}) RETURNING id`;
  return { id: m!.id, token };
}

export default (req: Request) =>
  handle(async () => {
    if (req.method !== "POST") throw new HttpError(405, "Use POST.");
    const path = new URL(req.url).pathname;

    if (path.endsWith("/teams")) {
      const b = await body<{ name?: string; displayName?: string }>(req);
      const name = clean(b.name, 60, "team name");
      const displayName = clean(b.displayName, 40, "display name");
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = newJoinCode();
        const rows = await db().sql<{ id: string }>`
          INSERT INTO teams (name, join_code) VALUES (${name}, ${code})
          ON CONFLICT (join_code) DO NOTHING RETURNING id`;
        if (rows[0]) {
          const m = await addMember(rows[0].id, displayName);
          return json({ team: { id: rows[0].id, name, joinCode: code }, member: { id: m.id, displayName }, token: m.token }, 201);
        }
      }
      throw new HttpError(500, "Could not make a join code. Try again.");
    }

    const b = await body<{ joinCode?: string; displayName?: string }>(req);
    const code = clean(b.joinCode, 12, "join code").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const displayName = clean(b.displayName, 40, "display name");
    const [team] = await db().sql<{ id: string; name: string }>`SELECT id, name FROM teams WHERE join_code = ${code}`;
    if (!team) throw new HttpError(404, "No team has that join code.");
    const m = await addMember(team.id, displayName);
    return json({ team: { id: team.id, name: team.name, joinCode: code }, member: { id: m.id, displayName }, token: m.token }, 201);
  });

export const config: Config = { path: ["/api/teams", "/api/join"] };
