// Pick the model that answers a team's new prompt: the team's own winner,
// decided by its blind votes. No votes yet means the first model in the lineup.
import { LINEUP, type TaskType } from "./models.js";

export interface RatingRow { task_type: string; model: string; elo: number | string; games: number }

export type Basis = "task" | "team" | "default";
export interface Pick { model: string; basis: Basis; elo: number | null; games: number }

const inLineup = (id: string) => LINEUP.some((m) => m.id === id);

export function choosePick(ratings: RatingRow[], taskType: TaskType | string): Pick {
  // 1. The top-rated model for this kind of task, once it has played.
  const forTask = ratings
    .filter((r) => r.task_type === taskType && r.games > 0 && inLineup(r.model))
    .sort((a, b) => Number(b.elo) - Number(a.elo) || b.games - a.games);
  if (forTask[0]) return { model: forTask[0].model, basis: "task", elo: Math.round(Number(forTask[0].elo)), games: forTask[0].games };

  // 2. No votes on this kind of task yet: the team's best model across all tasks,
  //    by total Elo gained, weighted the same way the votes were.
  const total = new Map<string, { gain: number; games: number }>();
  for (const r of ratings) {
    if (r.games <= 0 || !inLineup(r.model)) continue;
    const t = total.get(r.model) ?? { gain: 0, games: 0 };
    t.gain += Number(r.elo) - 1000;
    t.games += r.games;
    total.set(r.model, t);
  }
  const best = [...total.entries()].sort((a, b) => b[1].gain - a[1].gain || b[1].games - a[1].games)[0];
  if (best) return { model: best[0], basis: "team", elo: null, games: best[1].games };

  // 3. A brand-new team.
  return { model: LINEUP[0]!.id, basis: "default", elo: null, games: 0 };
}
