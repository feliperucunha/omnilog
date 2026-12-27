import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Check, Loader2, MoreHorizontal, Pencil, Plus, Repeat, Tag, Trash2 } from "lucide-react";
import { MotionLink } from "@/components/MotionLink";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { BookPagesBadge } from "@/components/BookPagesBadge";
import { DaysSinceBadge } from "@/components/DaysSinceBadge";
import { GamePlatformIcon } from "@/components/GamePlatformIcon";
import { GenreBadges } from "@/components/GenreBadges";
import { ItemImage } from "@/components/ItemImage";
import { OverflowMarquee } from "@/components/OverflowMarquee";
import { StarRating } from "@/components/StarRating";
import type { LogViewMode } from "@/lib/logViewPreference";
import { formatTimeToFinish } from "@/lib/formatDuration";
import { formatLogScopeLabel, getLogCardDisplay } from "@/lib/logDisplay";
import { logStatusBadgeClass, logStatusRailClass, getSeriesAirState } from "@/lib/logStatusColors";
import { gradeToStars } from "@/lib/gradeStars";
import {
  LOG_CARD_ACTION_COLUMN,
  LOG_CARD_ACTION_COLUMN_GRID,
  LOG_CARD_COMPACT_FIXED_HEIGHT,
  LOG_CARD_COMPACT_IMAGE_HEIGHT,
  LOG_CARD_COMPACT_MIN_HEIGHT,
  LOG_CARD_EDIT_BUTTON,
  LOG_CARD_EDIT_BUTTON_GRID,
  LOG_CARD_GRID_FIXED_HEIGHT,
  LOG_CARD_GRID_IMAGE_HEIGHT,
  LOG_CARD_GRID_MIN_HEIGHT,
} from "@/lib/logCardLayout";
import { itemDetailPath } from "@/lib/itemRoutes";
import { getStatusLabel } from "@/lib/statusLabel";
import { formatBoardGameWeight } from "@/lib/boardGameWeight";
import { tapScale, tapTransition } from "@/lib/animations";
import type { MediaType, Log } from "@geeklogs/shared";
import { COMPLETED_STATUSES, LOG_STATUS_OPTIONS } from "@geeklogs/shared";
import { cn } from "@/lib/utils";
import { hasLivePlayDraft } from "@/lib/boardGamePlay";
import type { Locale, TFunction } from "@/contexts/LocaleContext";

const cardShadow: CSSProperties = { boxShadow: "var(--shadow-card)" };

const SCORE_SOURCE_LABELS: Partial<Record<MediaType, string>> = {
  movies: "IMDB",
  tv: "IMDB",
  anime: "MAL",
  manga: "MAL",
  games: "RAWG",
};

const EPISODE_TYPES: MediaType[] = ["tv", "anime"];
const CHAPTER_TYPES: MediaType[] = ["manga", "comics"];

function getProgress(log: Log): { field: "episode" | "chapter" | "volume"; value: number; labelKey: string } {
  if (EPISODE_TYPES.includes(log.mediaType))
    return { field: "episode", value: log.episode ?? 0, labelKey: "itemReviewForm.episode" };
  if (CHAPTER_TYPES.includes(log.mediaType))
    return { field: "chapter", value: log.chapter ?? 0, labelKey: "itemReviewForm.chapter" };
  return { field: "volume", value: log.volume ?? 0, labelKey: "itemReviewForm.volume" };
}

function listBorderClass(log: Log, compact: boolean): string {
  if (compact) return "border border-[var(--color-mid)]/25";
  return logStatusRailClass(log.status);
}

/** Dashboard cards open the edit form; public profile cards still link to item detail. */
function LogCardTapArea({
  log,
  readOnly,
  onEdit,
  className,
  children,
}: {
  log: Log;
  readOnly: boolean;
  onEdit: (log: Log, tab: "review" | "matches" | "market") => void;
  className?: string;
  children: ReactNode;
}) {
  if (readOnly) {
    return <div className={className}>{children}</div>;
  }
  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onEdit(log, "review");
    }
  };
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onEdit(log, "review")}
      onKeyDown={handleKeyDown}
      className={cn(
        className,
        "min-w-0 cursor-pointer text-left [touch-action:manipulation] active:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-mid)]"
      )}
    >
      {children}
    </div>
  );
}

function statusBadgeClass(log: Log): string {
  return logStatusBadgeClass(log.status);
}

