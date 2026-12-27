import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import { Card } from "@/components/ui/card";
import { ItemImage } from "@/components/ItemImage";
import type { TFunction } from "@/contexts/LocaleContext";
import type { AnimeSeason } from "@/lib/animeSeasonGroups";
import { itemDetailPath } from "@/lib/itemRoutes";
import {
  LOG_CARD_GRID_FIXED_HEIGHT,
  LOG_CARD_GRID_IMAGE_HEIGHT,
  LOG_LIST_CARD_GRID,
  LOG_LIST_CARD_GRID_MULTI,
} from "@/lib/logCardLayout";
import { isCompletedStatus, logStatusBadgeClass } from "@/lib/logStatusColors";
import type { LogCardView } from "@/lib/logViewPreference";
import { getStatusLabel } from "@/lib/statusLabel";
import { cn } from "@/lib/utils";

const STACK_DEPTH = 3;

function CoverStack({ seasons, grid }: { seasons: AnimeSeason[]; grid: boolean }) {
  const layers = seasons.slice(0, STACK_DEPTH);
  if (grid) {
    return (
      <div className="relative w-full pt-2.5">
        {layers.length > 2 ? (
          <div className="absolute inset-x-4 top-0 h-6 rounded-t-[10px] bg-[var(--color-mid)]/35" aria-hidden />
        ) : null}
        {layers.length > 1 ? (
          <div className="absolute inset-x-2 top-1.5 h-6 rounded-t-[10px] bg-[var(--color-mid)]/60" aria-hidden />
        ) : null}
        <ItemImage
          src={layers[0].log.image}
          alt=""
          mediaType="anime"
          className={cn("relative overflow-hidden rounded-[10px] bg-[var(--color-mid)]/30", LOG_CARD_GRID_IMAGE_HEIGHT)}
        />
      </div>
    );
  }
  return (
    <div className="relative h-24 shrink-0" style={{ width: `${4 + (layers.length - 1) * 0.6}rem` }}>
      {layers
        .map((season, i) => (
          <div
            key={season.log.id}
            className="absolute top-0"
            style={{ left: `${i * 0.6}rem`, zIndex: STACK_DEPTH - i, transform: `scale(${1 - i * 0.06})`, transformOrigin: "left center" }}
          >
            <ItemImage
              src={season.log.image}
              alt=""
              mediaType="anime"
              className="h-24 w-16 overflow-hidden rounded-[10px] border border-[var(--color-dark)] bg-[var(--color-mid)]/30 shadow-[var(--shadow-sm)]"
            />
          </div>
        ))
        .reverse()}
    </div>
  );
}

function SeasonPills({ seasons, t }: { seasons: AnimeSeason[]; t: TFunction }) {
  return (
    <div className="flex min-w-0 flex-wrap gap-1">
      {seasons.map(({ log, label }) => {
        const status = log.status ? getStatusLabel(t, log.status) : null;
        const name = t("mediaLogs.animeSeasonPill", { n: label });
        return (
          <Link
            key={log.id}
            to={itemDetailPath(log.mediaType, log.externalId)}
            title={status ? `${log.title} · ${status}` : log.title}
            aria-label={status ? `${name}: ${log.title}, ${status}` : `${name}: ${log.title}`}
            className={cn(
              "rounded-full px-2 py-0.5 text-[11px] font-semibold leading-snug transition-opacity hover:opacity-85",
              log.status ? logStatusBadgeClass(log.status) : "bg-[var(--color-mid)]/30 text-[var(--color-light)]"
            )}
          >
            {name}
          </Link>
        );
      })}
    </div>
  );
}

export function AnimeSeriesCard({
  title,
  seasons,
  view,
  expanded,
  onToggle,
  renderSeason,
  t,
}: {
  title: string;
  seasons: AnimeSeason[];
  view: LogCardView;
  expanded: boolean;
  onToggle: () => void;
  renderSeason: (season: AnimeSeason) => ReactNode;
  t: TFunction;
}) {
  const isGrid = view === "grid";
  const finished = seasons.filter((s) => isCompletedStatus(s.log.status)).length;
  const summary = [
    t("mediaLogs.animeSeasonsCount", { count: String(seasons.length) }),
    finished > 0 ? t("mediaLogs.animeSeasonsFinished", { count: String(finished) }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const toggleLabel = expanded ? t("mediaLogs.animeSeasonsHide") : t("mediaLogs.animeSeasonsShow");
  const compactHeader = !isGrid || expanded;

  return (
    <Card
      className={cn(
        "relative flex w-full min-w-0 flex-col gap-2.5 rounded-[14px] border border-[var(--color-surface-border)] bg-[var(--color-dark)] p-2.5 shadow-[var(--shadow-sm)]",
        isGrid && !expanded && LOG_CARD_GRID_FIXED_HEIGHT
      )}
    >
      <div className={cn("flex min-w-0", compactHeader ? "flex-row items-start gap-3" : "flex-1 flex-col gap-2")}>
        <CoverStack seasons={seasons} grid={!compactHeader} />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <p className="line-clamp-2 min-w-0 break-words text-base font-semibold leading-snug text-[var(--color-lightest)]">
            {title}
          </p>
          <p className="text-xs text-[var(--color-light)]">{summary}</p>
          <SeasonPills seasons={seasons} t={t} />
        </div>
      </div>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className={cn(
          "flex min-h-8 w-full items-center justify-center gap-1 rounded-lg border border-[var(--color-surface-border)] px-2 py-1 text-xs font-medium text-[var(--color-light)] transition-colors hover:bg-[var(--color-mid)]/20 hover:text-[var(--color-lightest)]",
          isGrid && !expanded && "mt-auto"
        )}
      >
        {toggleLabel}
        <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 transition-transform", expanded && "rotate-180")} aria-hidden />
      </button>
      {expanded ? (
        <div
          className={cn(
            "border-t border-[var(--color-surface-border)] pt-2.5",
            isGrid ? cn(LOG_LIST_CARD_GRID_MULTI, "items-start") : LOG_LIST_CARD_GRID
          )}
        >
          {seasons.map((season) => (
            <div key={season.log.id} className="min-w-0">
              {renderSeason(season)}
            </div>
          ))}
        </div>
      ) : null}
    </Card>
  );
}
