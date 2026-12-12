import { useCallback, useEffect, useMemo, useState } from "react";
import type { BoardGameMatch, BoardGameMatchExpansion, Log } from "@geeklogs/shared";
import {
  BOARD_GAME_SESSION_DURATION_HOURS,
  DEFAULT_BOARD_GAME_SESSION_DURATION_HOURS,
  boardGameScoreTrend,
  priorRecordedScoreForPlayerInSessions,
  type BoardGameSessionDurationHours,
} from "@geeklogs/shared";
import { AnimatePresence, motion } from "framer-motion";
import {
  Calendar,
  ChevronDown,
  Clock,
  Crown,
  Dice5,
  Layers,
  Loader2,
  Minus,
  Play,
  Plus,
  RotateCcw,
  Share2,
  Sparkles,
  Square,
  Trash2,
  Trophy,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Logo } from "@/components/Logo";
import { BoardGameScoreWithTrend } from "@/components/BoardGameScoreWithTrend";
import { MatchPlayerNameField, PlayerAvatar, avatarColorsForPlayers } from "@/components/BoardGamePlayerBits";
import { apiFetch, invalidateLogsAndItemsCache } from "@/lib/api";
import { useLocale, type TFunction } from "@/contexts/LocaleContext";
import { useMe } from "@/contexts/MeContext";
import { showErrorToast } from "@/lib/errorToast";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { boardGameSessionDurationLabel } from "@/lib/boardGameSessionDuration";
import { useBoardGameMatchComplete } from "@/contexts/BoardGameMatchCompleteContext";
import { boardGameMatchCompleteStateFromSave } from "@/lib/boardGameMatchComplete";
import { triggerImpact } from "@/lib/capacitorHaptics";
import {
  autoWinnerIndexes,
  clearPlayDraft,
  computeGamePlayStats,
  formatElapsed,
  parseScore,
  playerKey,
  readLastPlayGroup,
  readPlayDraft,
  roundsTotal,
  snapElapsedToSessionDuration,
  writeLastPlayGroup,
  writePlayDraft,
  type PlayDraft,
  type PlayDraftPlayer,
  type PlayIdentity,
} from "@/lib/boardGamePlay";

type MeUser = NonNullable<ReturnType<typeof useMe>["me"]>["user"];

/** Log fields the share card needs when sharing a past play. */
export type BoardGameShareContext = {
  title: string;
  image: string | null;
  grade: number | null;
  matchesPlayed: number | null;
};

const MAX_PLAYERS = 16;
const MAX_RECENT_CHIPS = 10;

function selfIdentity(meUser: MeUser | undefined): PlayIdentity {
  return { name: meUser?.username?.trim() || meUser?.email?.trim() || "", appUserId: meUser?.id ?? null };
}

function emptyPlayer(identity: PlayIdentity = { name: "", appUserId: null }, roundCount = 1): PlayDraftPlayer {
  return { ...identity, score: "", rounds: Array.from({ length: roundCount }, () => ""), winner: false };
}