export type MediaLogCardProps = {
  log: Log;
  embedded: boolean;
  readOnly: boolean;
  view: LogViewMode;
  mediaType: MediaType;
  showCollectionOwnershipFilters: boolean;
  hasProgressButton: boolean;
  deletingId: string | null;
  incrementingId: string | null;
  statusChangingId: string | null;
  expansionToggle?: ReactNode;
  expansionContent?: ReactNode;
  expansionExpanded?: boolean;
  minimal?: boolean;
  onViewReview: (logId: string) => void;
  onIncrement: (log: Log, field: "episode" | "chapter" | "volume") => void;
  onStatusChange: (log: Log, status: string) => void | Promise<void>;
  onEdit: (log: Log, tab: "review" | "matches" | "market") => void;
  onDelete?: (logId: string) => void | Promise<void>;
  t: TFunction;
  locale: Locale;
};

function LogImageOverlays({
  log,
  t,
  compact,
  grid,
}: {
  log: Log;
  t: TFunction;
  compact: boolean;
  grid: boolean;
}) {
  const sourceLabel = SCORE_SOURCE_LABELS[log.mediaType];
  const showScore = sourceLabel != null && typeof log.apiScore === "number" && log.apiScore > 0;
  const weightLabel =
    log.mediaType === "boardgames" && log.averageWeight != null && log.averageWeight > 0
      ? formatBoardGameWeight(log.averageWeight)
      : null;
  const showWeight = weightLabel != null;
  const badge = statusBadgeClass(log);
  const pos = compact
    ? "top-1 right-1 text-[8px] sm:text-[9px]"
    : grid
      ? "top-1 right-1 text-[8px] sm:text-[9px]"
      : "top-1 right-1 sm:top-1.5 sm:right-1.5 text-[9px] sm:text-[10px]";

  return (
    <>
      {showScore && (
        <span
          className={cn(
            "absolute z-10 rounded bg-black/85 px-1 py-0.5 font-semibold text-yellow-300 whitespace-nowrap",
            pos
          )}
          title={`${sourceLabel} ${log.apiScore!.toFixed(1)} / 10`}
        >
          {sourceLabel} {log.apiScore!.toFixed(1)}
        </span>
      )}
      {!showScore && showWeight && (
        <span
          className={cn(
            "absolute z-10 rounded bg-black/85 px-1 py-0.5 font-semibold text-yellow-300 whitespace-nowrap",
            pos
          )}
          title={weightLabel!}
        >
          {weightLabel}
        </span>
      )}
      {log.status && (
        <span
          className={cn(
            "absolute bottom-1 right-1 z-10 rounded px-1 py-0.5 font-medium sm:bottom-1.5 sm:right-1.5",
            compact ? "text-[8px] sm:text-[9px]" : grid ? "max-w-[calc(100%-0.25rem)] truncate text-[8px] md:bottom-0.5 md:right-0.5 md:px-1 md:py-px md:text-[7px]" : "text-[9px] sm:text-[10px] whitespace-nowrap",
            !grid && "whitespace-nowrap",
            badge
          )}
          title={getStatusLabel(t, log.status, log.mediaType)}
        >
          {getStatusLabel(t, log.status, log.mediaType)}
        </span>
      )}
    </>
  );
}

