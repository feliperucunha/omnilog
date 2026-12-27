import { useEffect, useState, useCallback, useMemo } from "react";
import { Link, useParams, useSearchParams, Navigate } from "react-router-dom";
import { motion } from "framer-motion";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { apiFetch, apiFetchPublic } from "@/lib/api";
import { PublicProfileSkeleton } from "@/components/skeletons";
import {
  BoardGameRecentStatsWidget,
  type RecentBoardGameStatEntry,
} from "@/components/BoardGameRecentStatsWidget";
import { MarketListingCard } from "@/components/MarketListingCard";
import { useLocale } from "@/contexts/LocaleContext";
import { useAuth } from "@/contexts/AuthContext";
import { useMe } from "@/contexts/MeContext";
import { MEDIA_TYPES, type MediaType, type MarketListing, type MarketListingsResponse, toMediaType } from "@geeklogs/shared";
import { userStorePath } from "@/lib/userStoreRoutes";
import {
  MediaLogs,
  type CollectionListFilter,
  type MediaLogsSort,
} from "@/pages/MediaLogs";
import { OverflowMarquee } from "@/components/OverflowMarquee";
import { StickyCategoryStrip } from "@/components/StickyCategoryStrip";
import { CardViewChips } from "@/components/SegmentChip";
import { useLogViewPreference } from "@/hooks/useLogViewPreference";
import { useIsMobile } from "@/hooks/useMediaQuery";
import { defaultPublicProfileLogView, toLogCardView } from "@/lib/logViewPreference";
import { showErrorToast } from "@/lib/errorToast";
import { MARKET_LISTING_GRID } from "@/lib/logCardLayout";
import { listStaggerItemClassName, listStaggerItemVariants, listStaggerParentProps } from "@/lib/motionPolicy";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

const RESERVED_PATHS = new Set([
  "login",
  "register",
  "forgot-password",
  "reset-password",
  "onboarding",
  "search",
  "statistics",
  "about",
  "faq",
  "privacy",
  "terms",
  "tiers",
  "settings",
  "item",
  "movies",
  "tv",
  "boardgames",
  "games",
  "books",
  "anime",
  "manga",
  "comics",
  "api",
  "store",
  "my-listings",
]);

interface PublicProfileResponse {
  id: string;
  username: string | null;
  visibleMediaTypes: string[];
  logCount: number;
}

