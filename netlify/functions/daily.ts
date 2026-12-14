// GET /api/daily -> today's daily blind taste: one prompt for everyone, poured once
import type { Config } from "@netlify/functions";
import { handle, json, requireMember } from "../../lib/http.js";
import { getOrCreateDaily, todayUtc } from "../../lib/daily.js";

export default (req: Request) =>
  handle(async () => {
    await requireMember(req);
    const day = todayUtc();
    return json({ id: await getOrCreateDaily(day), day });
  });

export const config: Config = { path: "/api/daily" };