function LogMetaRow({
  log,
  display,
  scopeLabel,
  mediaType,
  showCollectionOwnershipFilters,
  t,
  locale,
  compact,
  grid,
  hideStars = false,
}: {
  log: Log;
  display: ReturnType<typeof getLogCardDisplay>;
  scopeLabel: string | null;
  mediaType: MediaType;
  showCollectionOwnershipFilters: boolean;
  t: TFunction;
  locale: Locale;
  compact: boolean;
  grid: boolean;
  hideStars?: boolean;
}) {
  const badgeSize = compact
    ? "rounded-full border border-[var(--color-mid)]/30 bg-[var(--color-mid)]/20 px-1.5 py-px text-[8px] font-medium text-[var(--color-lightest)] whitespace-nowrap sm:text-[9px]"
    : grid
      ? "max-w-full whitespace-normal break-words rounded-full border border-[var(--color-mid)]/30 bg-[var(--color-mid)]/20 px-1.5 py-px text-[11px] font-medium leading-snug text-[var(--color-lightest)]"
      : "rounded-full border border-[var(--color-mid)]/30 bg-[var(--color-mid)]/20 px-2 py-0.5 text-[10px] font-medium text-[var(--color-lightest)] whitespace-nowrap";
  const textSize = compact ? "text-[8px] sm:text-[9px]" : grid ? "max-w-full break-words text-[11px] leading-snug" : "text-[10px] sm:text-xs";
  const tvBadgeSize =
    compact || grid
      ? "max-w-[4.25rem] truncate rounded-full px-1.5 py-px text-[8px] font-medium whitespace-nowrap sm:text-[9px]"
      : "rounded-full px-1.5 py-px text-[8px] font-medium whitespace-nowrap sm:text-[9px]";
  const useCompactBadges = compact || grid;

  return (
    <div
      className={cn(
        "flex min-w-0 flex-wrap items-center",
        compact ? "gap-1" : "gap-1.5"
      )}
    >
      {!hideStars && display.grade != null ? (
        <StarRating
          value={gradeToStars(display.grade)}
          readOnly
          size="sm"
          className={grid ? "shrink-0 origin-left scale-[0.88]" : undefined}
        />
      ) : !hideStars ? (
        <span className={cn("text-[var(--color-light)]", grid && "text-[8px]")}>—</span>
      ) : null}
      {scopeLabel ? <span className={badgeSize}>{scopeLabel}</span> : null}
      <GenreBadges genres={log.genres} maxCount={1} compact={useCompactBadges} />
      {log.mediaType === "games" && log.gamePlatform?.trim() ? (
        <span className="inline-flex shrink-0" title={log.gamePlatform}>
          <GamePlatformIcon platform={log.gamePlatform} />
        </span>
      ) : null}
      {(log.mediaType === "tv" || log.mediaType === "movies" || log.mediaType === "anime") && log.networks?.[0] && (
        <span className={cn(badgeSize, "border-0 bg-[var(--color-mid)]/30")}>{log.networks[0]}</span>
      )}
      {log.rewatchCount != null && log.rewatchCount > 0 ? (
        <span
          className={cn(badgeSize, "inline-flex shrink-0 items-center gap-0.5")}
          title={t("mediaLogs.rewatchedTimes", { count: String(log.rewatchCount) })}
          aria-label={t("mediaLogs.rewatchedTimes", { count: String(log.rewatchCount) })}
        >
          <Repeat className="size-2.5" aria-hidden />
          {log.rewatchCount}×
        </span>
      ) : null}
      {log.mediaType === "tv" && (() => {
        const air = getSeriesAirState(log.tvStatus);
        if (air === "ongoing") {
          return (
            <span className={cn(tvBadgeSize, "border border-amber-400/30 bg-amber-500/20 text-amber-200")}>
              {t("mediaLogs.tvOngoing")}
            </span>
          );
        }
        if (air === "ended") {
          return (
            <span className={cn(tvBadgeSize, "border border-emerald-500/30 bg-emerald-600/20 text-emerald-200")}>
              {t("mediaLogs.tvEnded")}
            </span>
          );
        }
        return null;
      })()}
      {log.mediaType === "books" && (
        <BookPagesBadge
          pagesCount={log.pagesCount}
          className={useCompactBadges ? "max-w-[4.25rem] truncate px-1.5 py-px text-[8px]" : undefined}
        />
      )}
      {log.mediaType === "boardgames" && (() => {
        const min = typeof log.playersMin === "number" && log.playersMin > 0 ? log.playersMin : null;
        const max = typeof log.playersMax === "number" && log.playersMax > 0 ? log.playersMax : null;
        return (
          <>
            {min != null || max != null ? (
              <span className={badgeSize}>
                {min != null && max != null && min !== max
                  ? t("mediaLogs.boardgamePlayersBadgeRange", { min: String(min), max: String(max) })
                  : t("mediaLogs.boardgamePlayersBadgeSingle", { count: String(min ?? max) })}
              </span>
            ) : null}
            <DaysSinceBadge updatedAt={log.updatedAt} />
            {log.expansionOfTitle?.trim() ? (
              <span className={badgeSize} title={log.expansionOfTitle}>
                {t("mediaLogs.expansionBadge", { title: log.expansionOfTitle })}
              </span>
            ) : null}
          </>
        );
      })()}
      {(() => {
        const duration = log.startedAt && log.completedAt ? formatTimeToFinish(log.startedAt, log.completedAt, locale) : "";
        return duration ? (
          <span className={cn(textSize, "text-[var(--color-light)]")}>{t("dashboard.finishedIn", { duration })}</span>
        ) : null;
      })()}
      {showCollectionOwnershipFilters &&
        (log.own === true ||
          log.wantToBuy === true ||
          (mediaType === "boardgames" && log.matchesPlayed != null && log.matchesPlayed > 0)) && (
          <>
            {log.own === true && <span className={cn(textSize, "text-[var(--color-light)]")}>{t("itemReviewForm.own")}</span>}
            {log.wantToBuy === true && (
              <span className={cn(textSize, "text-[var(--color-light)]")}>{t("itemReviewForm.wantToBuy")}</span>
            )}
            {mediaType === "boardgames" && log.matchesPlayed != null && log.matchesPlayed > 0 && (
              <span className={cn(textSize, "text-[var(--color-light)]")}>
                {t("itemReviewForm.matchesPlayed")}: {log.matchesPlayed}
              </span>
            )}
          </>
        )}
    </div>
  );
}

