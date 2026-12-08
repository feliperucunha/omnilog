import { useMemo } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Logo } from "@/components/Logo";
import { PlayerAvatar, avatarColorsForPlayers } from "@/components/BoardGamePlayerBits";
import type { TFunction } from "@/contexts/LocaleContext";

export type BoardGameTableStats = {
  plays: number;
  wins: number;
  winRate: number | null;
  hours: number;
  uniqueGames: number;
  hIndex: number;
  opponents: Array<{ name: string; appUserId: string | null; plays: number; youWon: number; theyWon: number }>;
};

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-xl bg-[var(--color-darkest)]/60 px-3 py-2.5 ring-1 ring-[var(--color-mid)]/20">
      <span className="truncate text-[11px] font-semibold uppercase tracking-wide text-[var(--color-light)]">{label}</span>
      <span className="truncate text-lg font-bold tabular-nums text-[var(--color-lightest)]">{value}</span>
    </div>
  );
}

/** Statistics page: win rate, H-index and head-to-head records with the people you play with. */
export function BoardGameTableStatsWidget({
  stats,
  loading,
  t,
}: {
  stats: BoardGameTableStats | null;
  loading: boolean;
  t: TFunction;
}) {
  const colors = useMemo(() => avatarColorsForPlayers(stats?.opponents ?? []), [stats?.opponents]);

  if (loading && !stats) {
    return (
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-hidden>
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-16 rounded-xl" />
        ))}
      </div>
    );
  }
  if (!stats || stats.plays === 0) return null;

  const winPct = stats.winRate != null ? `${Math.round(stats.winRate * 100)}%` : "–";

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Metric label={t("statistics.bgTablePlays")} value={String(stats.plays)} />
        <Metric label={t("statistics.bgTableWinRate")} value={winPct} />
        <Metric label={t("statistics.bgTableHIndex")} value={String(stats.hIndex)} />
        <Metric label={t("statistics.bgTableGames")} value={String(stats.uniqueGames)} />
      </div>
      {stats.opponents.length > 0 && (
        <div className="flex flex-col gap-2">
          <h4 className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-light)]">
            {t("statistics.bgTableOpponents")}
          </h4>
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {stats.opponents.map((o, i) => {
              const decided = o.youWon + o.theyWon;
              const youPct = decided > 0 ? (o.youWon / decided) * 100 : 50;
              return (
                <li
                  key={`${o.appUserId ?? o.name}-${i}`}
                  className="flex min-w-0 items-center gap-3 rounded-xl bg-[var(--color-darkest)]/40 px-3 py-2"
                >
                  <PlayerAvatar name={o.name} color={colors[i]!} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-[var(--color-lightest)]">
                        {o.appUserId && <Logo className="h-3.5 w-3.5 shrink-0 object-contain" alt="" aria-hidden />}
                        <span className="truncate">{o.name}</span>
                      </span>
                      <span className="shrink-0 text-xs tabular-nums text-[var(--color-light)]">
                        {t("statistics.bgTableHeadToHead", {
                          you: String(o.youWon),
                          them: String(o.theyWon),
                          plays: String(o.plays),
                        })}
                      </span>
                    </div>
                    <div
                      className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-[var(--color-mid)]/25"
                      aria-hidden
                    >
                      <div
                        className="h-full bg-gradient-to-r from-[var(--btn-gradient-start)] to-[var(--btn-gradient-end)]"
                        style={{ width: `${youPct}%` }}
                      />
                      <div className="h-full flex-1 bg-amber-400/60" />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
