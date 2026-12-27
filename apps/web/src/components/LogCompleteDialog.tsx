import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { motion, useIsPresent } from "framer-motion";
import { Calendar, Clock, Download, Loader2, Share2, Trophy, X } from "lucide-react";
import { toast } from "sonner";
import {
  COMPLETED_STATUSES,
  DEFAULT_BOARD_GAME_SESSION_DURATION_HOURS,
  IN_PROGRESS_STATUSES,
  SPEND_TRACKED_MEDIA_TYPES,
  type BoardGameMatch,
  type BoardGameSessionDurationHours,
} from "@geeklogs/shared";
import type { LogCompleteState } from "@/components/ItemReviewForm";
import { StarRating } from "@/components/StarRating";
import { Logo, getLogoSrc } from "@/components/Logo";
import { useLocale } from "@/contexts/LocaleContext";
import { useTheme } from "@/contexts/ThemeContext";
import { useAndroidOverlayBack } from "@/hooks/useAndroidOverlayBack";
import { isCapacitorNative } from "@/lib/androidOverlayBack";
import { overlayVariants, modalContentVariants } from "@/lib/animations";
import { boardGameOwnershipFromBooleans } from "@/lib/boardGameOwnership";
import { boardGameSessionDurationLabel } from "@/lib/boardGameSessionDuration";
import { triggerImpact } from "@/lib/capacitorHaptics";
import { computeArtworkAmbient, loadCanvasSafeImage, loadImage, type ArtworkAmbient } from "@/lib/canvasImage";
import {
  artworkCanvasCandidates,
  artworkMaxRenderSize,
  artworkProxyUrl,
  artworkShape,
  resolveCompletionArtwork,
  type CompletionArtwork,
} from "@/lib/completionArtwork";
import { showErrorToast } from "@/lib/errorToast";
import { gradeToStars } from "@/lib/gradeStars";
import {
  renderLogCompleteShareImage,
  type ShareMetaChip,
  type SharePlayerRow,
  type StatusTone,
} from "@/lib/logCompleteShareImage";
import { getMediaBadgeIcon } from "@/lib/mediaBadgeIcons";
import { canShareImageFiles, shareImageFile } from "@/lib/shareImageFile";
import { getStatusLabel } from "@/lib/statusLabel";
import { cn } from "@/lib/utils";

interface LogCompleteDialogProps {
  state: LogCompleteState;
  /** Board-game session being shared: replaces the status/review with the match result. */
  match?: BoardGameMatch | null;
  onClose: () => void;
}

function isSameLocalDay(iso: string): boolean {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
}

type NaturalSize = { width: number; height: number };

function statusTone(status: string | null | undefined): StatusTone {
  if (!status) return "neutral";
  if ((COMPLETED_STATUSES as readonly string[]).includes(status)) return "completed";
  if ((IN_PROGRESS_STATUSES as readonly string[]).includes(status)) return "inProgress";
  return "dropped";
}

