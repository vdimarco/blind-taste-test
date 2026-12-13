import { describe, expect, it } from "vitest";
import { choosePick } from "../lib/router.js";

const row = (task_type: string, model: string, elo: number, games: number) => ({ task_type, model, elo, games });

describe("choosePick", () => {
  it("uses the default model for a team with no votes", () => {
    expect(choosePick([], "email")).toEqual({ model: "claude-sonnet-5-5", basis: "default", elo: null, games: 0 });
  });

  it("picks the top-rated model for the task", () => {
    const p = choosePick(
      [row("email", "gpt-6.1-sol", 1030, 6), row("email", "claude-sonnet-5-5", 990, 6), row("code", "claude-sonnet-5-5", 1100, 9)],
      "email",
    );
    expect(p).toEqual({ model: "gpt-6.1-sol", basis: "task", elo: 1030, games: 6 });
  });

  it("falls back to the best model overall when the task has no votes", () => {
    const p = choosePick(
      [row("email", "gpt-6.1-sol", 1010, 3), row("code", "claude-sonnet-5-5", 1040, 3), row("code", "gpt-6.1-sol", 960, 3)],
      "summary",
    );
    expect(p.model).toBe("claude-sonnet-5-5");
    expect(p.basis).toBe("team");
  });

  it("ignores rows with no games and models no longer in the lineup", () => {
    const p = choosePick([row("email", "retired-model", 1200, 5), row("email", "gemini-3.8-flash", 1300, 0)], "email");
    expect(p.basis).toBe("default");
  });

  it("reads Elo given as a string, as Postgres numerics arrive", () => {
    const p = choosePick([row("email", "gpt-6.1-sol", "1005.50" as unknown as number, 3), row("email", "qwen/qwen4-35b-a3b", "995.10" as unknown as number, 3)], "email");
    expect(p).toMatchObject({ model: "gpt-6.1-sol", elo: 1006 });
  });
});
