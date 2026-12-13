const TOKEN_KEY = "btt.token";

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t: string) => localStorage.setItem(TOKEN_KEY, t);
export const clearToken = () => localStorage.removeItem(TOKEN_KEY);

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers["x-member-token"] = token;
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(path, {
    method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) clearToken();
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status}).`);
  return data as T;
}

export interface Team { id: string; name: string; joinCode: string }
export interface MeResp { member: { id: string; displayName: string }; team: Team }
export interface RoundSummary {
  id: string; task_type: string; prompt: string; created_at: string; author: string;
  votes: number; done: number; settled: number; total: number; i_voted: boolean;
}
export interface Answer {
  slot: string; status: string; text: string | null;
  model?: string; maker?: string; latencyMs?: number | null; inputTokens?: number | null;
  outputTokens?: number | null; estCostUsd?: number | null; avgPlace?: number | null;
}
export interface RoundResp {
  round: { id: string; task_type: string; prompt: string; created_at: string; author: string };
  voters: string[];
  myRanking: string[] | null;
  answers: Answer[];
}
export interface BoardRow {
  model: string; maker: string; elo: number; games: number; winRate: number | null;
  avgMs: number | null; avgCostUsd: number | null;
}
export interface BoardResp {
  boards: { taskType: string; rows: BoardRow[]; bestValue: string | null; pick: { model: string; basis: string } }[];
}
export interface Ask {
  id: string; taskType: string; prompt: string; author: string; createdAt: string;
  model: string; maker: string; basis: "task" | "team" | "default"; elo: number | null; games: number | null;
  status: string; text: string | null; latencyMs: number | null; tokens: number; estCostUsd: number | null;
}