function todayDateInput(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function dateInputToIso(yyyyMmDd: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(yyyyMmDd.trim());
  if (!m) return null;
  const y = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  const d = parseInt(m[3], 10);
  const dt = new Date(y, mo - 1, d, 12, 0, 0, 0);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return dt.toISOString();
}

function defaultDraft(meUser: MeUser | undefined, lineup?: readonly PlayIdentity[]): PlayDraft {
  const self = selfIdentity(meUser);
  const others = (lineup ?? []).filter((p) => p.name.trim() && playerKey(p) !== playerKey(self));
  return {
    playedDate: todayDateInput(),
    durationHours: DEFAULT_BOARD_GAME_SESSION_DURATION_HOURS,
    players:
      others.length > 0
        ? [emptyPlayer(self), ...others.slice(0, MAX_PLAYERS - 1).map((p) => emptyPlayer(p))]
        : [emptyPlayer(self), emptyPlayer()],
    notes: "",
    expansionIds: [],
    roundsMode: false,
    roundCount: 3,
    lowestWins: false,
    manualWinners: false,
    liveStartedAt: null,
  };
}

function sortChronologicalAsc(list: BoardGameMatch[]): BoardGameMatch[] {
  return [...list].sort((a, b) => {
    const ta = Date.parse(a.playedAt);
    const tb = Date.parse(b.playedAt);
    if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta - tb;
    const ca = Date.parse(a.createdAt);
    const cb = Date.parse(b.createdAt);
    if (Number.isFinite(ca) && Number.isFinite(cb) && ca !== cb) return ca - cb;
    return a.id.localeCompare(b.id);
  });
}

function formatHours(hours: number, t: TFunction): string {
  const h = Math.floor(hours);
  const m = Math.round((hours - h) * 60);
  if (h > 0 && m > 0) return t("boardGameMatches.hoursMinutes", { h: String(h), m: String(m) });
  if (h > 0) return t("boardGameMatches.hoursOnly", { h: String(h) });
  return t("boardGameMatches.minutesOnly", { m: String(m) });
}

function formatScoreNumber(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

const chipClass =
  "relative inline-flex h-10 shrink-0 items-center gap-2 rounded-full border border-[var(--color-surface-border)] bg-[var(--color-dark)] px-3.5 text-sm font-medium text-[var(--color-lightest)] transition-colors hover:bg-[var(--color-mid)]/20";

/** Scrollable sheet/inline form to log one play: players, scores, winner, time. */
function BoardGamePlayForm({
  logId,
  onEnsureLog,
  onLogUpdated,
  onMatchCreated,
  onCancel,
  initialLineup,
}: {
  logId: string | null;
  onEnsureLog?: () => Promise<string>;
  onLogUpdated: (log: Log) => void;
  onMatchCreated: (match: BoardGameMatch, log: Log) => void;
  onCancel?: () => void;
  /** Players to start with (e.g. a rematch); ignored when a saved draft is restored. */
  initialLineup?: readonly PlayIdentity[];
}) {
  const { t, locale } = useLocale();
  const { me } = useMe();
  const meUser = me?.user;
  const { showBoardGameMatchComplete } = useBoardGameMatchComplete();

  const [restored] = useState(() => readPlayDraft(logId));
  const [draft, setDraft] = useState<PlayDraft>(() => restored ?? defaultDraft(meUser, initialLineup));
  const [dirty, setDirty] = useState(() => restored == null && Boolean(initialLineup?.length));
  const [showRestoredNote, setShowRestoredNote] = useState(restored != null);
  const [detailsOpen, setDetailsOpen] = useState(
    () => Boolean(restored && (restored.notes.trim() || restored.expansionIds.length > 0)),
  );
  const [savingAction, setSavingAction] = useState<"save" | "share" | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [availableExpansions, setAvailableExpansions] = useState<BoardGameMatchExpansion[]>([]);
  const [recentOpponents, setRecentOpponents] = useState<PlayIdentity[]>([]);
  const [lastGroup] = useState<PlayIdentity[]>(() => readLastPlayGroup());

  const update = useCallback((fn: (d: PlayDraft) => PlayDraft) => {
    setDirty(true);
    setDraft(fn);
  }, []);

  useEffect(() => {
    if (!meUser?.id) return;
    setDraft((prev) => {
      const first = prev.players[0];
      if (!first || first.name.trim() || first.appUserId) return prev;
      return { ...prev, players: [{ ...first, ...selfIdentity(meUser) }, ...prev.players.slice(1)] };
    });
  }, [meUser]);

  useEffect(() => {
    if (dirty) writePlayDraft(logId, draft);
  }, [dirty, draft, logId]);

  useEffect(() => {
    if (draft.liveStartedAt == null) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [draft.liveStartedAt]);

  useEffect(() => {
    let active = true;
    apiFetch<{ data: { id: string; label: string }[] }>("/me/board-game-custom-opponents")
      .then((res) => {
        if (active) setRecentOpponents((res.data ?? []).map((o) => ({ name: o.label, appUserId: null })));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!logId) {
      setAvailableExpansions([]);
      return;
    }
    let active = true;
    apiFetch<{ data: BoardGameMatchExpansion[] }>(`/logs/${logId}/board-game-expansions`)
      .then((res) => {
        if (active) setAvailableExpansions(res.data ?? []);
      })
      .catch(() => {
        if (active) setAvailableExpansions([]);
      });
    return () => {
      active = false;
    };
  }, [logId]);

  const players = draft.players;
  const avatarColors = useMemo(() => avatarColorsForPlayers(players), [players]);
  const scores = useMemo(
    () => players.map((p) => (draft.roundsMode ? roundsTotal(p.rounds) : parseScore(p.score))),
    [players, draft.roundsMode],
  );
  const autoWinners = useMemo(() => autoWinnerIndexes(scores, draft.lowestWins), [scores, draft.lowestWins]);
  const winnerFlags = useMemo(
    () => players.map((p, i) => (draft.manualWinners ? p.winner : autoWinners.includes(i))),
    [players, draft.manualWinners, autoWinners],
  );
  const hasAnyScore = scores.some((s) => s != null);

  const selfKey = playerKey(selfIdentity(meUser));
  const presentKeys = useMemo(
    () => new Set(players.filter((p) => p.name.trim()).map((p) => playerKey(p))),
    [players],
  );

  const recentChips = useMemo(() => {
    const seen = new Set<string>([selfKey]);
    const out: PlayIdentity[] = [];
    for (const p of [...lastGroup, ...recentOpponents]) {
      const key = playerKey(p);
      if (seen.has(key) || !p.name.trim()) continue;
      seen.add(key);
      out.push(p);
      if (out.length >= MAX_RECENT_CHIPS) break;
    }
    return out;
  }, [lastGroup, recentOpponents, selfKey]);

  const lastGroupDiffers =
    lastGroup.length >= 2 &&
    (lastGroup.length !== presentKeys.size || lastGroup.some((p) => !presentKeys.has(playerKey(p))));

  const togglePlayerChip = (identity: PlayIdentity) => {
    const key = playerKey(identity);
    update((d) => {
      const idx = d.players.findIndex((p) => p.name.trim() && playerKey(p) === key);
      if (idx > 0) return { ...d, players: d.players.filter((_, i) => i !== idx) };
      if (idx === 0) return d;
      const emptyIdx = d.players.findIndex((p, i) => i > 0 && !p.name.trim());
      const row = emptyPlayer(identity, d.roundCount);
      if (emptyIdx >= 0) return { ...d, players: d.players.map((p, i) => (i === emptyIdx ? row : p)) };
      if (d.players.length >= MAX_PLAYERS) return d;
      return { ...d, players: [...d.players, row] };
    });
    triggerImpact("light");
  };

  const applyLastGroup = () => {
    update((d) => {
      const self = selfIdentity(meUser);
      const others = lastGroup.filter((p) => playerKey(p) !== playerKey(self));
      return {
        ...d,
        players: [emptyPlayer(self, d.roundCount), ...others.map((p) => emptyPlayer(p, d.roundCount))].slice(0, MAX_PLAYERS),
        manualWinners: false,
      };
    });
    triggerImpact("light");
  };

  const setPlayer = (index: number, patch: Partial<PlayDraftPlayer>) => {
    update((d) => ({ ...d, players: d.players.map((p, i) => (i === index ? { ...p, ...patch } : p)) }));
  };

  const toggleWinner = (index: number) => {
    update((d) => ({
      ...d,
      manualWinners: true,
      players: d.players.map((p, i) => ({ ...p, winner: i === index ? !winnerFlags[i] : winnerFlags[i]! })),
    }));
    triggerImpact("light");
  };

  const setRoundCount = (count: number) => {
    update((d) => ({
      ...d,
      roundCount: count,
      players: d.players.map((p) => ({
        ...p,
        rounds: Array.from({ length: count }, (_, r) => p.rounds[r] ?? ""),
      })),
    }));
  };

  const startLive = () => {
    update((d) => ({ ...d, liveStartedAt: Date.now(), playedDate: todayDateInput() }));
    setNow(Date.now());
    triggerImpact("medium");
  };

  const stopLive = () => {
    update((d) => ({
      ...d,
      durationHours: d.liveStartedAt != null ? snapElapsedToSessionDuration(Date.now() - d.liveStartedAt) : d.durationHours,
      liveStartedAt: null,
    }));
  };

  const discardDraft = () => {
    clearPlayDraft(logId);
    setDraft(defaultDraft(meUser));
    setDirty(false);
    setShowRestoredNote(false);
    setDetailsOpen(false);
  };

  const dateLabel = (() => {
    if (draft.playedDate === todayDateInput()) return t("boardGameMatches.today");
    if (draft.playedDate === todayDateInput(-1)) return t("boardGameMatches.yesterday");
    const iso = dateInputToIso(draft.playedDate);
    return iso
      ? new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" })
      : draft.playedDate;
  })();

  const live = draft.liveStartedAt != null;
  const elapsedMs = live ? now - draft.liveStartedAt! : 0;

  const save = async (share: boolean) => {
    const iso = dateInputToIso(draft.playedDate);
    if (!iso) {
      toast.error(t("boardGameMatches.invalidDate"));
      return;
    }
    const rows = players
      .map((p, i) => ({
        name: p.name.trim(),
        score: scores[i] ?? null,
        winner: winnerFlags[i] ?? false,
        appUserId: p.appUserId?.trim() || undefined,
        rawScore: draft.roundsMode ? "" : p.score.trim(),
      }))
      .filter((p) => p.name.length > 0);
    if (rows.length === 0) {
      toast.error(t("boardGameMatches.needPlayerName"));
      return;
    }
    if (rows.some((p) => p.rawScore !== "" && p.score == null)) {
      toast.error(t("boardGameMatches.invalidScore"));
      return;
    }
    const durationHours: BoardGameSessionDurationHours = live
      ? snapElapsedToSessionDuration(elapsedMs)
      : draft.durationHours;
    setSavingAction(share ? "share" : "save");
    try {
      let targetLogId = logId;
      if (!targetLogId) {
        if (!onEnsureLog) {
          toast.error(t("boardGameMatches.needLogFirst"));
          return;
        }
        targetLogId = await onEnsureLog();
      }
      const res = await apiFetch<{ match: BoardGameMatch; log: Log }>(`/logs/${targetLogId}/board-game-matches`, {
        method: "POST",
        body: JSON.stringify({
          playedAt: iso,
          durationHours,
          players: rows.map((p) => ({
            name: p.name,
            score: p.score,
            winner: p.winner,
            ...(p.appUserId ? { appUserId: p.appUserId } : {}),
          })),
          notes: draft.notes.trim() || null,
          expansions: availableExpansions.filter((exp) => draft.expansionIds.includes(exp.id)),
        }),
      });
      invalidateLogsAndItemsCache();
      writeLastPlayGroup(res.match.players);
      clearPlayDraft(logId);
      clearPlayDraft(targetLogId);
      setDraft(defaultDraft(meUser));
      setDirty(false);
      triggerImpact("medium");
      onLogUpdated(res.log);
      onMatchCreated(res.match, res.log);
      if (share) showBoardGameMatchComplete(boardGameMatchCompleteStateFromSave(res.log, res.match));
      toast.success(t("boardGameMatches.saved"));
    } catch (err) {
      showErrorToast(t, "E013", { originalError: err });
    } finally {
      setSavingAction(null);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {showRestoredNote && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--btn-gradient-start)]/30 bg-[var(--btn-gradient-start)]/10 px-3 py-2 text-sm text-[var(--color-lightest)]">
          <span className="min-w-0">{t("boardGameMatches.draftRestored")}</span>
          <Button type="button" variant="ghost" size="xs" onClick={discardDraft}>
            {t("boardGameMatches.discardDraft")}
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <label className={cn(chipClass, live && "pointer-events-none opacity-60")}>
          <Calendar className="h-4 w-4 shrink-0 text-[var(--color-light)]" aria-hidden />
          <span className="truncate">{dateLabel}</span>
          <input
            type="date"
            value={draft.playedDate}
            max={todayDateInput()}
            onChange={(e) => e.target.value && update((d) => ({ ...d, playedDate: e.target.value }))}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            aria-label={t("boardGameMatches.playedDate")}
          />
        </label>
        {live ? (
          <span
            className={cn(chipClass, "border-emerald-500/40 bg-emerald-500/10 tabular-nums")}
            role="timer"
            aria-label={t("boardGameMatches.live")}
          >
            <span className="relative flex h-2.5 w-2.5" aria-hidden>
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
            </span>
            {formatElapsed(elapsedMs)}
            <button
              type="button"
              onClick={stopLive}
              className="-mr-1.5 flex h-7 w-7 items-center justify-center rounded-full hover:bg-[var(--color-mid)]/30"
              aria-label={t("boardGameMatches.stopTimer")}
            >
              <Square className="h-3.5 w-3.5" aria-hidden />
            </button>
          </span>
        ) : (
          <>
            <label className={chipClass}>
              <Clock className="h-4 w-4 shrink-0 text-[var(--color-light)]" aria-hidden />
              <span className="whitespace-nowrap">{boardGameSessionDurationLabel(draft.durationHours, t)}</span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--color-light)]" aria-hidden />
              <select
                value={String(draft.durationHours)}
                onChange={(e) =>
                  update((d) => ({ ...d, durationHours: Number(e.target.value) as BoardGameSessionDurationHours }))
                }
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                aria-label={t("boardGameMatches.sessionDuration")}
              >
                {BOARD_GAME_SESSION_DURATION_HOURS.map((h) => (
                  <option key={h} value={h}>
                    {boardGameSessionDurationLabel(h, t)}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className={chipClass} onClick={startLive}>
              <Play className="h-4 w-4 shrink-0 fill-emerald-500 text-emerald-500" aria-hidden />
              {t("boardGameMatches.startTimer")}
            </button>
          </>
        )}
      </div>

      <section className="flex flex-col gap-3" aria-label={t("boardGameMatches.players")}>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[13px] font-semibold text-[var(--color-lightest)]">{t("boardGameMatches.players")}</h3>
          <div
            className="inline-flex rounded-full border border-[var(--color-surface-border)] p-0.5 text-xs font-medium"
            role="radiogroup"
            aria-label={t("boardGameMatches.scoring")}
          >
            {([false, true] as const).map((rounds) => (
              <button
                key={String(rounds)}
                type="button"
                role="radio"
                aria-checked={draft.roundsMode === rounds}
                onClick={() => update((d) => ({ ...d, roundsMode: rounds }))}
                className={cn(
                  "rounded-full px-3 py-1.5 transition-colors",
                  draft.roundsMode === rounds
                    ? "bg-[var(--color-mid)]/50 text-[var(--color-lightest)]"
                    : "text-[var(--color-light)]",
                )}
              >
                {rounds ? t("boardGameMatches.scoringRounds") : t("boardGameMatches.scoringSimple")}
              </button>
            ))}
          </div>
        </div>

        {(recentChips.length > 0 || lastGroupDiffers) && (
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 py-1 [scrollbar-width:none]">
            {lastGroupDiffers && (
              <button
                type="button"
                onClick={applyLastGroup}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[var(--btn-gradient-start)]/15 px-3 text-[13px] font-semibold text-[var(--color-lightest)] ring-1 ring-[var(--btn-gradient-start)]/35"
              >
                <Users className="h-4 w-4" aria-hidden />
                {t("boardGameMatches.sameAsLastTime")}
              </button>
            )}
            {recentChips.map((p) => {
              const active = presentKeys.has(playerKey(p));
              return (
                <button
                  key={playerKey(p)}
                  type="button"
                  aria-pressed={active}
                  onClick={() => togglePlayerChip(p)}
                  className={cn(
                    "inline-flex h-9 max-w-[10rem] shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium ring-1 transition-colors",
                    active
                      ? "bg-[var(--color-mid)]/45 text-[var(--color-lightest)] ring-[var(--color-mid)]"
                      : "bg-transparent text-[var(--color-light)] ring-[var(--color-surface-border)]",
                  )}
                >
                  {active ? <X className="h-3.5 w-3.5 shrink-0" aria-hidden /> : <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden />}
                  <span className="truncate">{p.name}</span>
                </button>
              );
            })}
          </div>
        )}

        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {players.map((p, i) => {
            const isWinner = winnerFlags[i];
            return (
              <motion.li
                key={i}
                layout="position"
                className={cn(
                  "flex min-w-0 items-center gap-2 rounded-2xl border p-2 transition-colors",
                  isWinner
                    ? "border-amber-400/45 bg-gradient-to-r from-amber-500/10 to-transparent"
                    : "border-[var(--color-surface-border)] bg-[var(--color-darkest)]/40",
                )}
              >
                <button
                  type="button"
                  onClick={() => toggleWinner(i)}
                  className="relative shrink-0 rounded-full p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                  aria-pressed={isWinner}
                  aria-label={t("boardGameMatches.markWinner", { name: p.name || t("boardGameMatches.playerSlot", { n: String(i + 1) }) })}
                >
                  <PlayerAvatar name={p.name || "?"} color={avatarColors[i]!} size="sm" winner={isWinner} />
                  {!isWinner && (
                    <Crown
                      className="absolute -top-0.5 left-1/2 h-3.5 w-3.5 -translate-x-1/2 text-[var(--color-light)]/50"
                      aria-hidden
                    />
                  )}
                  {p.appUserId && (
                    <span className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[var(--color-dark)]">
                      <Logo className="h-3 w-3 object-contain" alt="" />
                    </span>
                  )}
                </button>
                <div className="min-w-0 flex-1">
                  <MatchPlayerNameField
                    value={p.name}
                    appUserId={p.appUserId}
                    excludeUserId={i === 0 ? undefined : meUser?.id}
                    t={t}
                    onChange={(next) => setPlayer(i, next)}
                  />
                </div>
                {draft.roundsMode ? (
                  <span className="w-14 shrink-0 text-center text-base font-semibold tabular-nums text-[var(--color-lightest)]">
                    {scores[i] != null ? formatScoreNumber(scores[i]!) : "–"}
                  </span>
                ) : (
                  <Input
                    type="text"
                    inputMode="decimal"
                    placeholder={t("boardGameMatches.score")}
                    value={p.score}
                    onChange={(e) => setPlayer(i, { score: e.target.value })}
                    className="h-11 w-[4.75rem] shrink-0 rounded-[10px] border-[var(--color-surface-border)] bg-[var(--color-dark)] text-center text-base font-semibold tabular-nums"
                    aria-label={t("boardGameMatches.score")}
                  />
                )}
                {i > 0 ? (
                  <button
                    type="button"
                    onClick={() => update((d) => ({ ...d, players: d.players.filter((_, j) => j !== i) }))}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--color-light)] hover:bg-[var(--color-mid)]/25 hover:text-[var(--color-lightest)]"
                    aria-label={t("boardGameMatches.removePlayer")}
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                ) : (
                  <span className="w-9 shrink-0" aria-hidden />
                )}
              </motion.li>
            );
          })}
        </ul>

        {players.length < MAX_PLAYERS && (
          <Button
            type="button"
            variant="outline"
            className="w-full border-dashed"
            onClick={() => update((d) => ({ ...d, players: [...d.players, emptyPlayer(undefined, d.roundCount)] }))}
          >
            <Plus aria-hidden />
            {t("boardGameMatches.addPlayer")}
          </Button>
        )}

        {draft.roundsMode && (
          <div className="flex flex-col gap-2 rounded-2xl border border-[var(--color-surface-border)] bg-[var(--color-darkest)]/40 p-2">
            <div className="overflow-x-auto">
              <table className="w-full border-separate border-spacing-1 text-sm">
                <thead>
                  <tr>
                    <th className="w-10" />
                    {players.map((p, i) => (
                      <th key={i} className="min-w-[3.5rem] font-normal">
                        <div className="flex justify-center">
                          <PlayerAvatar name={p.name || "?"} color={avatarColors[i]!} size="sm" />
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: draft.roundCount }, (_, r) => (
                    <tr key={r}>
                      <th scope="row" className="text-xs font-medium text-[var(--color-light)]">
                        {t("boardGameMatches.round", { n: String(r + 1) })}
                      </th>
                      {players.map((p, i) => (
                        <td key={i}>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={p.rounds[r] ?? ""}
                            onChange={(e) =>
                              setPlayer(i, {
                                rounds: Array.from({ length: draft.roundCount }, (_, k) =>
                                  k === r ? e.target.value : (p.rounds[k] ?? ""),
                                ),
                              })
                            }
                            className="h-10 w-full min-w-[3.5rem] rounded-[10px] border border-[var(--color-surface-border)] bg-[var(--color-dark)] text-center tabular-nums text-[var(--color-lightest)] outline-none focus:border-[var(--btn-gradient-start)]"
                            aria-label={t("boardGameMatches.roundCellLabel", {
                              n: String(r + 1),
                              name: p.name || t("boardGameMatches.playerSlot", { n: String(i + 1) }),
                            })}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row" className="text-xs font-semibold text-[var(--color-lightest)]">
                      {t("boardGameMatches.total")}
                    </th>
                    {scores.map((s, i) => (
                      <td
                        key={i}
                        className={cn(
                          "text-center text-base font-semibold tabular-nums",
                          winnerFlags[i] ? "text-amber-500" : "text-[var(--color-lightest)]",
                        )}
                      >
                        {s != null ? formatScoreNumber(s) : "–"}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              </table>
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" size="sm" className="flex-1" onClick={() => setRoundCount(draft.roundCount + 1)}>
                <Plus aria-hidden />
                {t("boardGameMatches.addRound")}
              </Button>
              {draft.roundCount > 1 && (
                <Button type="button" variant="ghost" size="sm" className="flex-1" onClick={() => setRoundCount(draft.roundCount - 1)}>
                  <Minus aria-hidden />
                  {t("boardGameMatches.removeRound")}
                </Button>
              )}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-xs text-[var(--color-light)]">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            {draft.manualWinners ? (
              <button
                type="button"
                className="inline-flex items-center gap-1.5 underline-offset-2 hover:text-[var(--color-lightest)] hover:underline"
                onClick={() => update((d) => ({ ...d, manualWinners: false }))}
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden />
                {t("boardGameMatches.useScoresForWinner")}
              </button>
            ) : hasAnyScore ? (
              <>
                <Sparkles className="h-3.5 w-3.5 text-amber-500" aria-hidden />
                {t("boardGameMatches.autoWinner")}
              </>
            ) : (
              <>
                <Crown className="h-3.5 w-3.5" aria-hidden />
                {t("boardGameMatches.tapCrownHint")}
              </>
            )}
          </span>
          <label className="inline-flex shrink-0 items-center gap-2">
            <Switch
              checked={draft.lowestWins}
              onCheckedChange={(v) => update((d) => ({ ...d, lowestWins: v }))}
              aria-label={t("boardGameMatches.lowestWins")}
            />
            {t("boardGameMatches.lowestWins")}
          </label>
        </div>
      </section>

      <section className="rounded-2xl border border-[var(--color-surface-border)]">
        <button
          type="button"
          className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm font-medium text-[var(--color-lightest)]"
          onClick={() => setDetailsOpen((o) => !o)}
          aria-expanded={detailsOpen}
        >
          <span className="inline-flex items-center gap-2">
            <Layers className="h-4 w-4 text-[var(--color-light)]" aria-hidden />
            {t("boardGameMatches.moreDetails")}
            {(draft.expansionIds.length > 0 || draft.notes.trim()) && (
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--btn-gradient-start)]" aria-hidden />
            )}
          </span>
          <ChevronDown
            className={cn("h-4 w-4 text-[var(--color-light)] transition-transform", detailsOpen && "rotate-180")}
            aria-hidden
          />
        </button>
        <AnimatePresence initial={false}>
          {detailsOpen && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden"
            >
              <div className="flex flex-col gap-4 px-4 pb-4">
                {availableExpansions.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <span className="text-xs font-semibold text-[var(--color-light)]">
                      {t("boardGameMatches.expansionsLabel")}
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {availableExpansions.map((exp) => {
                        const on = draft.expansionIds.includes(exp.id);
                        return (
                          <button
                            key={exp.id}
                            type="button"
                            aria-pressed={on}
                            onClick={() =>
                              update((d) => ({
                                ...d,
                                expansionIds: on ? d.expansionIds.filter((id) => id !== exp.id) : [...d.expansionIds, exp.id],
                              }))
                            }
                            className={cn(
                              "max-w-full truncate rounded-full px-3 py-1.5 text-[13px] ring-1 transition-colors",
                              on
                                ? "bg-[var(--btn-gradient-start)]/20 text-[var(--color-lightest)] ring-[var(--btn-gradient-start)]/50"
                                : "text-[var(--color-light)] ring-[var(--color-surface-border)]",
                            )}
                            title={exp.title}
                          >
                            {exp.title}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                <Textarea
                  value={draft.notes}
                  onChange={(e) => update((d) => ({ ...d, notes: e.target.value }))}
                  rows={3}
                  placeholder={t("boardGameMatches.matchNotesPlaceholder")}
                  aria-label={t("boardGameMatches.matchNotes")}
                  className="min-h-20 resize-none rounded-[10px] border-[var(--color-surface-border)] bg-[var(--color-dark)]"
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      <div className="sticky bottom-0 z-10 -mx-1 flex gap-2 bg-gradient-to-t from-[var(--color-dark)] via-[var(--color-dark)] to-transparent px-1 pb-1 pt-3">
        {onCancel && (
          <Button type="button" variant="ghost" disabled={savingAction !== null} onClick={onCancel}>
            {t("common.cancel")}
          </Button>
        )}
        <Button type="button" className="flex-1" disabled={savingAction !== null} onClick={() => void save(false)}>
          {savingAction === "save" ? <Loader2 className="animate-spin" aria-hidden /> : <Trophy aria-hidden />}
          {savingAction === "save"
            ? t("common.saving")
            : live
              ? t("boardGameMatches.finishAndSave")
              : t("boardGameMatches.savePlay")}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          disabled={savingAction !== null}
          onClick={() => void save(true)}
          aria-label={t("boardGameMatches.saveAndShare")}
          title={t("boardGameMatches.saveAndShare")}
        >
          {savingAction === "share" ? <Loader2 className="animate-spin" aria-hidden /> : <Share2 aria-hidden />}
        </Button>
      </div>
    </div>
  );
}

function StatTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-2xl bg-[var(--color-darkest)]/60 px-3.5 py-3 ring-1 ring-[var(--color-mid)]/20">
      <span className="truncate text-[11px] font-semibold uppercase tracking-wide text-[var(--color-light)]">{label}</span>
      <span className="truncate text-xl font-bold tabular-nums text-[var(--color-lightest)]">{value}</span>
      {hint ? <span className="truncate text-xs text-[var(--color-light)]">{hint}</span> : null}
    </div>
  );
}

function GamePlaySummary({ matches, meUser, t, locale }: { matches: BoardGameMatch[]; meUser: MeUser | undefined; t: TFunction; locale: string }) {
  const stats = useMemo(
    () => computeGamePlayStats(matches, meUser?.id, meUser?.username ?? undefined),
    [matches, meUser?.id, meUser?.username],
  );
  const standingColors = useMemo(() => avatarColorsForPlayers(stats.standings), [stats.standings]);
  if (stats.plays === 0) return null;
  const winRate = stats.selfPlays > 0 ? Math.round((stats.selfWins / stats.selfPlays) * 100) : null;
  const lastPlayed = stats.lastPlayedAt
    ? new Date(stats.lastPlayedAt).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" })
    : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatTile
          label={t("boardGameMatches.statsPlays")}
          value={String(stats.plays)}
          hint={lastPlayed ? t("boardGameMatches.statsLastPlayed", { date: lastPlayed }) : undefined}
        />
        <StatTile
          label={t("boardGameMatches.statsYourWins")}
          value={String(stats.selfWins)}
          hint={winRate != null ? t("boardGameMatches.statsWinRate", { pct: String(winRate) }) : undefined}
        />
        <StatTile
          label={t("boardGameMatches.statsBestScore")}
          value={stats.selfBestScore != null ? formatScoreNumber(stats.selfBestScore) : "–"}
          hint={
            stats.selfAverageScore != null
              ? t("boardGameMatches.statsAverageScore", { avg: formatScoreNumber(stats.selfAverageScore) })
              : undefined
          }
        />
        <StatTile label={t("boardGameMatches.statsTimePlayed")} value={formatHours(stats.totalHours, t)} />
      </div>
      {stats.standings.length > 1 && (
        <div className="rounded-2xl bg-[var(--color-darkest)]/60 p-3 ring-1 ring-[var(--color-mid)]/20">
          <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--color-light)]">
            {t("boardGameMatches.standingsTitle")}
          </h4>
          <ol className="m-0 flex list-none flex-col gap-2 p-0">
            {stats.standings.slice(0, 5).map((s, i) => {
              const pct = s.plays > 0 ? Math.round((s.wins / s.plays) * 100) : 0;
              return (
                <li key={s.key} className="flex items-center gap-3">
                  <span className="w-4 text-center text-xs font-semibold tabular-nums text-[var(--color-light)]">{i + 1}</span>
                  <PlayerAvatar name={s.name} color={standingColors[i]!} size="sm" winner={i === 0 && s.wins > 0} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-sm font-medium text-[var(--color-lightest)]">
                        {s.isSelf ? t("boardGameMatches.you") : s.name}
                      </span>
                      <span className="shrink-0 text-xs tabular-nums text-[var(--color-light)]">
                        {t("boardGameMatches.standingsRow", { wins: String(s.wins), plays: String(s.plays) })}
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--color-mid)]/25">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[var(--btn-gradient-start)] to-[var(--btn-gradient-end)]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}

/** Item page / log drawer: game summary, an inline "Log a play" form, and the play history. */
function BoardGamePlayHistory({
  logId,
  onEnsureLog,
  onLogUpdated,
  onMatchSaved,
  shareContext,
}: {
  logId: string | null;
  onEnsureLog?: () => Promise<string>;
  onLogUpdated: (log: Log) => void;
  onMatchSaved?: (log: Log) => void;
  shareContext?: BoardGameShareContext;
}) {
  const { t, locale } = useLocale();
  const { me } = useMe();
  const { showBoardGameMatchComplete } = useBoardGameMatchComplete();
  const [matches, setMatches] = useState<BoardGameMatch[]>([]);
  const [loading, setLoading] = useState(Boolean(logId));
  const [formOpen, setFormOpen] = useState(() => (logId ? readPlayDraft(logId) != null : false));
  const [rematchLineup, setRematchLineup] = useState<PlayIdentity[] | undefined>(undefined);
  const [formKey, setFormKey] = useState(0);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  useEffect(() => {
    if (!logId) {
      setMatches([]);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    apiFetch<{ data: BoardGameMatch[] }>(`/logs/${logId}/board-game-matches`)
      .then((res) => active && setMatches(res.data ?? []))
      .catch(() => active && setMatches([]))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [logId]);

  const chronological = useMemo(() => sortChronologicalAsc(matches), [matches]);

  const formatPlayed = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString(locale, { year: "numeric", month: "short", day: "numeric" });
  };

  const performDelete = async (matchId: string) => {
    if (!logId) return;
    setDeletingId(matchId);
    try {
      const res = await apiFetch<{ log: Log }>(`/logs/${logId}/board-game-matches/${matchId}`, { method: "DELETE" });
      invalidateLogsAndItemsCache();
      onLogUpdated(res.log);
      setMatches((prev) => prev.filter((m) => m.id !== matchId));
      setDeleteConfirmId(null);
      toast.success(t("boardGameMatches.deleted"));
    } catch (err) {
      showErrorToast(t, "E013", { originalError: err });
    } finally {
      setDeletingId(null);
    }
  };

  const shareMatch = (match: BoardGameMatch) => {
    if (!shareContext) return;
    showBoardGameMatchComplete({ ...shareContext, match, mediaType: "boardgames" });
  };

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {!loading && <GamePlaySummary matches={matches} meUser={me?.user} t={t} locale={locale} />}

      {formOpen ? (
        <div className="rounded-2xl border border-[var(--color-mid)]/30 bg-[var(--color-dark)] p-3 sm:p-4">
          <BoardGamePlayForm
            key={formKey}
            logId={logId}
            onEnsureLog={onEnsureLog}
            onLogUpdated={onLogUpdated}
            initialLineup={rematchLineup}
            onCancel={() => setFormOpen(false)}
            onMatchCreated={(match, log) => {
              setMatches((prev) => [match, ...prev]);
              setFormOpen(false);
              onMatchSaved?.(log);
            }}
          />
        </div>
      ) : (
        <Button
          type="button"
          className="h-12 w-full text-base"
          onClick={() => {
            setRematchLineup(undefined);
            setFormKey((k) => k + 1);
            setFormOpen(true);
          }}
        >
          <Dice5 aria-hidden />
          {t("boardGameMatches.logPlay")}
        </Button>
      )}

      {logId ? (
        <div className="flex min-w-0 flex-col gap-3">
          <h3 className="text-sm font-semibold text-[var(--color-lightest)]">{t("boardGameMatches.previousSessions")}</h3>
          {loading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-7 w-7 animate-spin text-[var(--btn-gradient-start)]" aria-hidden />
            </div>
          ) : matches.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-[var(--color-mid)]/40 px-6 py-8 text-center">
              <Dice5 className="h-7 w-7 text-[var(--color-light)]" aria-hidden />
              <p className="max-w-sm text-sm text-[var(--color-light)]">{t("boardGameMatches.noMatchesYet")}</p>
            </div>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {matches.map((m) => (
                <li key={m.id}>
                  <MatchHistoryCard
                    match={m}
                    chronological={chronological}
                    formatPlayed={formatPlayed}
                    deleting={deletingId === m.id}
                    onDelete={() => setDeleteConfirmId(m.id)}
                    onShare={shareContext ? () => shareMatch(m) : undefined}
                    onRematch={() => {
                      setRematchLineup(m.players.map((p) => ({ name: p.name, appUserId: p.appUserId ?? null })));
                      setFormKey((k) => k + 1);
                      setFormOpen(true);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    t={t}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      <Dialog
        open={deleteConfirmId != null}
        onOpenChange={(open) => {
          if (!open && !deletingId) setDeleteConfirmId(null);
        }}
      >
        <DialogContent
          variant="compact"
          className="z-[60] sm:max-w-sm"
          overlayClassName="z-[60]"
          onClose={() => {
            if (!deletingId) setDeleteConfirmId(null);
          }}
        >
          <DialogHeader className="text-left">
            <DialogTitle className="text-[var(--color-lightest)]">{t("boardGameMatches.removeSession")}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-[var(--color-light)]">{t("boardGameMatches.deleteConfirm")}</p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" disabled={deletingId != null} onClick={() => setDeleteConfirmId(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deletingId != null || deleteConfirmId == null}
              onClick={() => deleteConfirmId && void performDelete(deleteConfirmId)}
            >
              {deletingId != null ? (
                <>
                  <Loader2 className="animate-spin" aria-hidden />
                  {t("common.deleting")}
                </>
              ) : (
                t("common.delete")
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function MatchHistoryCard({
  match,
  chronological,
  formatPlayed,
  deleting,
  onDelete,
  onShare,
  onRematch,
  t,
}: {
  match: BoardGameMatch;
  chronological: BoardGameMatch[];
  formatPlayed: (iso: string) => string;
  deleting: boolean;
  onDelete: () => void;
  onShare?: () => void;
  onRematch: () => void;
  t: TFunction;
}) {
  const [open, setOpen] = useState(false);
  const colors = useMemo(() => avatarColorsForPlayers(match.players), [match.players]);
  const winners = match.players.filter((p) => p.winner).map((p) => p.name);
  const sessionIndex = chronological.findIndex((m) => m.id === match.id);
  const ranked = useMemo(
    () =>
      match.players
        .map((p, i) => ({ p, i }))
        .sort((a, b) => Number(b.p.winner) - Number(a.p.winner) || (b.p.score ?? -Infinity) - (a.p.score ?? -Infinity)),
    [match.players],
  );

  return (
    <article className="overflow-hidden rounded-2xl border border-[var(--color-mid)]/25 bg-[var(--color-darkest)]/50">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-[56px] w-full items-center gap-3 px-3.5 py-3 text-left transition-colors hover:bg-[var(--color-mid)]/10"
        aria-expanded={open}
      >
        <div className="flex shrink-0 -space-x-2.5">
          {match.players.slice(0, 4).map((p, i) => (
            <div key={i} className="rounded-full ring-2 ring-[var(--color-darkest)]" style={{ zIndex: 10 - i }}>
              <PlayerAvatar name={p.name || "?"} color={colors[i]!} size="sm" />
            </div>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-[var(--color-lightest)]">
            {winners.length > 0 ? (
              <>
                <Trophy className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden />
                <span className="truncate">{winners.join(" · ")}</span>
              </>
            ) : (
              <span className="truncate">{t("boardGameMatches.playersCount", { count: String(match.players.length) })}</span>
            )}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-[var(--color-light)]">
            <span>{formatPlayed(match.playedAt)}</span>
            <span aria-hidden>·</span>
            <span>
              {boardGameSessionDurationLabel(
                (match.durationHours ?? DEFAULT_BOARD_GAME_SESSION_DURATION_HOURS) as BoardGameSessionDurationHours,
                t,
              )}
            </span>
            {match.expansions && match.expansions.length > 0 ? (
              <>
                <span aria-hidden>·</span>
                <span className="inline-flex items-center gap-1">
                  <Layers className="h-3 w-3" aria-hidden />
                  {t("boardGameMatches.expansionsUsed", { count: String(match.expansions.length) })}
                </span>
              </>
            ) : null}
          </div>
        </div>
        <ChevronDown
          className={cn("h-5 w-5 shrink-0 text-[var(--color-light)] transition-transform duration-200", open && "rotate-180")}
          aria-hidden
        />
      </button>
      {open && (
        <div className="space-y-3 border-t border-[var(--color-mid)]/20 px-3.5 pb-3.5 pt-3">
          <ol className="m-0 flex list-none flex-col gap-1.5 p-0">
            {ranked.map(({ p, i }) => {
              const priorScore = priorRecordedScoreForPlayerInSessions(chronological, sessionIndex, p);
              const trend = boardGameScoreTrend(p.score, priorScore);
              return (
                <li
                  key={i}
                  className={cn(
                    "flex items-center gap-3 rounded-xl px-2.5 py-2",
                    p.winner ? "bg-amber-500/10 ring-1 ring-amber-400/30" : "bg-[var(--color-mid)]/5",
                  )}
                >
                  <PlayerAvatar name={p.name} color={colors[i]!} size="sm" winner={p.winner} />
                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    {p.appUserId && <Logo className="h-3.5 w-3.5 shrink-0 object-contain" alt="" aria-hidden />}
                    <span className="truncate text-sm font-medium text-[var(--color-lightest)]">{p.name}</span>
                  </div>
                  {p.score != null && (
                    <span className="shrink-0 text-sm font-semibold tabular-nums text-[var(--color-lightest)]">
                      <BoardGameScoreWithTrend score={p.score} trend={trend} t={t} />
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
          {match.expansions && match.expansions.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {match.expansions.map((exp) => (
                <span key={exp.id} className="rounded-full bg-[var(--color-mid)]/20 px-2.5 py-1 text-xs text-[var(--color-lightest)]">
                  {exp.title}
                </span>
              ))}
            </div>
          ) : null}
          {match.notes && match.notes.trim() !== "" && (
            <p className="m-0 whitespace-pre-wrap rounded-xl bg-[var(--color-mid)]/5 px-3 py-2 text-sm leading-relaxed text-[var(--color-light)]">
              {match.notes}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={onRematch}>
              <RotateCcw aria-hidden />
              {t("boardGameMatches.rematch")}
            </Button>
            {onShare && (
              <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={onShare}>
                <Share2 aria-hidden />
                {t("boardGameMatches.share")}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-full border-red-500/35 text-red-400 hover:bg-red-500/10 hover:text-red-300"
              disabled={deleting}
              onClick={onDelete}
            >
              {deleting ? <Loader2 className="animate-spin" aria-hidden /> : <Trash2 aria-hidden />}
              {t("boardGameMatches.removeSession")}
            </Button>
          </div>
        </div>
      )}
    </article>
  );
}

/**
 * Board-game plays for one log. `sessionOnly` renders just the play form (the quick sheet);
 * otherwise it shows the game summary, an inline form and the play history.
 */
export function BoardGameMatchesSection({
  logId,
  onLogUpdated,
  onEnsureLog,
  sessionOnly = false,
  onMatchSaved,
  shareContext,
}: {
  /** When null, the first save calls `onEnsureLog` to create the log. */
  logId: string | null;
  onLogUpdated: (log: Log) => void;
  onEnsureLog?: () => Promise<string>;
  sessionOnly?: boolean;
  onMatchSaved?: (log: Log) => void;
  shareContext?: BoardGameShareContext;
}) {
  if (sessionOnly) {
    return (
      <BoardGamePlayForm
        logId={logId}
        onEnsureLog={onEnsureLog}
        onLogUpdated={onLogUpdated}
        onMatchCreated={(_, log) => onMatchSaved?.(log)}
      />
    );
  }
  return (
    <BoardGamePlayHistory
      logId={logId}
      onEnsureLog={onEnsureLog}
      onLogUpdated={onLogUpdated}
      onMatchSaved={onMatchSaved}
      shareContext={shareContext}
    />
  );
}