const STATUS_CHIP_CLASS: Record<StatusTone, { dark: string; light: string }> = {
  completed: {
    dark: "bg-emerald-400/15 text-emerald-300 ring-emerald-400/30",
    light: "bg-emerald-500/12 text-emerald-700 ring-emerald-600/25",
  },
  inProgress: {
    dark: "bg-amber-400/15 text-amber-300 ring-amber-400/30",
    light: "bg-amber-500/15 text-amber-800 ring-amber-600/25",
  },
  dropped: {
    dark: "bg-red-400/15 text-red-300 ring-red-400/30",
    light: "bg-red-500/12 text-red-700 ring-red-600/25",
  },
  neutral: {
    dark: "bg-white/10 text-zinc-200 ring-white/15",
    light: "bg-slate-900/[0.06] text-slate-700 ring-slate-900/10",
  },
};

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia(query).matches : false
  );
  useEffect(() => {
    const mq = window.matchMedia(query);
    const update = () => setMatches(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, [query]);
  return matches;
}

function useElementSize<T extends HTMLElement>(): [React.RefObject<T>, NaturalSize | null] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState<NaturalSize | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const r = el.getBoundingClientRect();
      setSize((prev) =>
        prev && Math.abs(prev.width - r.width) < 0.5 && Math.abs(prev.height - r.height) < 0.5
          ? prev
          : { width: r.width, height: r.height }
      );
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

/**
 * Display + canvas pipeline for the artwork:
 * - `displaySrc` is the provider's best variant; on load error it retries once through the proxy.
 * - `canvasImage` is a CORS-clean copy (direct when the CDN allows it, else via the proxy) used for the
 *   ambient backdrop and the share PNG. `undefined` while loading, `null` when unavailable.
 */
function useCompletionArtwork(artwork: CompletionArtwork | null) {
  const [displaySrc, setDisplaySrc] = useState<string | null>(artwork?.src ?? null);
  const [status, setStatus] = useState<"loading" | "loaded" | "error">(artwork ? "loading" : "error");
  const [natural, setNatural] = useState<NaturalSize | null>(null);
  const [canvasImage, setCanvasImage] = useState<HTMLImageElement | null | undefined>(artwork ? undefined : null);
  const [ambient, setAmbient] = useState<ArtworkAmbient | null>(null);

  useEffect(() => {
    setDisplaySrc(artwork?.src ?? null);
    setStatus(artwork ? "loading" : "error");
    setNatural(null);
    setAmbient(null);
    setCanvasImage(artwork ? undefined : null);
    if (!artwork) return;
    let cancelled = false;
    void loadCanvasSafeImage(artworkCanvasCandidates(artwork)).then((img) => {
      if (cancelled) return;
      setCanvasImage(img);
      setAmbient(img ? computeArtworkAmbient(img) : null);
      if (img) setNatural((prev) => prev ?? { width: img.naturalWidth, height: img.naturalHeight });
    });
    return () => {
      cancelled = true;
    };
  }, [artwork]);

  const onLoad = useCallback((e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      setNatural({ width: img.naturalWidth, height: img.naturalHeight });
      setStatus("loaded");
    } else {
      setStatus("error");
    }
  }, []);

  const onError = useCallback(() => {
    if (artwork && displaySrc === artwork.src && !/^(?:data|blob):/i.test(artwork.src)) {
      setDisplaySrc(artworkProxyUrl(artwork.src));
      return;
    }
    setStatus("error");
  }, [artwork, displaySrc]);

  return { displaySrc, status, natural, canvasImage, ambient, onLoad, onError };
}

/** Plain element on native (animated layers render as black rectangles in some WebViews); motion on web. */
function Animated({
  native,
  kind,
  className,
  style,
  onClick,
  children,
  ...aria
}: {
  native: boolean;
  kind: "overlay" | "card";
  className?: string;
  style?: CSSProperties;
  onClick?: (e: React.MouseEvent) => void;
  children: ReactNode;
  role?: string;
  "aria-modal"?: boolean;
  "aria-labelledby"?: string;
}) {
  if (native) {
    const Tag = kind === "card" ? "article" : "div";
    return (
      <Tag className={className} style={style} onClick={onClick} {...aria}>
        {children}
      </Tag>
    );
  }
  const Tag = kind === "card" ? motion.article : motion.div;
  return (
    <Tag
      className={className}
      style={style}
      onClick={onClick}
      variants={kind === "card" ? modalContentVariants : overlayVariants}
      initial="initial"
      animate="animate"
      exit="exit"
      {...aria}
    >
      {children}
    </Tag>
  );
}

/** Stacked layout keeps a top gutter so the share/close buttons never sit on the artwork. */
const STACKED_PAD = { top: 60, x: 20, bottom: 22 };
const SIDE_PAD = { top: 32, x: 32, bottom: 32 };

