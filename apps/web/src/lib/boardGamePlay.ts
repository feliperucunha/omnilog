import {
  BOARD_GAME_SESSION_DURATION_HOURS,
  type BoardGameMatch,
  type BoardGameMatchPlayer,
  type BoardGameSessionDurationHours,
} from "@geeklogs/shared";

export type PlayIdentity = { name: string; appUserId?: string | null };

const MIN_DURATION = BOARD_GAME_SESSION_DURATION_HOURS[0];
const MAX_DURATION = BOARD_GAME_SESSION_DURATION_HOURS[BOARD_GAME_SESSION_DURATION_HOURS.length - 1];

/** Elapsed live-play time snapped to the nearest allowed session duration (30 min steps, 0.5–6 h). */
export function snapElapsedToSessionDuration(elapsedMs: number): BoardGameSessionDurationHours {
  const hours = Math.max(0, elapsedMs) / 3_600_000;
  const snapped = Math.round(hours * 2) / 2;
  return Math.min(MAX_DURATION, Math.max(MIN_DURATION, snapped)) as BoardGameSessionDurationHours;
}

export function formatElapsed(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Parses a score cell; accepts quick sums like "12+7-3" and decimal commas. */
export function parseScore(raw: string): number | null {
  const compact = raw.replace(/\s+/g, "").replace(/,/g, ".");
  if (compact === "") return null;
  if (!/^[+-]?\d*\.?\d+([+-]\d*\.?\d+)*$/.test(compact)) return null;
  const terms = compact.match(/[+-]?\d*\.?\d+/g) ?? [];
  const total = terms.reduce((sum, term) => sum + Number(term), 0);
  return Number.isFinite(total) ? total : null;
}

/** Sum of the round cells that hold a number; null when no round has a value yet. */
export function roundsTotal(rounds: readonly string[]): number | null {
  let total: number | null = null;
  for (const cell of rounds) {
    const n = parseScore(cell);
    if (n == null) continue;
    total = (total ?? 0) + n;
  }
  return total;
}

/**
 * Indexes of the players holding the best score (ties share the win).
 * Empty when nobody has a score yet.
 */
export function autoWinnerIndexes(scores: ReadonlyArray<number | null>, lowestWins: boolean): number[] {
  let best: number | null = null;
  for (const s of scores) {
    if (s == null) continue;
    if (best == null || (lowestWins ? s < best : s > best)) best = s;
  }
  if (best == null) return [];
  const out: number[] = [];
  scores.forEach((s, i) => {
    if (s === best) out.push(i);
  });
  return out;
}

export function playerKey(p: PlayIdentity): string {
  const id = p.appUserId?.trim();
  if (id) return `u:${id}`;
  return `n:${p.name.trim().toLowerCase()}`;
}

/** True when the row is the signed-in user (by linked id, or by username on older name-only rows). */
export function isSelfPlayer(p: PlayIdentity, selfId: string | undefined, selfName: string | undefined): boolean {
  if (selfId && p.appUserId === selfId) return true;
  if (p.appUserId) return false;
  const name = selfName?.trim().toLowerCase();
  return Boolean(name) && p.name.trim().toLowerCase() === name;
}

export type GamePlayerStanding = {
  key: string;
  name: string;
  appUserId: string | null;
  isSelf: boolean;
  plays: number;
  wins: number;
};

export type GamePlayStats = {
  plays: number;
  selfPlays: number;
  selfWins: number;
  selfBestScore: number | null;
  selfAverageScore: number | null;
  totalHours: number;
  lastPlayedAt: string | null;
  standings: GamePlayerStanding[];
};

/** Aggregate one game's play history for the Item page summary and standings. */
export function computeGamePlayStats(
  matches: readonly BoardGameMatch[],
  selfId: string | undefined,
  selfName: string | undefined,
): GamePlayStats {
  const standings = new Map<string, GamePlayerStanding>();
  let selfPlays = 0;
  let selfWins = 0;
  let selfBestScore: number | null = null;
  let selfScoreSum = 0;
  let selfScoreCount = 0;
  let totalHours = 0;
  let lastPlayedAt: string | null = null;

  for (const m of matches) {
    totalHours += m.durationHours ?? 0;
    if (!lastPlayedAt || Date.parse(m.playedAt) > Date.parse(lastPlayedAt)) lastPlayedAt = m.playedAt;
    for (const p of m.players) {
      const self = isSelfPlayer(p, selfId, selfName);
      const key = self ? "self" : playerKey(p);
      const row = standings.get(key) ?? {
        key,
        name: p.name,
        appUserId: p.appUserId ?? null,
        isSelf: self,
        plays: 0,
        wins: 0,
      };
      row.plays += 1;
      if (p.winner) row.wins += 1;
      standings.set(key, row);
      if (self) {
        selfPlays += 1;
        if (p.winner) selfWins += 1;
        if (p.score != null) {
          selfScoreSum += p.score;
          selfScoreCount += 1;
          if (selfBestScore == null || p.score > selfBestScore) selfBestScore = p.score;
        }
      }
    }
  }

  return {
    plays: matches.length,
    selfPlays,
    selfWins,
    selfBestScore,
    selfAverageScore: selfScoreCount > 0 ? selfScoreSum / selfScoreCount : null,
    totalHours,
    lastPlayedAt,
    standings: [...standings.values()].sort((a, b) => b.wins - a.wins || b.plays - a.plays || a.name.localeCompare(b.name)),
  };
}

const LAST_GROUP_KEY = "geeklogs.boardGames.lastGroup";

export function readLastPlayGroup(): PlayIdentity[] {
  try {
    const raw = localStorage.getItem(LAST_GROUP_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((p): p is PlayIdentity => p != null && typeof p === "object" && typeof (p as PlayIdentity).name === "string")
      .map((p) => ({ name: p.name, appUserId: p.appUserId ?? null }))
      .filter((p) => p.name.trim().length > 0);
  } catch {
    return [];
  }
}

export function writeLastPlayGroup(players: readonly BoardGameMatchPlayer[]): void {
  try {
    localStorage.setItem(
      LAST_GROUP_KEY,
      JSON.stringify(players.map((p) => ({ name: p.name, appUserId: p.appUserId ?? null }))),
    );
  } catch {
    /* storage full or unavailable */
  }
}

export type PlayDraftPlayer = PlayIdentity & { score: string; rounds: string[]; winner: boolean };

export type PlayDraft = {
  playedDate: string;
  durationHours: BoardGameSessionDurationHours;
  players: PlayDraftPlayer[];
  notes: string;
  expansionIds: string[];
  roundsMode: boolean;
  roundCount: number;
  lowestWins: boolean;
  manualWinners: boolean;
  liveStartedAt: number | null;
};

function draftKey(logId: string): string {
  return `geeklogs.boardGames.playDraft.${logId}`;
}

export function readPlayDraft(logId: string | null): PlayDraft | null {
  if (!logId) return null;
  try {
    const raw = localStorage.getItem(draftKey(logId));
    if (!raw) return null;
    const d = JSON.parse(raw) as PlayDraft;
    if (!d || !Array.isArray(d.players)) return null;
    return d;
  } catch {
    return null;
  }
}

export function writePlayDraft(logId: string | null, draft: PlayDraft): void {
  if (!logId) return;
  try {
    localStorage.setItem(draftKey(logId), JSON.stringify(draft));
  } catch {
    /* storage full or unavailable */
  }
}

export function clearPlayDraft(logId: string | null): void {
  if (!logId) return;
  try {
    localStorage.removeItem(draftKey(logId));
  } catch {
    /* storage unavailable */
  }
}

export function hasLivePlayDraft(logId: string): boolean {
  return readPlayDraft(logId)?.liveStartedAt != null;
}
