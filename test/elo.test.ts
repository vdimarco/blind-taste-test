import { describe, expect, it } from "vitest";
import { applyRanking, expectedScore, START_ELO } from "../lib/elo.js";
import { shuffled, LINEUP, estimateCost } from "../lib/models.js";

describe("expectedScore", () => {
  it("is one half for equal ratings", () => expect(expectedScore(1000, 1000)).toBeCloseTo(0.5));
  it("favours the higher rating", () => expect(expectedScore(1200, 1000)).toBeGreaterThan(0.75));
});

describe("applyRanking", () => {
  it("starts new models at the start rating and keeps the total", () => {
    const out = applyRanking(["a", "b", "c", "d"], {});
    const total = Object.values(out).reduce((s, r) => s + r.elo, 0);
    expect(total).toBeCloseTo(4 * START_ELO, 1);
    expect(out.a!.elo).toBeGreaterThan(out.b!.elo);
    expect(out.b!.elo).toBeGreaterThan(out.c!.elo);
    expect(out.c!.elo).toBeGreaterThan(out.d!.elo);
  });
  it("counts games and wins", () => {
    const out = applyRanking(["a", "b", "c"], {});
    expect(out.a).toMatchObject({ games: 2, wins: 2 });
    expect(out.c).toMatchObject({ games: 2, wins: 0 });
  });
  it("moves an upset more than an expected result", () => {
    const cur = { fav: { elo: 1300, games: 10, wins: 9 }, dog: { elo: 900, games: 10, wins: 1 } };
    const upset = applyRanking(["dog", "fav"], cur);
    const expected = applyRanking(["fav", "dog"], cur);
    expect(upset.dog!.elo - 900).toBeGreaterThan(expected.fav!.elo - 1300);
  });
  it("does nothing with one answer", () => {
    expect(applyRanking(["a"], {}).a).toEqual({ elo: START_ELO, games: 0, wins: 0 });
  });
  it("does not change the input", () => {
    const cur = { a: { elo: 1000, games: 0, wins: 0 } };
    applyRanking(["a", "b"], cur);
    expect(cur.a.elo).toBe(1000);
  });
});

describe("models", () => {
  it("shuffles without losing anyone", () => {
    const out = shuffled(LINEUP, () => 0.3);
    expect(out.map((m) => m.id).sort()).toEqual(LINEUP.map((m) => m.id).sort());
  });
  it("estimates cost only when prices are known", () => {
    expect(estimateCost({ ...LINEUP[0]!, priceIn: null, priceOut: null }, 1000, 1000)).toBeNull();
    expect(estimateCost({ ...LINEUP[0]!, priceIn: 3, priceOut: 15 }, 1_000_000, 100_000)).toBeCloseTo(4.5);
  });
});
