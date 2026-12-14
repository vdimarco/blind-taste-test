// GET /api/board -> the team's leaderboard for each task type, with speed and cost
import type { Config } from "@netlify/functions";
import { findModel, TASK_TYPES } from "../../lib/models.js";
import { db, handle, json, requireMember } from "../../lib/http.js";
import { choosePick } from "../../lib/router.js";

export default (req: Request) =>
  handle(async () => {
    const me = await requireMember(req);

    // Everyone's blind votes combined: each taster's games and wins, summed.
    if (new URL(req.url).searchParams.get("scope") === "crowd") {
      const rows = await db().sql<{ task_type: string; model: string; games: number; wins: number; tasters: number }>`
        SELECT task_type, model, sum(games)::int AS games, sum(wins)::int AS wins, count(DISTINCT team_id)::int AS tasters
        FROM ratings WHERE games > 0 GROUP BY task_type, model`;
      const shape = (list: typeof rows) =>
        list
          .map((r) => ({
            model: findModel(r.model)?.label ?? r.model,
            maker: findModel(r.model)?.maker ?? "",
            games: r.games,
            winRate: r.games ? r.wins / r.games : 0,
            tasters: r.tasters,
          }))
          .sort((a, b) => b.winRate - a.winRate || b.games - a.games);
      const overall = new Map<string, { task_type: string; model: string; games: number; wins: number; tasters: number }>();
      for (const r of rows) {
        const o = overall.get(r.model) ?? { task_type: "all", model: r.model, games: 0, wins: 0, tasters: 0 };
        o.games += r.games; o.wins += r.wins; o.tasters = Math.max(o.tasters, r.tasters);
        overall.set(r.model, o);
      }
      const [t] = await db().sql<{ n: number }>`SELECT count(DISTINCT member_id)::int AS n FROM votes`;
      return json({
        tasters: t!.n,
        overall: shape([...overall.values()]),
        boards: TASK_TYPES.map((tt) => ({ taskType: tt, rows: shape(rows.filter((r) => r.task_type === tt)) })),
      });
    }
    const ratings = await db().sql<{ task_type: string; model: string; elo: string; games: number; wins: number }>`
      SELECT task_type, model, elo, games, wins FROM ratings WHERE team_id = ${me.team_id}`;
    const stats = await db().sql<{ task_type: string; model: string; n: number; avg_ms: string | null; avg_cost: string | null }>`
      SELECT r.task_type, a.model, count(*)::int AS n, avg(a.latency_ms) AS avg_ms, avg(a.est_cost_usd) AS avg_cost
      FROM answers a JOIN rounds r ON r.id = a.round_id
      WHERE r.team_id = ${me.team_id} AND a.status = 'done'
      GROUP BY r.task_type, a.model`;
    const key = (t: string, m: string) => `${t}|${m}`;
    const statMap = new Map(stats.map((s) => [key(s.task_type, s.model), s]));

    const boards = TASK_TYPES.map((t) => {
      const rows = ratings
        .filter((r) => r.task_type === t)
        .map((r) => {
          const s = statMap.get(key(t, r.model));
          return {
            model: findModel(r.model)?.label ?? r.model,
            maker: findModel(r.model)?.maker ?? "",
            elo: Math.round(Number(r.elo)),
            games: r.games,
            winRate: r.games ? r.wins / r.games : null,
            avgMs: s?.avg_ms == null ? null : Math.round(Number(s.avg_ms)),
            avgCostUsd: s?.avg_cost == null ? null : Number(s.avg_cost),
          };
        })
        .sort((a, b) => b.elo - a.elo);
      // Best value: the highest-rated model among the cheaper half, when costs are known.
      const priced = rows.filter((r) => r.avgCostUsd != null);
      let bestValue: string | null = null;
      if (priced.length >= 2) {
        const median = [...priced].map((r) => r.avgCostUsd!).sort((a, b) => a - b)[Math.floor((priced.length - 1) / 2)]!;
        bestValue = priced.filter((r) => r.avgCostUsd! <= median).sort((a, b) => b.elo - a.elo)[0]?.model ?? null;
      }
      const p = choosePick(ratings, t);
      const pick = { model: findModel(p.model)?.label ?? p.model, basis: p.basis };
      return { taskType: t, rows, bestValue, pick };
    });
    return json({ boards });
  });

export const config: Config = { path: "/api/board" };
