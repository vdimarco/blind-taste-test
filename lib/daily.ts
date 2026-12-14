// The daily blind taste: one prompt for everyone, poured once, tasted by all.
import { LINEUP, SLOTS, shuffled, type TaskType } from "./models.js";
import { db, hashToken, newToken } from "./http.js";

// Work prompts that show real differences between models. The list cycles by day.
export const DAILY_PROMPTS: { taskType: TaskType; prompt: string }[] = [
  { taskType: "email", prompt: "Write a two-line reply declining a vendor's renewal offer, warmly." },
  { taskType: "summary", prompt: "Summarize for a busy exec in 3 bullets: Q3 churn rose from 2.1% to 3.4%. Most cancellations cite the new seat-based pricing. Billing tickets doubled. Two enterprise accounts paused renewals pending a pricing review." },
  { taskType: "brainstorm", prompt: "Give 5 names for a coffee shop inside a public library. One line each, no explanations." },
  { taskType: "analysis", prompt: "We can hire one engineer or one salesperson this quarter. We have 6 engineers, 1 salesperson, a 3-month sales cycle and a 40-item backlog. Which first, and why? Under 100 words." },
  { taskType: "code", prompt: "Write a TypeScript function that returns the n-th business day after a given date, skipping weekends. Keep it short." },
  { taskType: "email", prompt: "Write a short note asking a busy senior colleague for 15 minutes of feedback on a draft, without sounding needy." },
  { taskType: "brainstorm", prompt: "Give 5 icebreaker questions for a remote team meeting that aren't cringe. One line each." },
  { taskType: "summary", prompt: "Explain what an API rate limit is to a new sales hire in two sentences." },
  { taskType: "analysis", prompt: "A landing page converts at 2.8%. A redesign tested at 3.1% on 900 visitors per variant. Ship it? Answer in under 80 words." },
  { taskType: "email", prompt: "Write a 3-sentence apology to a customer whose order shipped a week late, offering free shipping next time." },
  { taskType: "code", prompt: "Write a SQL query that finds customers who ordered in each of the last 3 months. Tables: orders(customer_id, created_at)." },
  { taskType: "brainstorm", prompt: "Give 5 ideas for a team end-of-year celebration under $30 per person. One line each." },
  { taskType: "analysis", prompt: "Should a 10-person startup move from Slack to email-first communication? Give one recommendation and the strongest reason, under 80 words." },
  { taskType: "summary", prompt: "Turn this into a one-line status update: the migration is 80% done, blocked on a vendor API key, ETA Friday if the key arrives Wednesday." },
];

export const todayUtc = () => new Date().toISOString().slice(0, 10);

export function promptForDay(day: string) {
  const n = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
  return DAILY_PROMPTS[((n % DAILY_PROMPTS.length) + DAILY_PROMPTS.length) % DAILY_PROMPTS.length]!;
}

// The daily rounds belong to one house account, made the first time it's needed.
async function houseMember(): Promise<{ teamId: string; memberId: string }> {
  await db().sql`
    INSERT INTO teams (name, join_code) VALUES ('Daily blind taste', 'DAILY0') ON CONFLICT (join_code) DO NOTHING`;
  const [t] = await db().sql<{ id: string }>`SELECT id FROM teams WHERE join_code = 'DAILY0'`;
  const [m] = await db().sql<{ id: string }>`SELECT id FROM members WHERE team_id = ${t!.id} LIMIT 1`;
  if (m) return { teamId: t!.id, memberId: m.id };
  const [created] = await db().sql<{ id: string }>`
    INSERT INTO members (team_id, display_name, token_hash) VALUES (${t!.id}, 'Blind Taste Test', ${hashToken(newToken())})
    RETURNING id`;
  return { teamId: t!.id, memberId: created!.id };
}

export async function getOrCreateDaily(day = todayUtc()): Promise<string> {
  const found = await db().sql<{ id: string }>`SELECT id FROM rounds WHERE day = ${day}`;
  if (found[0]) return found[0].id;
  const { teamId, memberId } = await houseMember();
  const p = promptForDay(day);
  const order = shuffled(LINEUP);
  const client = await db().pool.connect();
  try {
    await client.query("BEGIN");
    const r = await client.query(
      `INSERT INTO rounds (team_id, author_id, task_type, prompt, visibility, day)
       VALUES ($1, $2, $3, $4, 'daily', $5) ON CONFLICT (day) DO NOTHING RETURNING id`,
      [teamId, memberId, p.taskType, p.prompt, day],
    );
    if (r.rowCount === 0) {
      await client.query("ROLLBACK");
      const again = await db().sql<{ id: string }>`SELECT id FROM rounds WHERE day = ${day}`;
      return again[0]!.id;
    }
    const id: string = r.rows[0].id;
    for (let i = 0; i < order.length; i++)
      await client.query("INSERT INTO answers (round_id, slot, model, maker) VALUES ($1, $2, $3, $4)", [id, SLOTS[i], order[i]!.id, order[i]!.maker]);
    await client.query("COMMIT");
    return id;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