function LogProgressLine({
  log,
  hasProgressButton,
  t,
  compact,
  grid,
  className,
}: {
  log: Log;
  hasProgressButton: boolean;
  t: TFunction;
  compact: boolean;
  grid: boolean;
  className?: string;
}) {
  const isCompleted = log.status != null && (COMPLETED_STATUSES as readonly string[]).includes(log.status);
  if (!hasProgressButton || isCompleted) return null;

  const isEpisodeMedia = (EPISODE_TYPES as readonly MediaType[]).includes(log.mediaType);
  if (isEpisodeMedia) {
    const seasonValue = log.season ?? 0;
    const episodeValue = log.episode ?? 0;
    if (episodeValue <= 0 && seasonValue <= 0) return null;
    const label =
      seasonValue > 0
        ? t("mediaLogs.tvSeasonEpisode", { season: String(seasonValue), episode: String(episodeValue) })
        : t("mediaLogs.tvEpisodeOnly", { episode: String(episodeValue) });
    return (
      <span className={cn("min-w-0 break-words text-[var(--color-light)]", compact || grid ? "text-[11px]" : "text-xs", className)}>
        {label}
      </span>
    );
  }
  const p = getProgress(log);
  return (
    <span className={cn("text-[var(--color-light)]", compact || grid ? "text-[9px] sm:text-[10px]" : "text-xs", className)}>
      {t(p.labelKey)}: {p.value}
    </span>
  );
}

function LogReviewBlock({
  log,
  display,
  compact,
  grid,
  onViewReview,
  t,
}: {
  log: Log;
  display: ReturnType<typeof getLogCardDisplay>;
  compact: boolean;
  grid: boolean;
  onViewReview: (logId: string) => void;
  t: TFunction;
}) {
  const review = display.review?.trim() ?? "";
  const reviewRef = useRef<HTMLParagraphElement>(null);
  const [clamped, setClamped] = useState(false);

  useLayoutEffect(() => {
    const el = reviewRef.current;
    if (!el) return;
    setClamped(el.scrollHeight > el.clientHeight + 1);
  }, [review, compact, grid]);

  if (!review) return null;

  return (
    <div className="flex w-full min-w-0 flex-col items-start gap-0.5">
      <p
        ref={reviewRef}
        className={cn(
          "w-full min-w-0 break-words text-[var(--color-light)]",
          compact ? "line-clamp-2 text-[10px]" : "line-clamp-1 text-[13px]"
        )}
      >
        {review}
      </p>
      {clamped && (
        <button
          type="button"
          className="max-w-full break-words text-left text-[13px] font-medium text-[var(--color-lightest)] underline-offset-2 hover:underline"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onViewReview(log.id);
          }}
        >
          {t("social.viewMore")}
        </button>
      )}
    </div>
  );
}

type QuickActionKey =
  | "addMatch"
  | "addEpisode"
  | "addChapter"
  | "addVolume"
  | "editLog"
  | "listForSale"
  | "removeLog";

const QUICK_ACTIONS_BY_TYPE: Record<MediaType, QuickActionKey[]> = {
  boardgames: ["addMatch", "editLog", "listForSale", "removeLog"],
  movies: ["editLog", "removeLog"],
  tv: ["addEpisode", "editLog", "removeLog"],
  games: ["editLog", "removeLog"],
  books: ["editLog", "removeLog"],
  anime: ["addEpisode", "editLog", "removeLog"],
  manga: ["addChapter", "addVolume", "editLog", "removeLog"],
  comics: ["editLog", "removeLog"],
};

