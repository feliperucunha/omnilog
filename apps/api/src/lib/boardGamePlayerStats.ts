import type { BoardGameMatchPlayer } from "@geeklogs/shared";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";
import {
  boardGameMatchSessionKey,
  buildBoardGameMatchStatsWhere,
  matchCountsAsWinForUser,
  parseBoardGamePlayersJson,
  userTaggedInMatch,
} from "./statsCategoryMetrics.js";

export type BoardGameOpponentStat = {
  name: string;
  appUserId: string | null;
  plays: number;
  /** Plays where you won and they did not. */
  youWon: number;
  /** Plays where they won and you did not. */
  theyWon: number;
};

export type BoardGamePlayerStats = {
  plays: number;
  wins: number;
  winRate: number | null;
  hours: number;
  uniqueGames: number;
  /** Largest h such that h games were each played at least h times. */
  hIndex: number;
  opponents: BoardGameOpponentStat[];
};

export type BoardGamePlayerStatsSession = {
  externalId: string;
  durationHours: number;
  players: BoardGameMatchPlayer[];
};

export function boardGameHIndex(playsPerGame: readonly number[]): number {
  const sorted = [...playsPerGame].sort((a, b) => b - a);
  let h = 0;
  while (h < sorted.length && sorted[h]! >= h + 1) h += 1;
  return h;
}

function isSelfRow(p: BoardGameMatchPlayer, userId: string, username: string | null, players: BoardGameMatchPlayer[]): boolean {
  if (p.appUserId === userId) return true;
  if (p.appUserId || !username) return false;
  if (players.some((row) => row.appUserId === userId)) return false;
  return p.name.trim().toLowerCase() === username.trim().toLowerCase();
}

/** Aggregate deduplicated play sessions into totals and head-to-head records. */
export function aggregateBoardGamePlayerStats(
  sessions: readonly BoardGamePlayerStatsSession[],
  userId: string,
  username: string | null,
  opponentLimit = 8,
): BoardGamePlayerStats {
  let wins = 0;
  let hours = 0;
  const perGame = new Map<string, number>();
  const opponents = new Map<string, BoardGameOpponentStat>();

  for (const s of sessions) {
    hours += s.durationHours;
    perGame.set(s.externalId, (perGame.get(s.externalId) ?? 0) + 1);
    const userWon = matchCountsAsWinForUser(s.players, userId);
    if (userWon) wins += 1;
    for (const p of s.players) {
      if (isSelfRow(p, userId, username, s.players)) continue;
      const key = p.appUserId ? `u:${p.appUserId}` : `n:${p.name.trim().toLowerCase()}`;
      const row = opponents.get(key) ?? { name: p.name, appUserId: p.appUserId ?? null, plays: 0, youWon: 0, theyWon: 0 };
      row.plays += 1;
      if (userWon && !p.winner) row.youWon += 1;
      if (p.winner && !userWon) row.theyWon += 1;
      opponents.set(key, row);
    }
  }

  const plays = sessions.length;
  return {
    plays,
    wins,
    winRate: plays > 0 ? wins / plays : null,
    hours,
    uniqueGames: perGame.size,
    hIndex: boardGameHIndex([...perGame.values()]),
    opponents: [...opponents.values()]
      .sort((a, b) => b.plays - a.plays || a.name.localeCompare(b.name))
      .slice(0, opponentLimit),
  };
}

export async function boardGamePlayerStatsForUser(
  userId: string,
  playedAtWhere?: Prisma.BoardGameMatchWhereInput,
): Promise<BoardGamePlayerStats> {
  const [user, rows] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { username: true } }),
    prisma.boardGameMatch.findMany({
      where: buildBoardGameMatchStatsWhere(userId, { playedAtWhere }),
      select: {
        players: true,
        durationHours: true,
        createdAt: true,
        log: { select: { userId: true, externalId: true } },
      },
    }),
  ]);
  const seen = new Set<string>();
  const sessions: BoardGamePlayerStatsSession[] = [];
  for (const row of rows) {
    const players = parseBoardGamePlayersJson(row.players);
    if (row.log.userId !== userId && !userTaggedInMatch(players, userId)) continue;
    const key = boardGameMatchSessionKey(row);
    if (seen.has(key)) continue;
    seen.add(key);
    sessions.push({ externalId: row.log.externalId, durationHours: row.durationHours ?? 1, players });
  }
  return aggregateBoardGamePlayerStats(sessions, userId, user?.username ?? null);
}