export function PublicProfile() {
  const { userId } = useParams<{ userId: string }>();
  const { t, locale } = useLocale();
  const { token } = useAuth();
  const { me } = useMe();
  const [searchParams, setSearchParams] = useSearchParams();
  const categoryParam = searchParams.get("category");
  const [profile, setProfile] = useState<PublicProfileResponse | null>(null);
  const [matchesOpen, setMatchesOpen] = useState(false);
  const isMobile = useIsMobile();
  const [logView, setLogView] = useLogViewPreference("publicProfile", true, defaultPublicProfileLogView(isMobile));
  useEffect(() => setMatchesOpen(false), [userId]);
  const [counts, setCounts] = useState<Record<MediaType, number> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [following, setFollowing] = useState(false);
  const [followLoading, setFollowLoading] = useState(false);
  const [marketListings, setMarketListings] = useState<MarketListing[]>([]);
  const [boardGameMatches, setBoardGameMatches] = useState<RecentBoardGameStatEntry[]>([]);
  const [boardGameMatchesLoading, setBoardGameMatchesLoading] = useState(false);
  const isOwnProfile = !!me?.user?.id && !!profile?.id && me.user.id === profile.id;

  const visibleTypes = profile?.visibleMediaTypes ?? [];
  const defaultCategory: MediaType = visibleTypes.length > 0 ? toMediaType(visibleTypes[0]) : "movies";
  const [selectedCategory, setSelectedCategory] = useState<MediaType>(() => {
    if (categoryParam && MEDIA_TYPES.includes(categoryParam as MediaType)) return toMediaType(categoryParam);
    return defaultCategory;
  });

  useEffect(() => {
    if (!userId || RESERVED_PATHS.has(userId)) return;
    setLoading(true);
    setError(null);
    Promise.all([
      apiFetchPublic<PublicProfileResponse>(`/users/${userId}`),
      apiFetchPublic<{ data: Record<MediaType, number> }>(`/users/${userId}/logs/counts`),
    ])
      .then(([p, countsRes]) => {
        setProfile(p);
        setCounts(countsRes.data ?? null);
        if (p.visibleMediaTypes.length > 0) {
          const validFromUrl =
            categoryParam &&
            MEDIA_TYPES.includes(categoryParam as MediaType) &&
            p.visibleMediaTypes.includes(categoryParam);
          setSelectedCategory(
            validFromUrl ? toMediaType(categoryParam) : toMediaType(p.visibleMediaTypes[0])
          );
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Could not load profile");
        setProfile(null);
        setCounts(null);
      })
      .finally(() => setLoading(false));
  }, [userId]);

  useEffect(() => {
    if (!token || !profile?.id || isOwnProfile) return;
    apiFetch<{ following: boolean }>(`/follows/status/${profile.id}`)
      .then((res) => setFollowing(res.following))
      .catch(() => {});
  }, [token, profile?.id, isOwnProfile]);

  useEffect(() => {
    if (!userId || !profile) return;
    apiFetchPublic<MarketListingsResponse>(`/users/${userId}/market/listings?limit=6`)
      .then((res) => setMarketListings(res.data ?? []))
      .catch(() => setMarketListings([]));
  }, [userId, profile?.id]);

  useEffect(() => {
    if (
      !userId ||
      !profile ||
      selectedCategory !== "boardgames" ||
      !profile.visibleMediaTypes.includes("boardgames")
    ) {
      setBoardGameMatches([]);
      setBoardGameMatchesLoading(false);
      return;
    }
    setBoardGameMatchesLoading(true);
    const tz = new Date().getTimezoneOffset();
    apiFetchPublic<{ data: RecentBoardGameStatEntry[] }>(
      `/users/${userId}/board-games/matches?period=month&sort=recent&timezoneOffsetMinutes=${tz}`
    )
      .then((res) => setBoardGameMatches(res.data ?? []))
      .catch(() => setBoardGameMatches([]))
      .finally(() => setBoardGameMatchesLoading(false));
  }, [userId, profile?.id, profile?.visibleMediaTypes, selectedCategory]);

  const handleFollowClick = useCallback(async () => {
    if (!profile?.id || followLoading) return;
    setFollowLoading(true);
    try {
      if (following) {
        await apiFetch(`/follows/${profile.id}`, { method: "DELETE" });
        setFollowing(false);
      } else {
        await apiFetch("/follows", {
          method: "POST",
          body: JSON.stringify({ userId: profile.id }),
        });
        setFollowing(true);
        toast.success(t("social.followSuccess"));
      }
    } catch (err) {
      showErrorToast(t, "E017", { originalError: err });
    } finally {
      setFollowLoading(false);
    }
  }, [profile?.id, following, followLoading, t]);

  useEffect(() => {
    if (categoryParam && MEDIA_TYPES.includes(categoryParam as MediaType)) setSelectedCategory(toMediaType(categoryParam));
    else if (!categoryParam && visibleTypes.length > 0) setSelectedCategory(toMediaType(visibleTypes[0]));
  }, [categoryParam, visibleTypes]);

  const setCategory = useCallback(
    (type: MediaType) => {
      setSelectedCategory(type);
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set("category", type);
        return next;
      }, { replace: true });
    },
    [setSearchParams]
  );

  const VALID_SORTS: MediaLogsSort[] = [
    "dateAsc", "dateDesc", "gradeAsc", "gradeDesc",
    "matchesPlayedAsc", "matchesPlayedDesc", "weightAsc", "weightDesc", "timeToBeatAsc", "timeToBeatDesc",
  ];
  const searchParamsKey = searchParams.toString();
  const initialFilters = useMemo(() => {
    const params = new URLSearchParams(searchParamsKey);
    const statusParam = params.get("status") ?? "";
    const sortParamRaw = params.get("sort") ?? "dateDesc";
    const sortParam = VALID_SORTS.includes(sortParamRaw as MediaLogsSort) ? (sortParamRaw as MediaLogsSort) : "dateDesc";
    const qParam = params.get("q") ?? "";
    const ownQ = params.get("own") === "true";
    const wtbQ = params.get("wantToBuy") === "true";
    const genreParam = params.get("genre") ?? "";
    const playersParam = params.get("players") ?? "";
    let collection: CollectionListFilter = "";
    if (ownQ) collection = "owned";
    else if (wtbQ) collection = "wantToBuy";
    if (!statusParam && sortParam === "dateDesc" && !qParam && !collection && !genreParam && !playersParam) return undefined;
    return {
      status: statusParam,
      sort: sortParam,
      search: qParam,
      collection,
      genre: genreParam,
      players: playersParam,
    };
  }, [searchParamsKey]);

  const byType = Object.fromEntries(
    MEDIA_TYPES.map((type) => [type, counts?.[type] ?? 0])
  ) as Record<MediaType, number>;

  if (!userId || RESERVED_PATHS.has(userId)) {
    return <Navigate to="/" replace />;
  }

  if (loading && !profile) {
    return (
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }}>
        <PublicProfileSkeleton />
      </motion.div>
    );
  }

  if (error && !profile) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 300, damping: 25 }}
      >
        <Card className="border-[var(--color-surface-border)] bg-[var(--color-dark)] p-6 shadow-[var(--shadow-md)]">
          <p className="font-medium text-[var(--color-lightest)]">{error}</p>
          <Link to="/" className="mt-4 inline-block text-sm text-[var(--color-light)] underline hover:no-underline">
            {t("nav.dashboard")}
          </Link>
        </Card>
      </motion.div>
    );
  }

  const title = profile?.username
    ? t("publicProfile.titleWithName", { name: profile.username })
    : t("publicProfile.title");

  const showBoardGameMatchesSection = selectedCategory === "boardgames";

  return (
    <div className="flex min-w-0 flex-col gap-8 overflow-x-hidden px-3.5 py-4 md:px-7 md:pb-12 md:pt-[18px]">
      <div className="flex min-w-0 items-center justify-between gap-3">
        <h1 className="page-title min-w-0 flex-1 text-[var(--color-lightest)]">
          <OverflowMarquee>{title}</OverflowMarquee>
        </h1>
        {token && !isOwnProfile && (
          <Button
            type="button"
            variant={following ? "secondary" : "default"}
            size="sm"
            className="shrink-0"
            onClick={handleFollowClick}
            disabled={followLoading}
          >
            {followLoading ? t("common.saving") : following ? t("social.following") : t("social.follow")}
          </Button>
        )}
      </div>

      {marketListings.length > 0 && (
        <section aria-label={t("publicProfile.marketSection")} className="flex min-w-0 flex-col gap-3">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <h2 className="min-w-0 flex-1 text-lg font-semibold text-[var(--color-lightest)]">
              <OverflowMarquee>{t("publicProfile.marketSection")}</OverflowMarquee>
            </h2>
            <Button asChild variant="ghost" size="sm" className="shrink-0">
              <Link to={userStorePath(profile?.username?.trim() || profile?.id || userId || "")}>
                {t("market.viewAllListings")}
              </Link>
            </Button>
          </div>
          <motion.div
            {...listStaggerParentProps}
            className={cn(MARKET_LISTING_GRID)}
          >
            {marketListings.map((listing) => (
              <motion.div
                key={listing.id}
                variants={listStaggerItemVariants}
                className={listStaggerItemClassName}
              >
                <MarketListingCard
                  listing={listing}
                  t={t}
                  locale={locale}
                />
              </motion.div>
            ))}
          </motion.div>
        </section>
      )}

      {visibleTypes.length > 0 && (
        <section aria-label={t("dashboard.category")} className="flex min-w-0 flex-col gap-4">
          <CardViewChips value={toLogCardView(logView)} onChange={setLogView} />
          <StickyCategoryStrip
            items={visibleTypes.map((type) => ({
              value: type,
              label: t(`nav.${type}`),
              count: byType[type as MediaType] ?? 0,
            }))}
            selectedValue={selectedCategory}
            onSelect={(v) => setCategory(v as MediaType)}
            mobileOnly={false}
            bare
            stickyTop=""
            aria-label={t("dashboard.category")}
          />
          {showBoardGameMatchesSection &&
            (boardGameMatchesLoading || boardGameMatches.length > 0) && (
            <div className="flex min-w-0 flex-col gap-3">
              <h2 className="min-w-0 text-lg font-semibold text-[var(--color-lightest)]">
                <button
                  type="button"
                  onClick={() => setMatchesOpen((open) => !open)}
                  aria-expanded={matchesOpen}
                  aria-controls="public-profile-board-game-matches"
                  className="flex w-full min-w-0 items-center gap-2 rounded-md py-1 text-left hover:bg-[var(--color-mid)]/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-mid)] max-md:min-h-[44px]"
                >
                  <OverflowMarquee className="min-w-0 flex-1">{t("publicProfile.boardGamesMatchesSection")}</OverflowMarquee>
                  <ChevronDown
                    className={cn(
                      "h-5 w-5 shrink-0 text-[var(--color-light)] transition-transform duration-200",
                      matchesOpen && "rotate-180"
                    )}
                    aria-hidden
                  />
                </button>
              </h2>
              {matchesOpen && (
                <div id="public-profile-board-game-matches" className="min-w-0">
                  <BoardGameRecentStatsWidget
                    games={boardGameMatches}
                    loading={boardGameMatchesLoading}
                    t={t}
                    locale={locale}
                  />
                </div>
              )}
            </div>
          )}
          <MediaLogs
            mediaType={selectedCategory}
            embedded
            publicUserId={userId}
            logView={logView}
            initialFilters={initialFilters}
            initialFiltersSyncKey={searchParamsKey}
            onFiltersChange={(f) => {
              setSearchParams((prev) => {
                const next = new URLSearchParams(prev);
                next.set("category", selectedCategory);
                if (f.status) next.set("status", f.status);
                else next.delete("status");
                if (f.sort !== "dateDesc") next.set("sort", f.sort);
                else next.delete("sort");
                if (f.search.trim()) next.set("q", f.search.trim());
                else next.delete("q");
                next.delete("own");
                next.delete("wantToBuy");
                if (f.collection === "owned") next.set("own", "true");
                else if (f.collection === "wantToBuy") next.set("wantToBuy", "true");
                if (f.genre.trim()) next.set("genre", f.genre.trim());
                else next.delete("genre");
                if (f.players?.trim()) next.set("players", f.players.trim());
                else next.delete("players");
                return next;
              }, { replace: true });
            }}
          />
        </section>
      )}
    </div>
  );
}