function LogActions({
  log,
  readOnly,
  view,
  mediaType,
  deletingId,
  incrementingId,
  statusChangingId,
  onIncrement,
  onStatusChange,
  onEdit,
  onDelete,
  t,
  inline = false,
  hideInlinePrimary = false,
}: {
  log: Log;
  readOnly: boolean;
  view: LogViewMode;
  mediaType: MediaType;
  deletingId: string | null;
  incrementingId: string | null;
  statusChangingId: string | null;
  onIncrement: (log: Log, field: "episode" | "chapter" | "volume") => void;
  onStatusChange: (log: Log, status: string) => void | Promise<void>;
  onEdit: (log: Log, tab: "review" | "matches" | "market") => void;
  onDelete?: (logId: string) => void | Promise<void>;
  t: TFunction;
  inline?: boolean;
  hideInlinePrimary?: boolean;
}) {
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [deletingConfirm, setDeletingConfirm] = useState(false);

  if (readOnly) return null;

  const actions = QUICK_ACTIONS_BY_TYPE[mediaType];
  const showMatch = mediaType === "boardgames";
  const livePlay = showMatch && hasLivePlayDraft(log.id);
  const currentStatus = log.status ?? log.listType ?? null;
  const busy = deletingId === log.id || incrementingId === log.id || statusChangingId === log.id;

  const runAction = (key: QuickActionKey) => {
    switch (key) {
      case "addMatch":
        onEdit(log, "matches");
        break;
      case "addEpisode":
        onIncrement(log, "episode");
        break;
      case "addChapter":
        onIncrement(log, "chapter");
        break;
      case "addVolume":
        onIncrement(log, "volume");
        break;
      case "editLog":
        onEdit(log, "review");
        break;
      case "listForSale":
        onEdit(log, "market");
        break;
      case "removeLog":
        setConfirmRemove(true);
        break;
    }
  };

  // Defer until the menu item's tap/click gesture is fully dispatched before mounting
  // the drawer/dialog. On touch, the select that runs here is followed by the browser's
  // compatibility pointer/mouse events (and the dropdown's own exit animation); if the
  // overlay mounts synchronously, one of those trailing events lands on it and dismisses
  // it instantly. Desktop mice have no such trailing phantom events.
  const selectAction = (key: QuickActionKey) => {
    window.setTimeout(() => {
      runAction(key);
    }, 0);
  };

  const actionLabel = (key: QuickActionKey): string => {
    switch (key) {
      case "addMatch":
        return livePlay ? t("mediaLogs.resumePlay") : t("mediaLogs.addMatch");
      case "addEpisode":
        return t("mediaLogs.addEpisode");
      case "addChapter":
        return t("mediaLogs.addChapter");
      case "addVolume":
        return t("mediaLogs.addVolume");
      case "editLog":
        return t("common.edit");
      case "listForSale":
        return t("mediaLogs.listForSale");
      case "removeLog":
        return t("mediaLogs.removeLog");
    }
  };

  const actionIcon = (key: QuickActionKey) => {
    switch (key) {
      case "addMatch":
      case "addEpisode":
      case "addChapter":
      case "addVolume":
        return <Plus className="h-4 w-4 shrink-0 text-[var(--color-light)]" aria-hidden />;
      case "editLog":
        return <Pencil className="h-4 w-4 shrink-0 text-[var(--color-light)]" aria-hidden />;
      case "listForSale":
        return <Tag className="h-4 w-4 shrink-0 text-[var(--color-light)]" aria-hidden />;
      case "removeLog":
        return <Trash2 className="h-4 w-4 shrink-0 text-red-400" aria-hidden />;
    }
  };

  const isGrid = view === "grid";
  const containerClass = inline
    ? "flex min-w-0 max-w-full flex-wrap items-center gap-1.5"
    : view === "compact"
      ? "flex shrink-0 items-center justify-end gap-1 border-t border-[var(--color-surface-border)]/80 p-1.5"
      : isGrid
        ? LOG_CARD_ACTION_COLUMN_GRID
        : LOG_CARD_ACTION_COLUMN;
  const triggerClass = inline
    ? "h-9 w-9 rounded-[10px] text-[var(--color-light)]"
    : view === "compact"
      ? "h-11 w-11 min-h-[44px] min-w-[44px] rounded-xl text-[var(--color-light)] hover:bg-[var(--color-mid)]/40 hover:text-[var(--color-lightest)]"
      : cn(
          isGrid ? LOG_CARD_EDIT_BUTTON_GRID : LOG_CARD_EDIT_BUTTON,
          "text-[var(--color-light)] hover:bg-[var(--color-mid)]/40 hover:text-[var(--color-lightest)] transition-colors"
        );

  return (
    <>
      <div
        className={containerClass}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {inline && !hideInlinePrimary && (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-auto min-h-9 max-w-full whitespace-normal px-2.5 py-1.5 text-left text-[13px] leading-snug"
              disabled={busy}
              onClick={() => onEdit(log, "review")}
            >
              {t("mediaLogs.log")}
            </Button>
            {showMatch && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-auto min-h-9 max-w-full whitespace-normal px-2.5 py-1.5 text-left text-[13px] leading-snug"
                disabled={busy}
                onClick={() => onEdit(log, "matches")}
              >
                {livePlay && (
                  <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-emerald-400" aria-hidden />
                )}
                {livePlay ? t("mediaLogs.resumePlay") : t("mediaLogs.addMatch")}
              </Button>
            )}
          </>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={triggerClass}
              disabled={busy}
              aria-label={t("mediaLogs.quickActionsLabel")}
            >
              {busy ? (
                <Loader2 className={cn("animate-spin", inline ? "h-4 w-4" : isGrid ? "h-3.5 w-3.5 md:h-3 md:w-3" : "h-4 w-4")} aria-hidden />
              ) : inline ? (
                <MoreHorizontal className="h-4 w-4" aria-hidden />
              ) : (
                <Pencil className={cn(isGrid ? "h-3.5 w-3.5 md:h-3 md:w-3" : "h-4 w-4")} aria-hidden />
              )}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={6} className="min-w-[11rem]">
            {actions.map((key) => {
              if (key === "addMatch" && !showMatch) return null;
              return (
                <DropdownMenuItem
                  key={key}
                  disabled={busy && key !== "removeLog"}
                  onSelect={() => selectAction(key)}
                >
                  {actionIcon(key)}
                  <span className="min-w-0 flex-1">{actionLabel(key)}</span>
                </DropdownMenuItem>
              );
            })}
            <DropdownMenuSeparator />
            {LOG_STATUS_OPTIONS[mediaType].map((s) => {
              const active = currentStatus === s;
              return (
                <DropdownMenuItem
                  key={s}
                  disabled={busy}
                  onSelect={() => {
                    window.setTimeout(() => {
                      void onStatusChange(log, s);
                    }, 0);
                  }}
                >
                  <span className="min-w-0 flex-1">{getStatusLabel(t, s, mediaType)}</span>
                  {active && <Check className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden />}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {onDelete && (
        <Dialog open={confirmRemove} onOpenChange={(open) => !open && setConfirmRemove(false)}>
          <DialogContent
            variant="compact"
            className="z-[60] sm:max-w-sm"
            overlayClassName="z-[60]"
            onClose={() => setConfirmRemove(false)}
          >
            <DialogHeader className="text-left">
              <DialogTitle className="text-[var(--color-lightest)]">{t("common.delete")}</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-[var(--color-light)]">
              {t("common.deleteLogConfirm")}
            </p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setConfirmRemove(false)}
              >
                {t("common.cancel")}
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={deletingConfirm}
                onClick={async () => {
                  setDeletingConfirm(true);
                  try {
                    await onDelete(log.id);
                    setConfirmRemove(false);
                  } catch {
                    // Parent (e.g. MediaLogs) shows toast and rethrows on delete failure
                  } finally {
                    setDeletingConfirm(false);
                  }
                }}
              >
                {deletingConfirm ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                    {t("common.deleting")}
                  </>
                ) : (
                  t("common.delete")
                )}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

export function MediaLogCard({
  log,
  readOnly,
  view,
  mediaType,
  showCollectionOwnershipFilters,
  hasProgressButton,
  deletingId,
  incrementingId,
  statusChangingId,
  expansionToggle,
  expansionContent,
  expansionExpanded = false,
  minimal = false,
  onViewReview,
  onIncrement,
  onStatusChange,
  onEdit,
  onDelete,
  t,
  locale,
}: MediaLogCardProps) {
  const display = getLogCardDisplay(log);
  const scopeLabel = formatLogScopeLabel(t, display);
  const isCompact = view === "compact";
  const isGrid = view === "grid";
  const borderClass = listBorderClass(log, isCompact);
  const detailPath = itemDetailPath(log.mediaType, log.externalId);
  const statusLabel = log.status ? getStatusLabel(t, log.status) : null;

  if (minimal) {
    return (
      <Card className="flex w-full min-w-0 items-center gap-2 rounded-xl border border-[var(--color-surface-border)] bg-[var(--color-dark)] p-2">
        <Link to={detailPath} className="shrink-0">
          <ItemImage
            src={log.image}
            alt=""
            mediaType={log.mediaType}
            boardGameSource={log.boardGameSource}
            className="h-14 w-10 overflow-hidden rounded-md bg-[var(--color-mid)]/30"
          />
        </Link>
        <div className="min-w-0 flex-1">
          <Link
            to={detailPath}
            className="block truncate text-[13px] font-semibold leading-snug text-[var(--color-lightest)] hover:underline"
          >
            {log.title}
          </Link>
          {statusLabel ? <p className="truncate text-xs text-[var(--color-light)]">{statusLabel}</p> : null}
        </div>
        {display.grade != null ? <StarRating value={gradeToStars(display.grade)} readOnly size="sm" /> : null}
      </Card>
    );
  }

  if (isCompact) {
    return (
      <Card
        className={cn(
          "relative flex flex-col overflow-hidden rounded-[14px] bg-[var(--color-dark)] p-0",
          LOG_CARD_COMPACT_MIN_HEIGHT,
          !expansionExpanded && LOG_CARD_COMPACT_FIXED_HEIGHT,
          borderClass
        )}
        style={cardShadow}
      >
        {!readOnly && deletingId === log.id && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-[var(--color-darkest)]/70">
            <Loader2 className="h-6 w-6 animate-spin text-[var(--color-light)]" />
          </div>
        )}
        <LogCardTapArea
          log={log}
          readOnly={readOnly}
          onEdit={onEdit}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          {readOnly ? (
            <MotionLink
              to={itemDetailPath(log.mediaType, log.externalId)}
              whileTap={tapScale}
              transition={tapTransition}
              className={cn("relative block w-full shrink-0 overflow-hidden", LOG_CARD_COMPACT_IMAGE_HEIGHT)}
            >
              <ItemImage
                src={log.image}
                className="h-full w-full"
                mediaType={log.mediaType}
                boardGameSource={log.boardGameSource}
              />
              <LogImageOverlays log={log} t={t} compact grid={false} />
            </MotionLink>
          ) : (
            <div className={cn("relative block w-full shrink-0 overflow-hidden", LOG_CARD_COMPACT_IMAGE_HEIGHT)}>
              <ItemImage
                src={log.image}
                className="h-full w-full"
                mediaType={log.mediaType}
                boardGameSource={log.boardGameSource}
              />
              <LogImageOverlays log={log} t={t} compact grid={false} />
            </div>
          )}
          <div className="flex min-h-0 flex-1 flex-col gap-1 p-2">
            {readOnly ? (
              <MotionLink
                to={itemDetailPath(log.mediaType, log.externalId)}
                whileTap={tapScale}
                transition={tapTransition}
                className="block min-w-0 font-semibold text-[var(--color-lightest)] no-underline hover:underline"
              >
                <OverflowMarquee className="text-xs leading-snug">{log.title}</OverflowMarquee>
              </MotionLink>
            ) : (
              <div className="block min-w-0 font-semibold text-[var(--color-lightest)]">
                <OverflowMarquee className="text-xs leading-snug">{log.title}</OverflowMarquee>
              </div>
            )}
            <LogMetaRow
              log={log}
              display={display}
              scopeLabel={scopeLabel}
              mediaType={mediaType}
              showCollectionOwnershipFilters={showCollectionOwnershipFilters}
              t={t}
              locale={locale}
              compact
              grid={false}
            />
            <LogProgressLine log={log} hasProgressButton={hasProgressButton} t={t} compact grid={false} />
            <div className="flex min-h-0 flex-1 flex-col gap-0.5">
              <LogReviewBlock
                log={log}
                display={display}
                compact
                grid={false}
                onViewReview={onViewReview}
                t={t}
              />
            </div>
          </div>
        </LogCardTapArea>
        {expansionToggle != null || expansionContent != null ? (
          <div className="border-t border-[var(--color-surface-border)]/80 px-2 py-1.5">
            {expansionToggle}
            {expansionContent != null ? <div className="mt-2">{expansionContent}</div> : null}
          </div>
        ) : null}
        <LogActions
          log={log}
          readOnly={readOnly}
          view="compact"
          mediaType={mediaType}
          deletingId={deletingId}
          incrementingId={incrementingId}
          statusChangingId={statusChangingId}
          onIncrement={onIncrement}
          onStatusChange={onStatusChange}
          onEdit={onEdit}
          onDelete={onDelete}
          t={t}
        />
      </Card>
    );
  }

  return (
    <Card
      className={cn(
        "relative flex w-full min-w-0 flex-col rounded-[14px] border border-[var(--color-surface-border)] bg-[var(--color-dark)] p-2.5 shadow-[var(--shadow-sm)]",
        isGrid && LOG_CARD_GRID_MIN_HEIGHT,
        isGrid && !expansionExpanded && LOG_CARD_GRID_FIXED_HEIGHT
      )}
    >
      {!readOnly && deletingId === log.id && (
        <div className="absolute inset-0 z-10 flex items-center justify-center rounded-[14px] bg-[var(--color-darkest)]/70">
          <Loader2 className="h-6 w-6 animate-spin text-[var(--color-light)]" />
        </div>
      )}
      <div className={cn("flex min-w-0 flex-1", isGrid ? "flex-col gap-2" : "flex-row items-start gap-3")}>
        <div className={cn("shrink-0", isGrid && "w-full")}>
          <Link to={detailPath} className="block">
            <ItemImage
              src={log.image}
              alt=""
              mediaType={log.mediaType}
              boardGameSource={log.boardGameSource}
              className={cn(
                "overflow-hidden rounded-[10px] bg-[var(--color-mid)]/30",
                isGrid ? LOG_CARD_GRID_IMAGE_HEIGHT : "h-24 w-16"
              )}
            />
          </Link>
          {!isGrid && expansionToggle != null ? (
            <div className="mt-1 flex w-16 justify-center">{expansionToggle}</div>
          ) : null}
        </div>
        <div className={cn("flex w-full min-w-0 flex-1 flex-col gap-1.5", isGrid && "min-h-0 overflow-hidden")}>
          <Link
            to={detailPath}
            className="line-clamp-2 min-w-0 break-words text-base font-semibold leading-snug text-[var(--color-lightest)] hover:underline"
          >
            {log.title}
          </Link>
          {statusLabel || display.grade != null ? (
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              {statusLabel ? (
                <span className="w-fit max-w-full whitespace-normal break-words rounded-full border border-[var(--color-surface-border)] bg-[var(--color-mid)]/25 px-2 py-0.5 text-left text-[11px] font-semibold leading-snug text-[var(--color-light)]">
                  {statusLabel}
                </span>
              ) : null}
              {display.grade != null ? (
                <StarRating value={gradeToStars(display.grade)} readOnly size="sm" />
              ) : null}
            </div>
          ) : null}
          {isGrid ? (
            <div className="flex min-w-0 flex-col gap-2 pt-0.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-auto min-h-8 w-full justify-center px-2 py-1 text-xs"
                onClick={() => onViewReview(log.id)}
              >
                {t("social.viewMore")}
              </Button>
              <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">
                <LogActions
                  inline
                  hideInlinePrimary
                  log={log}
                  readOnly={readOnly}
                  view="grid"
                  mediaType={mediaType}
                  deletingId={deletingId}
                  incrementingId={incrementingId}
                  statusChangingId={statusChangingId}
                  onIncrement={onIncrement}
                  onStatusChange={onStatusChange}
                  onEdit={onEdit}
                  onDelete={onDelete}
                  t={t}
                />
                {expansionToggle}
              </div>
            </div>
          ) : (
            <>
              <div className="flex min-w-0 flex-wrap items-start gap-x-2 gap-y-1">
                <div className="min-w-[8rem] flex-1">
                  <LogReviewBlock
                    log={log}
                    display={display}
                    compact={false}
                    grid={false}
                    onViewReview={onViewReview}
                    t={t}
                  />
                </div>
                <LogActions
                  inline
                  log={log}
                  readOnly={readOnly}
                  view="list"
                  mediaType={mediaType}
                  deletingId={deletingId}
                  incrementingId={incrementingId}
                  statusChangingId={statusChangingId}
                  onIncrement={onIncrement}
                  onStatusChange={onStatusChange}
                  onEdit={onEdit}
                  onDelete={onDelete}
                  t={t}
                />
              </div>
              <LogMetaRow
                log={log}
                display={display}
                scopeLabel={scopeLabel}
                mediaType={mediaType}
                showCollectionOwnershipFilters={showCollectionOwnershipFilters}
                t={t}
                locale={locale}
                compact={false}
                grid={false}
                hideStars
              />
              <LogProgressLine log={log} hasProgressButton={hasProgressButton} t={t} compact={false} grid={false} />
            </>
          )}
        </div>
      </div>
      {isGrid && expansionContent != null ? (
        <div className="border-t border-[var(--color-surface-border)] pt-1.5">{expansionContent}</div>
      ) : null}
      {!isGrid && expansionContent != null ? (
        <div className="mt-2 border-t border-[var(--color-surface-border)] pt-2">{expansionContent}</div>
      ) : null}
    </Card>
  );
}

