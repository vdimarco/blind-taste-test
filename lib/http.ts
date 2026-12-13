// Small helpers shared by the functions: JSON responses, member auth, limits.
import { getDatabase } from "@netlify/database";
import { createHash, randomBytes } from "node:crypto";

let _db: ReturnType<typeof getDatabase> | undefined;
// One client per function instance, reused across calls.
export const db = () => (_db ??= getDatabase());

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: "Something went wrong." }, 500);
  }
}

export async function body<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, "The request body must be JSON.");
  }
}

export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
export const newToken = () => randomBytes(24).toString("base64url");

// Join codes avoid look-alike letters (0/O, 1/I/L).
export function newJoinCode(): string {
  const abc = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(6);
  return Array.from(bytes, (b) => abc[b % abc.length]).join("");
}

export interface Member {
  id: string;
  team_id: string;
  display_name: string;
}

export async function requireMember(req: Request): Promise<Member> {
  const token = req.headers.get("x-member-token");
  if (!token) throw new HttpError(401, "Join a team first.");
  const rows = await db().sql<Member>`
    SELECT id, team_id, display_name FROM members WHERE token_hash = ${hashToken(token)}`;
  const m = rows[0];
  if (!m) throw new HttpError(401, "This browser's team pass is no longer valid. Join again.");
  return m;
}

// Caps that keep judges' and visitors' use inside the team's Netlify credits.
export const LIMITS = {
  roundsPerTeamPerDay: Number(process.env.ROUNDS_PER_TEAM_PER_DAY ?? 12),
  roundsPerDayTotal: Number(process.env.ROUNDS_PER_DAY_TOTAL ?? 150),
  asksPerTeamPerDay: Number(process.env.ASKS_PER_TEAM_PER_DAY ?? 40),
  asksPerDayTotal: Number(process.env.ASKS_PER_DAY_TOTAL ?? 400),
  // Netlify stops a function at 60 s.
  modelCallTimeoutMs: Number(process.env.MODEL_CALL_TIMEOUT_MS ?? 45000),
};