export function LogCompleteDialog({ state, match = null, onClose }: LogCompleteDialogProps) {
  const isPresent = useIsPresent();
  useAndroidOverlayBack(isPresent, onClose);
  const { t, locale } = useLocale();
  const { colorScheme } = useTheme();
  const isLight = colorScheme === "light";
  const [native] = useState(() => isCapacitorNative());
  const isDesktop = useMediaQuery("(min-width: 768px)");

  const { image, title, grade, status, review, own, wantToBuy, sold, matchesPlayed, mediaType } = state;
  const artworkSource = useMemo(() => resolveCompletionArtwork(image, mediaType), [image, mediaType]);
  const art = useCompletionArtwork(artworkSource);

  const tone: StatusTone = match ? "completed" : statusTone(status);
  const statusLabel = match
    ? t("boardGameMatchComplete.sessionLogged")
    : status
      ? getStatusLabel(t, status, mediaType)
      : t("logComplete.logged");
  const stars = grade != null ? gradeToStars(grade) : null;
  const reviewText = match ? "" : (review?.trim() ?? "");
  const footerText = t("logComplete.loggedWith", { app: t("app.name") });
  const placeholderGlyph = getMediaBadgeIcon(mediaType ?? "boardgames");

  const matchInfo = useMemo(() => {
    if (!match) return null;
    const played = new Date(match.playedAt);
    const date = isSameLocalDay(match.playedAt)
      ? t("boardGameMatches.today")
      : Number.isNaN(played.getTime())
        ? match.playedAt
        : played.toLocaleDateString(locale, { year: "numeric", month: "short", day: "numeric" });
    const hours = (match.durationHours ?? DEFAULT_BOARD_GAME_SESSION_DURATION_HOURS) as BoardGameSessionDurationHours;
    const players: SharePlayerRow[] = match.players
      .filter((p) => p.name.trim() !== "")
      .map((p) => ({
        name: p.name.trim(),
        score: p.score != null ? `${p.score} ${t("boardGameMatches.points")}` : null,
        winner: p.winner,
      }));
    return { date, duration: boardGameSessionDurationLabel(hours, t), players };
  }, [match, locale, t]);

  const meta = useMemo(() => {
    const items: ShareMetaChip[] = [];
    if (matchInfo) {
      items.push({ label: matchInfo.date, icon: "calendar" });
      if (matchInfo.duration) items.push({ label: matchInfo.duration, icon: "clock" });
      if (matchesPlayed != null && matchesPlayed > 0) {
        items.push({ label: `${t("itemReviewForm.matchesPlayed")}: ${matchesPlayed}` });
      }
      return items;
    }
    const tracksOwnership = mediaType != null && (SPEND_TRACKED_MEDIA_TYPES as readonly string[]).includes(mediaType);
    if (tracksOwnership && (own != null || wantToBuy != null || sold != null)) {
      const mode = boardGameOwnershipFromBooleans(own, wantToBuy, sold);
      items.push({
        label:
          mode === "wantToBuy"
            ? t("itemReviewForm.wantToBuy")
            : mode === "own"
              ? t("itemReviewForm.own")
              : mode === "sold"
                ? t("itemReviewForm.sold")
                : t("itemReviewForm.doNotOwn"),
      });
    }
    if (mediaType === "boardgames" && matchesPlayed != null && matchesPlayed > 0) {
      items.push({ label: `${t("itemReviewForm.matchesPlayed")}: ${matchesPlayed}` });
    }
    return items;
  }, [matchInfo, mediaType, own, wantToBuy, sold, matchesPlayed, t]);

  const aspect = art.natural ? art.natural.width / art.natural.height : (artworkSource?.expectedAspect ?? 2 / 3);
  const shape = artworkShape(aspect);
  const hasArtwork = artworkSource != null && art.status !== "error";
  /** Side-by-side on desktop for posters/boxes; landscape art reads better full-width above the text. */
  const sideBySide = isDesktop && shape !== "landscape";

  const pad = sideBySide ? SIDE_PAD : STACKED_PAD;
  /**
   * Stacked stage height follows the artwork: full card width for wide art, capped by the viewport
   * for posters. `cqw` resolves against the card (an inline-size container) before the image loads,
   * so the expected aspect reserves the right space and nothing jumps.
   */
  const dpr = typeof window !== "undefined" ? window.devicePixelRatio : 1;
  const renderCap = artworkMaxRenderSize(art.natural, dpr);
  const fitHeight = `calc((100cqw - ${pad.x * 2}px) / ${aspect.toFixed(4)} + ${pad.top + pad.bottom}px)`;
  // A match result needs room for its player list, so the artwork yields more of the card.
  const stageBounds = match ? { min: "min(150px, 24dvh)", max: "min(34dvh, 380px)" } : { min: "min(200px, 34dvh)", max: "min(52dvh, 560px)" };
  const stackedStageHeight = hasArtwork
    ? `clamp(${stageBounds.min}, ${renderCap ? `min(${fitHeight}, ${renderCap.maxHeight + pad.top + pad.bottom}px)` : fitHeight}, ${stageBounds.max})`
    : match
      ? "clamp(130px, 22dvh, 190px)"
      : "clamp(170px, 30dvh, 240px)";
  const [stageRef, stageSize] = useElementSize<HTMLDivElement>();
  const artworkBox = useMemo(() => {
    if (!stageSize) return null;
    const boxW = Math.max(0, stageSize.width - pad.x * 2);
    const boxH = Math.max(0, stageSize.height - pad.top - pad.bottom);
    let w = boxW;
    let h = w / aspect;
    if (h > boxH) {
      h = boxH;
      w = h * aspect;
    }
    if (renderCap && w > renderCap.maxWidth) {
      w = renderCap.maxWidth;
      h = renderCap.maxHeight;
    }
    return { width: Math.round(w), height: Math.round(h) };
  }, [stageSize, pad, aspect, renderCap?.maxWidth, renderCap?.maxHeight]);

  // Pre-render the share PNG so the click handler can call the share sheet without long awaits
  // (Safari/WebViews drop the user-activation window otherwise).
  const [shareBlob, setShareBlob] = useState<Blob | null>(null);
  const [sharing, setSharing] = useState(false);
  const canShareFiles = useMemo(() => canShareImageFiles(), []);
  const shareContent = useMemo(
    () => ({
      title,
      statusLabel,
      statusTone: tone,
      stars,
      meta,
      review: reviewText,
      footer: footerText,
      placeholderGlyph,
      players: matchInfo?.players,
      morePlayersLabel: (count: number) => t("boardGameMatchComplete.morePlayers", { count: String(count) }),
    }),
    [title, statusLabel, tone, stars, meta, reviewText, footerText, placeholderGlyph, matchInfo, t]
  );
  const buildShareBlob = useCallback(async (): Promise<Blob> => {
    const logo = await loadImage(getLogoSrc(colorScheme), false).catch(() => null);
    return renderLogCompleteShareImage({
      content: shareContent,
      artwork: art.canvasImage ?? null,
      logo,
      scheme: colorScheme,
    });
  }, [shareContent, art.canvasImage, colorScheme]);

  useEffect(() => {
    setShareBlob(null);
    if (art.canvasImage === undefined) return;
    let cancelled = false;
    void buildShareBlob()
      .then((blob) => {
        if (!cancelled) setShareBlob(blob);
      })
      .catch((err) => console.error("[log-complete] share render failed", err));
    return () => {
      cancelled = true;
    };
  }, [art.canvasImage, buildShareBlob]);

  const handleShare = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (sharing) return;
    setSharing(true);
    try {
      const blob = shareBlob ?? (await buildShareBlob());
      const safeTitle = title.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "log";
      const outcome = await shareImageFile(blob, {
        fileName: `${safeTitle.toLowerCase()}${match ? "-match" : ""}-geeklogs.png`,
        title: match ? t("boardGameMatchComplete.shareTitle", { title }) : footerText,
      });
      if (outcome === "shared") triggerImpact("light");
      if (outcome === "downloaded") toast.success(t("logComplete.imageSaved"));
    } catch (err) {
      showErrorToast(t, "E015", { originalError: err });
    } finally {
      setSharing(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const [moreBelow, setMoreBelow] = useState(false);
  const updateMoreBelow = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setMoreBelow(el.scrollHeight - el.scrollTop - el.clientHeight > 4);
  }, []);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    updateMoreBelow();
    const ro = new ResizeObserver(updateMoreBelow);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [updateMoreBelow]);

  const closeButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!native) closeButtonRef.current?.focus({ preventScroll: true });
  }, [native]);

  const ambientStyle: CSSProperties | undefined = art.ambient
    ? { backgroundImage: `url(${art.ambient.dataUrl})`, backgroundSize: "cover", backgroundPosition: "center" }
    : undefined;
  const glow = art.ambient ? `rgb(${art.ambient.rgb.join(" ")} / ${isLight ? 0.35 : 0.5})` : undefined;
  const shareBusy = sharing || (!shareBlob && art.canvasImage === undefined);

  const iconButtonClass =
    "flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black/55 text-white ring-1 ring-white/20 transition-colors hover:bg-black/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 disabled:opacity-60";

  const stage = (
    <div
      ref={stageRef}
      className={cn(
        "relative shrink-0 overflow-hidden",
        sideBySide ? "h-full w-[46%] min-w-[280px]" : "w-full"
      )}
      style={sideBySide ? undefined : { height: stackedStageHeight }}
    >
      <div
        className={cn(
          "absolute inset-0",
          !art.ambient &&
            (isLight
              ? "bg-gradient-to-br from-slate-200 via-slate-100 to-white"
              : "bg-gradient-to-br from-zinc-800 via-zinc-900 to-black")
        )}
        style={ambientStyle}
        aria-hidden
      />
      <div className={cn("absolute inset-0", isLight ? "bg-white/15" : "bg-black/30")} aria-hidden />
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background: sideBySide
            ? "linear-gradient(to right, transparent 70%, color-mix(in srgb, var(--color-dark) 55%, transparent))"
            : "linear-gradient(to top, var(--color-dark) 0%, transparent 28%)",
        }}
        aria-hidden
      />

      <div
        className="absolute inset-0 flex items-center justify-center"
        style={{ padding: `${pad.top}px ${pad.x}px ${pad.bottom}px` }}
      >
        {hasArtwork && art.displaySrc ? (
          <>
            {art.status === "loading" && artworkBox && (
              <div
                className={cn("absolute animate-pulse rounded-2xl", isLight ? "bg-slate-900/10" : "bg-white/10")}
                style={{ width: artworkBox.width, height: artworkBox.height }}
                aria-hidden
              />
            )}
            <img
              key={art.displaySrc}
              src={art.displaySrc}
              alt={title}
              crossOrigin={artworkSource?.corsEnabled || art.displaySrc !== artworkSource?.src ? "anonymous" : undefined}
              referrerPolicy="no-referrer"
              decoding="async"
              loading="eager"
              onLoad={art.onLoad}
              onError={art.onError}
              className={cn(
                "relative block rounded-xl object-contain transition-opacity duration-300 md:rounded-2xl",
                art.status === "loaded" ? "opacity-100" : "opacity-0"
              )}
              style={{
                width: artworkBox?.width,
                height: artworkBox?.height,
                boxShadow: `0 22px 50px -12px rgba(0,0,0,0.55)${glow ? `, 0 0 70px -10px ${glow}` : ""}`,
              }}
            />
          </>
        ) : (
          <div className="flex flex-col items-center gap-2 select-none" aria-hidden>
            <span className="text-6xl drop-shadow-md md:text-7xl">{placeholderGlyph}</span>
          </div>
        )}
      </div>
    </div>
  );

  const body = (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        ref={scrollRef}
        onScroll={updateMoreBelow}
        className={cn(
          "min-h-0 flex-1 overflow-y-auto overscroll-y-contain [-webkit-overflow-scrolling:touch]",
          sideBySide ? "px-8 pb-4 pt-16" : "px-5 pb-3 pt-2 sm:px-7"
        )}
      >
        <div className={cn(sideBySide && "flex min-h-full flex-col justify-center")}>
        <span
          className={cn(
            "inline-flex max-w-full items-center self-start rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] ring-1 ring-inset",
            STATUS_CHIP_CLASS[tone][isLight ? "light" : "dark"]
          )}
        >
          <span className="truncate">{statusLabel}</span>
        </span>
        <h2
          id="log-complete-title"
          className="display-title mt-3 break-words text-[1.6rem] leading-[1.12] text-[var(--color-lightest)] [overflow-wrap:anywhere] sm:text-3xl md:text-[2.1rem]"
        >
          {title}
        </h2>
        {stars != null && (
          <div className="mt-3">
            <StarRating value={stars} readOnly size="lg" showGradeText={false} />
          </div>
        )}
        {meta.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {meta.map((m) => {
              const Icon = m.icon === "calendar" ? Calendar : m.icon === "clock" ? Clock : null;
              return (
                <span
                  key={m.label}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-mid)]/20 px-2.5 py-1 text-xs font-medium text-[var(--color-light)]"
                >
                  {Icon && <Icon className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden />}
                  {m.label}
                </span>
              );
            })}
          </div>
        )}
        {matchInfo && matchInfo.players.length > 0 && (
          <ul className="m-0 mt-4 flex list-none flex-col gap-1.5 p-0 sm:gap-2">
            {matchInfo.players.map((p, i) => (
              <li
                key={`${p.name}-${i}`}
                className={cn(
                  "flex min-h-[40px] items-center justify-between gap-3 rounded-xl px-3.5 py-1.5 ring-1 ring-inset sm:min-h-[44px] sm:py-2",
                  p.winner
                    ? "bg-gradient-to-r from-amber-500/15 to-amber-500/[0.02] ring-amber-400/40"
                    : "bg-[var(--color-mid)]/10 ring-[var(--color-mid)]/20"
                )}
              >
                <span className="min-w-0 truncate text-sm font-medium text-[var(--color-lightest)]">{p.name}</span>
                <span className="flex shrink-0 items-center gap-2">
                  {p.score != null && (
                    <span className="text-xs tabular-nums text-[var(--color-light)] sm:text-sm">{p.score}</span>
                  )}
                  {p.winner && (
                    <Trophy className="h-4 w-4 text-amber-400" aria-label={t("boardGameMatches.winner")} />
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
        {reviewText !== "" && (
          <p className="mt-4 whitespace-pre-wrap break-words border-l-2 border-[var(--btn-gradient-start)]/60 pl-3 text-[0.9rem] leading-relaxed text-[var(--color-light)] [overflow-wrap:anywhere] md:text-[0.95rem]">
            {reviewText}
          </p>
        )}
        </div>
      </div>
      <div
        className={cn(
          "pointer-events-none relative z-[1] -mt-10 h-10 shrink-0 bg-gradient-to-t from-[var(--color-dark)] to-transparent transition-opacity duration-200",
          moreBelow ? "opacity-100" : "opacity-0"
        )}
        aria-hidden
      />
      <div
        className={cn(
          "flex shrink-0 items-center gap-2.5 border-t border-[var(--color-mid)]/25 py-3",
          sideBySide ? "px-8 pb-5" : "px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-7"
        )}
      >
        <Logo alt="" aria-hidden className="h-7 w-auto shrink-0 opacity-90" />
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-[var(--color-light)] sm:text-sm">
          {footerText}
        </span>
      </div>
    </div>
  );

  return (
    <Animated
      native={native}
      kind="overlay"
      role="dialog"
      aria-modal
      aria-labelledby="log-complete-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex h-[100dvh] items-center justify-center overflow-hidden overscroll-contain pt-[max(0.75rem,env(safe-area-inset-top))] pr-[max(0.75rem,env(safe-area-inset-right))] pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] sm:p-6"
    >
      <div
        className={cn(
          "pointer-events-none absolute inset-0",
          !art.ambient && (isLight ? "bg-slate-100" : "bg-zinc-950")
        )}
        style={ambientStyle}
        aria-hidden
      />
      <div
        className={cn("pointer-events-none absolute inset-0", isLight ? "bg-white/70" : "bg-black/65")}
        aria-hidden
      />

      <Animated
        native={native}
        kind="card"
        onClick={(e) => e.stopPropagation()}
        className={cn(
          "relative flex max-h-full min-h-0 w-full overflow-hidden rounded-[28px] bg-[var(--color-dark)] text-[var(--color-lightest)] ring-1",
          isLight ? "ring-slate-900/10" : "ring-white/10",
          sideBySide
            ? "h-[min(640px,100%)] max-w-[900px] flex-row"
            : cn("flex-col [container-type:inline-size]", isDesktop ? "max-w-[620px]" : "max-w-[440px]")
        )}
        style={{
          boxShadow: `0 30px 90px -20px rgba(0,0,0,${isLight ? 0.3 : 0.7})${glow ? `, 0 0 120px -40px ${glow}` : ""}`,
        }}
      >
        {stage}
        {body}
        <div className="absolute right-3 top-3 z-10 flex items-center gap-2">
          <button
            type="button"
            onClick={handleShare}
            disabled={sharing}
            aria-busy={shareBusy}
            aria-label={canShareFiles ? t("common.share") : t("logComplete.saveImage")}
            title={canShareFiles ? t("common.share") : t("logComplete.saveImage")}
            className={iconButtonClass}
          >
            {shareBusy ? (
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
            ) : canShareFiles ? (
              <Share2 className="h-5 w-5" aria-hidden />
            ) : (
              <Download className="h-5 w-5" aria-hidden />
            )}
          </button>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            title={t("common.close")}
            className={iconButtonClass}
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
      </Animated>
    </Animated>
  );
}
