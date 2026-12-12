// GET /api/rounds/:id -> one tasting; the reveal is included once you have voted
import type { Config, Context } from "@netlify/functions";
import { handle, json, requireMember } from "../../lib/http.js";
import { loadRound } from "../../lib/rounds.js";

export default (req: Request, context: Context) =>
  handle(async () => {
    const me = await requireMember(req);
    return json(await loadRound((context.params as { id: string }).id, me));
  });

export const config: Config = { path: "/api/rounds/:id" };
