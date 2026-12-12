// Turn one voter's ranking into Elo updates.
// A ranking of n answers is read as every pair (i, j) with i ranked above j:
// i beats j. All updates use the ratings from before this vote, so the order
// of pairs does not matter. K is split across the n - 1 games each model
// plays, so one vote moves a rating about as much as one head-to-head game.

export const START_ELO = 1000;
export const K = 32;

export interface Rating {
  elo: number;
  games: number;
  wins: number;
}

export function expectedScore(a: number, b: number): number {
  return 1 / (1 + 10 ** ((b - a) / 400));
}

export function applyRanking(
  ranking: string[],
  current: Record<string, Rating | undefined>,
): Record<string, Rating> {
  const n = ranking.length;
  const before: Record<string, Rating> = {};
  for (const m of ranking) before[m] = current[m] ?? { elo: START_ELO, games: 0, wins: 0 };
  const after: Record<string, Rating> = {};
  for (const m of ranking) after[m] = { ...before[m]! };
  if (n < 2) return after;

  const k = K / (n - 1);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const w = ranking[i]!;
      const l = ranking[j]!;
      const ew = expectedScore(before[w]!.elo, before[l]!.elo);
      after[w]!.elo += k * (1 - ew);
      after[l]!.elo -= k * (1 - ew);
      after[w]!.games += 1;
      after[l]!.games += 1;
      after[w]!.wins += 1;
    }
  }
  for (const m of ranking) after[m]!.elo = Math.round(after[m]!.elo * 100) / 100;
  return after;
}
