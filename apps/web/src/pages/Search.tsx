import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  MEDIA_TYPES,
  SEARCH_SORT_OPTIONS,
  type BrowseRail,
  type BrowseResponse,
  type MediaType,
  type SearchResult,
} from "@geeklogs/shared";
import { showErrorToast } from "@/lib/errorToast";
import { toast } from "sonner";
import {
  apiFetch,
  apiFetchCached,
  apiFetchSWR,
  invalidateApiCache,
  LOGS_INVALIDATED_EVENT,
} from "@/lib/api";
import { fetchLogsIndex, type LogIndexEntry } from "@/lib/logsPageCache";
import { useAppPtrRefresh } from "@/hooks/useAppPtrRefresh";
import { SearchSkeleton, BrowseRailSkeleton } from "@/components/skeletons";
import { SearchResultCard } from "@/components/SearchResultCard";
import { CardViewChips } from "@/components/SegmentChip";
import { useLogViewPreference } from "@/hooks/useLogViewPreference";
import { Logo } from "@/components/Logo";
import {
  buildSearchCategoryLocation,
  buildSearchLocation,
  openItemFromSearch,
  parseSearchTypeParam,
  parseSearchUrl,
  SEARCH_USERS_TYPE,
  type SearchFilterParam,
  type SearchUrlState,
} from "@/lib/searchNavigation";
import {
  buildSearchCacheKey,
  clearSearchPageCache,
  getSearchPageCache,
  setSearchPageCache,
  type SearchPageUserResult,
} from "@/lib/searchPageCache";
import { listStaggerItemClassName, listStaggerItemVariants, listStaggerParentProps } from "@/lib/motionPolicy";
import { useLocale } from "@/contexts/LocaleContext";
import { usePageTitle } from "@/contexts/PageTitleContext";
import { useVisibleMediaTypes } from "@/contexts/VisibleMediaTypesContext";
import { useAuth } from "@/contexts/AuthContext";
import { useKeptPaneResumeToken, useWindowEventWhileVisible } from "@/contexts/KeptPaneContext";
import { useMe } from "@/contexts/MeContext";
import { getApiKeyProviderForMediaType } from "@/lib/apiKeyForMediaType";
import { skipApiKeyMissingUi } from "@/lib/featureFlags";
import type { BoardGameProvider } from "@geeklogs/shared";
import { Link } from "react-router-dom";
import { UserCheck } from "lucide-react";
import { Select } from "@/components/ui/select";
import { OverflowMarquee } from "@/components/OverflowMarquee";
import { StickyCategoryStrip } from "@/components/StickyCategoryStrip";
import { SearchRecommendationsCarousel } from "@/components/SearchRecommendationsCarousel";
import { ApiKeyPrompt, type ApiKeyProvider } from "@/components/ApiKeyPrompt";
import { API_KEY_META } from "@/lib/apiKeyMeta";
import * as storage from "@/lib/storage";
import { cn } from "@/lib/utils";
import { decodeSearchResultForDisplay } from "@/lib/decodeDisplayFields";
import { isAbortError } from "@/lib/abortUtils";
import { UnifiedSearchBar } from "@/components/UnifiedSearchBar";
import { OnboardingSpotlight } from "@/components/OnboardingSpotlight";
import { getFirstVisibleByIds, ONBOARDING_SPOTLIGHT_KEYS } from "@/lib/onboardingSpotlightStorage";
import {
  SEARCH_RESULT_CARD_GRID,
  SEARCH_RESULT_CARD_GRID_MULTI,
} from "@/lib/logCardLayout";

const FREE_SEARCH_USAGE_STORAGE_KEY = "geeklogs_free_search_usage";

/** Search should fail visibly instead of retrying for minutes when a provider is down. */
const SEARCH_REQUEST_OPTIONS = { timeout: 15_000, maxAttempts: 2 } as const;

function getFreeSearchUsageKey(type: MediaType, boardProvider: BoardGameProvider): string {
  return type === "boardgames" ? `boardgames-${boardProvider}` : type;
}

function loadFreeSearchUsageFromStorage(
  getRaw: () => string | null
): Record<string, { used: number; limit: number }> {
  try {
    const raw = getRaw();
    if (!raw) return {};
    const data = JSON.parse(raw) as Record<string, { used?: number; limit?: number }>;
    const out: Record<string, { used: number; limit: number }> = {};
    for (const [k, v] of Object.entries(data)) {
      if (v && typeof v.used === "number" && typeof v.limit === "number") out[k] = { used: v.used, limit: v.limit };
    }
    return out;
  } catch {
    return {};
  }
}

function getScrollableAncestor(element: HTMLElement | null): HTMLElement | null {
  let current = element?.parentElement ?? null;
  while (current) {
    const { overflowY } = window.getComputedStyle(current);
    if (
      (overflowY === "auto" || overflowY === "scroll") &&
      current.scrollHeight > current.clientHeight
    ) {
      return current;
    }
    current = current.parentElement;
  }
  return null;
}


interface SearchResponse {
  results: SearchResult[];
  requiresApiKey?: string;
  link?: string;
  tutorial?: string;
  freeSearchUsed?: number;
  freeSearchLimit?: number;
  freeSearchLimitReached?: boolean;
}

interface RecommendationsResponse {
  results: SearchResult[];
  personalization?: "from_logs" | "popular" | "none";
  requiresApiKey?: string;
  link?: string;
  tutorial?: string;
}

type RecMeta = {
  requiresApiKey?: string;
  link?: string;
  tutorial?: string;
};

/** Media types that show the Netflix-style browse carousels on the blank search state. */
const BROWSE_MEDIA_TYPES: MediaType[] = ["movies", "tv", "anime", "boardgames", "books"];

/** Media types that show the "Recommended for you" picks carousel. */
const RECOMMENDATION_MEDIA_TYPES: MediaType[] = BROWSE_MEDIA_TYPES.filter((type) => type !== "anime");

type UserSearchResult = SearchPageUserResult;

export function Search() {
  const { t } = useLocale();
  const resumeToken = useKeptPaneResumeToken();
  const location = useLocation();
  const navigate = useNavigate();
  const [urlSearchParams] = useSearchParams();
  const { visibleTypes } = useVisibleMediaTypes();
  const { setPageTitle, setBelowNavbar } = usePageTitle() ?? {};
  useEffect(() => {
    if (location.pathname !== "/search") return;
    setPageTitle?.(t("nav.search"));
    return () => {
      setPageTitle?.(null);
    };
  }, [location.pathname, t, setPageTitle]);

  const state = location.state as { mediaType?: MediaType; query?: string; sortBy?: string } | null;
  const effectiveVisibleTypes = visibleTypes.length > 0 ? visibleTypes : [...MEDIA_TYPES];
  const defaultType = (effectiveVisibleTypes[0] ?? "movies") as MediaType;
  const urlRestore = useMemo(
    () => parseSearchUrl(urlSearchParams, defaultType),
    [urlSearchParams, defaultType]
  );
  const hasUrlType =
    urlSearchParams.has("type") || urlSearchParams.has("category");
  const urlTypeFilter = useMemo(
    () => parseSearchTypeParam(urlSearchParams, defaultType),
    [urlSearchParams, defaultType]
  );
  const pageCacheKey = useMemo(
    () => (urlRestore?.query.trim() ? buildSearchCacheKey(location.pathname, urlRestore) : null),
    [urlRestore, location.pathname]
  );
  const pageCache = useMemo(
    () => (pageCacheKey ? getSearchPageCache(pageCacheKey) : null),
    [pageCacheKey]
  );
  const stateMediaType =
    urlRestore?.searchFilter ?? (hasUrlType ? urlTypeFilter : undefined) ?? state?.mediaType;
  const stateQuery = urlRestore?.query ?? state?.query ?? "";
  const [searchFilter, setSearchFilter] = useState<SearchFilterParam>(
    () => pageCache?.searchFilter ?? stateMediaType ?? defaultType
  );
  const mediaType = searchFilter === SEARCH_USERS_TYPE ? defaultType : searchFilter;
  const initialSortMediaType = (
    (pageCache?.searchFilter ?? stateMediaType) && (pageCache?.searchFilter ?? stateMediaType) !== SEARCH_USERS_TYPE
      ? (pageCache?.searchFilter ?? stateMediaType)
      : defaultType
  ) as MediaType;
  const defaultSort = SEARCH_SORT_OPTIONS[initialSortMediaType][0].value;
  const skipSortResetOnFilterChange = useRef(
    Boolean(pageCache || urlRestore?.sortBy || state?.sortBy)
  );
  const [sortBy, setSortBy] = useState<string>(
    () => pageCache?.sortBy || urlRestore?.sortBy || state?.sortBy || defaultSort
  );
  const [loadingFollowId, setLoadingFollowId] = useState<string | null>(null);
  const [query, setQuery] = useState(() => pageCache?.query ?? stateQuery);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const preservedScrollTopRef = useRef<number | null>(null);
  const restoreScrollFrameRef = useRef(0);

  const rememberScrollTop = useCallback(() => {
    const scroller = getScrollableAncestor(searchInputRef.current);
    preservedScrollTopRef.current = scroller?.scrollTop ?? null;
  }, []);

  const restoreScrollTop = useCallback(() => {
    const top = preservedScrollTopRef.current;
    if (top == null) return;
    preservedScrollTopRef.current = null;
    cancelAnimationFrame(restoreScrollFrameRef.current);
    restoreScrollFrameRef.current = requestAnimationFrame(() => {
      const scroller = getScrollableAncestor(searchInputRef.current);
      if (scroller && scroller.scrollTop !== top) scroller.scrollTop = top;
    });
  }, []);

  useEffect(() => () => cancelAnimationFrame(restoreScrollFrameRef.current), []);

  const [searchLogView, setSearchLogView] = useLogViewPreference("search");
  const [results, setResults] = useState<SearchResult[]>(() => pageCache?.results ?? []);
  const [userResults, setUserResults] = useState<UserSearchResult[]>(() => pageCache?.userResults ?? []);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [limitReachedByCategory, setLimitReachedByCategory] = useState<Partial<Record<MediaType, boolean>>>({});
  const [usageByCategory, setUsageByCategory] = useState<Partial<Record<MediaType, { used: number; limit: number }>>>(() => {
    const stored = loadFreeSearchUsageFromStorage(() => storage.getItemSync(FREE_SEARCH_USAGE_STORAGE_KEY));
    const out: Partial<Record<MediaType, { used: number; limit: number }>> = {};
    for (const type of MEDIA_TYPES) {
      const key = getFreeSearchUsageKey(type as MediaType, type === "boardgames" ? "bgg" : "bgg");
      if (stored[key]) out[type as MediaType] = stored[key];
    }
    return out;
  });

  useEffect(() => {
    void storage.getItem(FREE_SEARCH_USAGE_STORAGE_KEY);
  }, []);
  const [logsByExternalId, setLogsByExternalId] = useState<Map<string, LogIndexEntry>>(new Map());
  const [recByMediaType, setRecByMediaType] = useState<Partial<Record<MediaType, SearchResult[]>>>(
    () => pageCache?.recByMediaType ?? {}
  );
  const [recMetaByMediaType, setRecMetaByMediaType] = useState<Partial<Record<MediaType, RecMeta>>>(
    () => pageCache?.recMetaByMediaType ?? {}
  );
  const [recLoadingByMediaType, setRecLoadingByMediaType] = useState<Partial<Record<MediaType, boolean>>>(
    () => {
      if (!pageCache?.recByMediaType) return {};
      const out: Partial<Record<MediaType, boolean>> = {};
      for (const type of Object.keys(pageCache.recByMediaType) as MediaType[]) {
        out[type] = false;
      }
      return out;
    }
  );
  const [recRefreshNonce, setRecRefreshNonce] = useState(0);
  const [recLoadedByMediaType, setRecLoadedByMediaType] = useState<Partial<Record<MediaType, boolean>>>(
    () => {
      if (!pageCache?.recByMediaType) return {};
      const out: Partial<Record<MediaType, boolean>> = {};
      for (const type of Object.keys(pageCache.recByMediaType) as MediaType[]) {
        out[type] = false;
      }
      return out;
    }
  );
  const [browseByMediaType, setBrowseByMediaType] = useState<Partial<Record<MediaType, BrowseRail[]>>>(
    () => pageCache?.browseByMediaType ?? {}
  );
  const [browseMetaByMediaType, setBrowseMetaByMediaType] = useState<Partial<Record<MediaType, RecMeta>>>(
    () => pageCache?.browseMetaByMediaType ?? {}
  );
  const [browseLoadingByMediaType, setBrowseLoadingByMediaType] = useState<Partial<Record<MediaType, boolean>>>(
    () => {
      if (!pageCache?.browseByMediaType) return {};
      const out: Partial<Record<MediaType, boolean>> = {};
      for (const type of Object.keys(pageCache.browseByMediaType) as MediaType[]) {
        out[type] = false;
      }
      return out;
    }
  );
  const [browseRefreshNonce, setBrowseRefreshNonce] = useState(0);
  const [browseLoadedByMediaType, setBrowseLoadedByMediaType] = useState<Partial<Record<MediaType, boolean>>>(
    () => {
      if (!pageCache?.browseByMediaType) return {};
      const out: Partial<Record<MediaType, boolean>> = {};
      for (const type of Object.keys(pageCache.browseByMediaType) as MediaType[]) {
        out[type] = false;
      }
      return out;
    }
  );
  /** Desktop: map vertical wheel to horizontal scroll (mobile uses native touch; unchanged). */
  const { token } = useAuth();
  const { me, loading: meLoading } = useMe();
  const boardGameProvider = me?.boardGameProvider ?? "bgg";
  const skipApiKeyReq = skipApiKeyMissingUi(me, { token: !!token, meLoading });
  const hasBoardGameKey = !!(me?.apiKeys?.bgg || me?.apiKeys?.ludopedia);
  const currentRecResults = recByMediaType[mediaType] ?? [];
  const currentRecMeta = recMetaByMediaType[mediaType];
  const currentRecRequiresApiKey = currentRecMeta?.requiresApiKey;
  const currentRecLoading = recLoadingByMediaType[mediaType] ?? false;
  const currentBrowseRails = browseByMediaType[mediaType] ?? [];
  const currentBrowseMeta = browseMetaByMediaType[mediaType];
  const currentBrowseRequiresApiKey = currentBrowseMeta?.requiresApiKey;
  const currentBrowseLoading = browseLoadingByMediaType[mediaType] ?? false;

  useEffect(() => {
    if (stateMediaType) setSearchFilter(stateMediaType);
  }, [stateMediaType]);

  // When there's no nav state, keep the selected category in sync with the first option from settings order (e.g. after me/visibleTypes loads).
  useEffect(() => {
    if (stateMediaType != null) return;
    const first = (effectiveVisibleTypes[0] ?? "movies") as SearchFilterParam;
    setSearchFilter(first);
  }, [stateMediaType, effectiveVisibleTypes[0]]);

  useEffect(() => {
    if (
      searchFilter !== SEARCH_USERS_TYPE &&
      !effectiveVisibleTypes.includes(searchFilter)
    ) {
      setSearchFilter((effectiveVisibleTypes[0] ?? "movies") as MediaType);
    }
  }, [effectiveVisibleTypes, searchFilter]);

  useEffect(() => {
    if (skipSortResetOnFilterChange.current) {
      skipSortResetOnFilterChange.current = false;
      return;
    }
    if (searchFilter !== SEARCH_USERS_TYPE) {
      setSortBy(SEARCH_SORT_OPTIONS[searchFilter][0].value);
    }
  }, [searchFilter]);

  const queryRef = useRef(query);
  queryRef.current = query;

  useEffect(() => {
    if (!stateQuery) return;
    if (searchInputRef.current && document.activeElement === searchInputRef.current) return;
    setQuery(stateQuery);
  }, [stateQuery]);

  useEffect(() => {
    const stored = loadFreeSearchUsageFromStorage(() => storage.getItemSync(FREE_SEARCH_USAGE_STORAGE_KEY));
    const boardProvider = me?.boardGameProvider ?? "bgg";
    setUsageByCategory((prev) => {
      const next = { ...prev };
      for (const type of MEDIA_TYPES) {
        const key = getFreeSearchUsageKey(type as MediaType, type === "boardgames" ? boardProvider : "bgg");
        if (stored[key]) next[type as MediaType] = stored[key];
      }
      return next;
    });
    setLimitReachedByCategory((prev) => {
      const next = { ...prev };
      for (const type of MEDIA_TYPES) {
        const key = getFreeSearchUsageKey(type as MediaType, type === "boardgames" ? boardProvider : "bgg");
        const u = stored[key];
        next[type as MediaType] = !!(u && u.used >= u.limit);
      }
      return next;
    });
  }, [me?.boardGameProvider]);

  const syncSearchToUrl = useCallback(
    (urlState: SearchUrlState) => {
      if (!urlState.query.trim()) return;
      navigate(buildSearchLocation(location.pathname, urlState), { replace: true });
    },
    [navigate, location.pathname]
  );

  const runSearch = useCallback(
    async (q: string, typeOverride?: SearchFilterParam, sortOverride?: string) => {
      if (!q.trim()) return;
      const filter = typeOverride ?? searchFilter;
      const sort = sortOverride ?? sortBy;
      if (filter === SEARCH_USERS_TYPE) {
        setLoading(true);
        setSearchError(null);
        setResults([]);
        setUserResults([]);
        try {
          const params = new URLSearchParams({ q: q.trim() });
          const data = await apiFetch<{ users: UserSearchResult[] }>(
            `/search/users?${params.toString()}`,
            SEARCH_REQUEST_OPTIONS
          );
          setUserResults(data.users ?? []);
          syncSearchToUrl({ query: q.trim(), searchFilter: SEARCH_USERS_TYPE, sortBy: sort });
        } catch (err) {
          setUserResults([]);
          setSearchError(t("search.searchError"));
          showErrorToast(t, "E016", { originalError: err });
        } finally {
          setLoading(false);
        }
        return;
      }
      const searchType = filter as MediaType;
      const boardProvider = me?.boardGameProvider ?? "bgg";
      const usageKey = getFreeSearchUsageKey(searchType, searchType === "boardgames" ? boardProvider : "bgg");
      const stored = loadFreeSearchUsageFromStorage(() => storage.getItemSync(FREE_SEARCH_USAGE_STORAGE_KEY));
      const clientUsed = stored[usageKey]?.used ?? 0;
      setLoading(true);
      setSearchError(null);
      setResults([]);
      setUserResults([]);
      try {
        const params = new URLSearchParams({ type: searchType, q: q.trim() });
        if (sort && sort !== "relevance") params.set("sort", sort);
        if (searchType === "boardgames" && boardProvider) params.set("boardGameProvider", boardProvider);
        const searchPath = `/search?${params.toString()}`;
        const { data } = await apiFetchSWR<SearchResponse>(searchPath, {
          ...SEARCH_REQUEST_OPTIONS,
          ttlMs: 10 * 60 * 1000,
          headers: { "X-Free-Search-Used": String(clientUsed) },
        });
        const list = (data.results ?? []).map(decodeSearchResultForDisplay);
        setResults(list);
        if (data.freeSearchLimitReached) {
          setLimitReachedByCategory((prev) => ({ ...prev, [searchType]: true }));
        }
        if (data.freeSearchUsed != null && data.freeSearchLimit != null) {
          const usage = { used: data.freeSearchUsed, limit: data.freeSearchLimit };
          const prev = loadFreeSearchUsageFromStorage(() => storage.getItemSync(FREE_SEARCH_USAGE_STORAGE_KEY));
          void storage.setItem(FREE_SEARCH_USAGE_STORAGE_KEY, JSON.stringify({ ...prev, [usageKey]: usage }));
          setUsageByCategory((prev) => ({ ...prev, [searchType]: usage }));
        }
        syncSearchToUrl({ query: q.trim(), searchFilter: filter, sortBy: sort });
      } catch (err) {
        setResults([]);
        setSearchError(t("search.searchError"));
        showErrorToast(t, "E016", { originalError: err });
      } finally {
        setLoading(false);
      }
    },
    [searchFilter, sortBy, t, token, me, syncSearchToUrl]
  );

  const hasRunInitialSearch = useRef(
    Boolean(pageCache?.hasSearched && pageCache.query.trim())
  );
  const [hasSearched, setHasSearched] = useState(
    () => pageCache?.hasSearched ?? !!stateQuery.trim()
  );

  const persistSearchCache = useCallback(() => {
    if (!hasSearched || !query.trim() || loading || searchError) return;
    const urlState: SearchUrlState = { query: query.trim(), searchFilter, sortBy };
    setSearchPageCache({
      cacheKey: buildSearchCacheKey(location.pathname, urlState),
      query: query.trim(),
      searchFilter,
      sortBy,
      hasSearched: true,
      results,
      userResults,
      recByMediaType,
      recMetaByMediaType,
      browseByMediaType,
      browseMetaByMediaType,
    });
  }, [
    hasSearched,
    query,
    searchFilter,
    sortBy,
    location.pathname,
    results,
    userResults,
    recByMediaType,
    recMetaByMediaType,
    browseByMediaType,
    browseMetaByMediaType,
    loading,
    searchError,
  ]);

  const openItemDetail = useCallback(
    (itemMediaType: MediaType, externalId: string) => {
      persistSearchCache();
      const searchState: SearchUrlState | null =
        hasSearched && query.trim()
          ? { query: query.trim(), searchFilter, sortBy }
          : null;
      openItemFromSearch(navigate, location.pathname, searchState, itemMediaType, externalId);
    },
    [navigate, location.pathname, hasSearched, query, searchFilter, sortBy, persistSearchCache]
  );

  useEffect(() => {
    persistSearchCache();
  }, [persistSearchCache]);
  useEffect(() => {
    if (stateQuery.trim() && !hasRunInitialSearch.current) {
      hasRunInitialSearch.current = true;
      runSearch(stateQuery);
      setHasSearched(true);
    }
  }, [stateQuery, runSearch]);

  const loadUserLogsForSearch = useCallback(() => {
    if (!token || searchFilter === SEARCH_USERS_TYPE) {
      setLogsByExternalId(new Map());
      return;
    }
    const controller = new AbortController();
    void fetchLogsIndex(mediaType, { signal: controller.signal })
      .then((logs) => {
        const map = new Map<string, LogIndexEntry>();
        for (const log of logs) map.set(log.externalId, log);
        setLogsByExternalId(map);
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted) return;
        setLogsByExternalId(new Map());
      });
    return () => controller.abort();
  }, [token, mediaType, searchFilter]);

  useEffect(() => {
    return loadUserLogsForSearch();
  }, [loadUserLogsForSearch, resumeToken]);

  /** A search cancelled because the user left the page is re-run when they come back. */
  const handledResumeTokenRef = useRef(resumeToken);
  useEffect(() => {
    if (resumeToken === handledResumeTokenRef.current) return;
    handledResumeTokenRef.current = resumeToken;
    if (loading && hasSearched && query.trim()) void runSearch(query);
  }, [resumeToken, loading, hasSearched, query, runSearch]);

  useWindowEventWhileVisible(LOGS_INVALIDATED_EVENT, loadUserLogsForSearch);

  useEffect(() => {
    if (searchFilter === SEARCH_USERS_TYPE || !RECOMMENDATION_MEDIA_TYPES.includes(mediaType)) {
      return;
    }
    const type = mediaType;
    const hasCachedRec = !!recLoadedByMediaType[type];
    if (recRefreshNonce === 0 && hasCachedRec) {
      return;
    }
    const controller = new AbortController();
    setRecLoadingByMediaType((prev) => ({ ...prev, [type]: true }));
    const params = new URLSearchParams({
      type,
      viewer: token ? "auth" : "guest",
    });
    if (type === "boardgames") {
      params.set("boardGameProvider", boardGameProvider);
    }
    apiFetchCached<RecommendationsResponse>(`/search/recommendations?${params.toString()}`, {
      ...SEARCH_REQUEST_OPTIONS,
      ttlMs: 5 * 60 * 1000,
      signal: controller.signal,
    })
      .then((data) => {
        if (controller.signal.aborted) return;
        setRecByMediaType((prev) => ({
          ...prev,
          [type]: (data.results ?? []).map(decodeSearchResultForDisplay),
        }));
        setRecMetaByMediaType((prev) => ({
          ...prev,
          [type]: {
            requiresApiKey: data.requiresApiKey,
            link: data.link,
            tutorial: data.tutorial,
          },
        }));
        setRecLoadedByMediaType((prev) => ({ ...prev, [type]: true }));
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted) return;
        setRecLoadedByMediaType((prev) => ({ ...prev, [type]: true }));
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setRecLoadingByMediaType((prev) => ({ ...prev, [type]: false }));
        }
      });
    return () => {
      controller.abort();
    };
  }, [mediaType, searchFilter, token, recRefreshNonce, boardGameProvider, recLoadedByMediaType, resumeToken]);

  useEffect(() => {
    if (searchFilter === SEARCH_USERS_TYPE || !BROWSE_MEDIA_TYPES.includes(mediaType)) {
      return;
    }
    const type = mediaType;
    const hasCachedBrowse = !!browseLoadedByMediaType[type];
    if (browseRefreshNonce === 0 && hasCachedBrowse) {
      return;
    }
    const controller = new AbortController();
    setBrowseLoadingByMediaType((prev) => ({ ...prev, [type]: true }));
    const params = new URLSearchParams({
      type,
      viewer: token ? "auth" : "guest",
    });
    if (type === "boardgames") {
      params.set("boardGameProvider", boardGameProvider);
    }
    apiFetchCached<BrowseResponse>(`/search/browse?${params.toString()}`, {
      ...SEARCH_REQUEST_OPTIONS,
      ttlMs: 5 * 60 * 1000,
      signal: controller.signal,
    })
      .then((data) => {
        if (controller.signal.aborted) return;
        setBrowseByMediaType((prev) => ({
          ...prev,
          [type]: (data.rails ?? []).map((rail) => ({
            key: rail.key,
            results: (rail.results ?? []).map(decodeSearchResultForDisplay),
          })),
        }));
        setBrowseMetaByMediaType((prev) => ({
          ...prev,
          [type]: {
            requiresApiKey: data.requiresApiKey,
            link: data.link,
            tutorial: data.tutorial,
          },
        }));
        setBrowseLoadedByMediaType((prev) => ({ ...prev, [type]: true }));
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted) return;
        setBrowseLoadedByMediaType((prev) => ({ ...prev, [type]: true }));
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setBrowseLoadingByMediaType((prev) => ({ ...prev, [type]: false }));
        }
      });
    return () => {
      controller.abort();
    };
  }, [mediaType, searchFilter, token, browseRefreshNonce, boardGameProvider, browseLoadedByMediaType, resumeToken]);

  const handleSearch = async (e: React.FormEvent) => {
    setHasSearched(true);
    e.preventDefault();
    if (!query.trim()) return;
    await runSearch(query);
  };

  useAppPtrRefresh(() => {
    clearSearchPageCache();
    invalidateApiCache("/search");
    if (hasSearched && query.trim()) {
      void runSearch(query);
    } else {
      setRecByMediaType({});
      setRecMetaByMediaType({});
      setRecLoadingByMediaType({});
      setRecLoadedByMediaType({});
      setRecRefreshNonce((n) => n + 1);
      setBrowseByMediaType({});
      setBrowseMetaByMediaType({});
      setBrowseLoadingByMediaType({});
      setBrowseLoadedByMediaType({});
      setBrowseRefreshNonce((n) => n + 1);
    }
  });

  const handleFollowClick = useCallback(
    async (e: React.MouseEvent, targetUserId: string, currentlyFollowing: boolean) => {
      e.preventDefault();
      e.stopPropagation();
      if (!token || loadingFollowId) return;
      setLoadingFollowId(targetUserId);
      try {
        if (currentlyFollowing) {
          await apiFetch(`/follows/${targetUserId}`, { method: "DELETE" });
          setUserResults((prev) =>
            prev.map((u) => (u.id === targetUserId ? { ...u, following: false } : u))
          );
        } else {
          await apiFetch("/follows", {
            method: "POST",
            body: JSON.stringify({ userId: targetUserId }),
          });
          setUserResults((prev) =>
            prev.map((u) => (u.id === targetUserId ? { ...u, following: true } : u))
          );
          toast.success(t("social.followSuccess"));
        }
      } catch (err) {
        showErrorToast(t, "E017", { originalError: err });
      } finally {
        setLoadingFollowId(null);
      }
    },
    [token, loadingFollowId, t]
  );

  const getSearchCategorySpotlightTarget = useCallback(
    () => getFirstVisibleByIds(["onboarding-search-category-wrap"]),
    []
  );

  useEffect(() => {
    if (location.pathname !== "/search") return;
    setBelowNavbar?.(
      <div id="onboarding-search-category-wrap" className="w-full min-w-0">
      <StickyCategoryStrip
        items={[
          ...effectiveVisibleTypes.map((type) => {
            const typeProvider = getApiKeyProviderForMediaType(type, boardGameProvider);
            const hasKeyForType =
              skipApiKeyReq ||
              typeProvider == null ||
              (type === "boardgames"
                ? hasBoardGameKey
                : !!me?.apiKeys?.[typeProvider]);
            const categoryLimitReached = limitReachedByCategory[type];
            const isDisabled = !hasKeyForType && !!categoryLimitReached;
            return {
              value: type,
              label: t(`nav.${type}`),
              disabled: isDisabled,
              title: isDisabled
                ? t("search.categoryLimitReachedTooltip", {
                    type: t(`nav.${type}`),
                    used: String(usageByCategory[type]?.used ?? 10),
                    limit: String(usageByCategory[type]?.limit ?? 10),
                  })
                : undefined,
            };
          }),
          { value: SEARCH_USERS_TYPE, label: t("search.usersFilter") },
        ]}
        selectedValue={searchFilter}
        onSelect={(v) => {
          skipSortResetOnFilterChange.current = false;
          const nextFilter = v as SearchFilterParam;
          setSearchFilter(nextFilter);
          const loc = buildSearchCategoryLocation(location.pathname, location.search, nextFilter);
          navigate(loc, { replace: true });
          if (queryRef.current.trim()) runSearch(queryRef.current, nextFilter);
        }}
        showCount={false}
        mobileOnly={false}
        bare
        aria-label={t("dashboard.category")}
      />
      </div>
    );
  }, [
    effectiveVisibleTypes,
    searchFilter,
    boardGameProvider,
    me?.apiKeys,
    skipApiKeyReq,
    hasBoardGameKey,
    limitReachedByCategory,
    usageByCategory,
    t,
    setBelowNavbar,
    runSearch,
    location.pathname,
    location.search,
    navigate,
  ]);

  useEffect(() => {
    if (location.pathname !== "/search") return;
    return () => setBelowNavbar?.(null);
  }, [location.pathname, setBelowNavbar]);

  const showRecommendations =
    searchFilter !== SEARCH_USERS_TYPE && RECOMMENDATION_MEDIA_TYPES.includes(mediaType);

  const showBrowse =
    searchFilter !== SEARCH_USERS_TYPE && BROWSE_MEDIA_TYPES.includes(mediaType);

  const recommendationsSection = showRecommendations ? (
    <div className="flex flex-col gap-2">
      <h2
        id="search-recommendations-heading"
        className="min-w-0 text-sm font-semibold text-[var(--color-lightest)]"
      >
        {t("search.recommendationsTitle")}
      </h2>
      {currentRecLoading && currentRecResults.length === 0 && (
        <BrowseRailSkeleton />
      )}
      {currentRecResults.length > 0 && (
        <SearchRecommendationsCarousel
          items={currentRecResults}
          mediaType={mediaType}
          boardGameProvider={boardGameProvider}
          token={token}
          logsByExternalId={logsByExternalId}
          onItemOpen={(id) => openItemDetail(mediaType, id)}
        />
      )}
      {!currentRecLoading &&
        currentRecResults.length === 0 &&
        currentRecRequiresApiKey &&
        !skipApiKeyReq && (
          <ApiKeyPrompt
            provider={currentRecRequiresApiKey as ApiKeyProvider}
            name={
              API_KEY_META[currentRecRequiresApiKey as ApiKeyProvider]?.name ??
              currentRecRequiresApiKey
            }
            link={
              currentRecMeta?.link ??
              API_KEY_META[currentRecRequiresApiKey as ApiKeyProvider]?.link ??
              ""
            }
            tutorial={
              currentRecMeta?.tutorial ??
              API_KEY_META[currentRecRequiresApiKey as ApiKeyProvider]?.tutorial ??
              ""
            }
            onSaved={() => {
              invalidateApiCache("/search/recommendations");
              invalidateApiCache("/search/browse");
              setRecMetaByMediaType((prev) => ({ ...prev, [mediaType]: {} }));
              setRecRefreshNonce((n) => n + 1);
              setBrowseMetaByMediaType((prev) => ({ ...prev, [mediaType]: {} }));
              setBrowseRefreshNonce((n) => n + 1);
            }}
          />
        )}
      {!currentRecLoading &&
        currentRecResults.length === 0 &&
        (!currentRecRequiresApiKey || skipApiKeyReq) && (
          <p className="text-sm text-[var(--color-light)]">{t("search.recommendationsEmpty")}</p>
        )}
    </div>
  ) : null;

  const browseSection = showBrowse ? (
    <div className="flex flex-col gap-5">
      {currentBrowseLoading && currentBrowseRails.length === 0 && (
        <>
          <BrowseRailSkeleton />
          <BrowseRailSkeleton />
          <BrowseRailSkeleton />
          <BrowseRailSkeleton />
        </>
      )}
      {currentBrowseRails.map((rail) => {
        if (rail.results.length === 0) return null;
        const railTitle =
          rail.key === "trending"
            ? t("search.browseTrending")
            : rail.key === "popular"
              ? t("search.browsePopular")
              : rail.key === "topRated"
                ? t("search.browseTopRated")
                : rail.key === "newReleases"
                  ? t("search.browseNewReleases")
                  : rail.key === "hot"
                    ? t("search.browseHot")
                    : rail.key;
        return (
          <div key={rail.key} className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-[var(--color-lightest)]">{railTitle}</h3>
            <SearchRecommendationsCarousel
              items={rail.results}
              mediaType={mediaType}
              boardGameProvider={boardGameProvider}
              token={token}
              logsByExternalId={logsByExternalId}
              onItemOpen={(id) => openItemDetail(mediaType, id)}
            />
          </div>
        );
      })}
      {!currentBrowseLoading &&
        currentBrowseRails.length === 0 &&
        currentBrowseRequiresApiKey &&
        !skipApiKeyReq && (
          <ApiKeyPrompt
            provider={currentBrowseRequiresApiKey as ApiKeyProvider}
            name={
              API_KEY_META[currentBrowseRequiresApiKey as ApiKeyProvider]?.name ??
              currentBrowseRequiresApiKey
            }
            link={
              currentBrowseMeta?.link ??
              API_KEY_META[currentBrowseRequiresApiKey as ApiKeyProvider]?.link ??
              ""
            }
            tutorial={
              currentBrowseMeta?.tutorial ??
              API_KEY_META[currentBrowseRequiresApiKey as ApiKeyProvider]?.tutorial ??
              ""
            }
            onSaved={() => {
              invalidateApiCache("/search/recommendations");
              invalidateApiCache("/search/browse");
              setRecMetaByMediaType((prev) => ({ ...prev, [mediaType]: {} }));
              setRecRefreshNonce((n) => n + 1);
              setBrowseMetaByMediaType((prev) => ({ ...prev, [mediaType]: {} }));
              setBrowseRefreshNonce((n) => n + 1);
            }}
          />
        )}
    </div>
  ) : null;

  const searchFormContent = (
    <div className="flex flex-col gap-4">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1 basis-full sm:basis-0">
          <UnifiedSearchBar
            ref={searchInputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              restoreScrollTop();
            }}
            onBeforeInput={rememberScrollTop}
            onKeyDown={rememberScrollTop}
            onPointerDown={rememberScrollTop}
            onFocus={restoreScrollTop}
            placeholder={
              searchFilter === SEARCH_USERS_TYPE
                ? t("search.usersPlaceholder")
                : t("search.searchPlaceholder", { type: t(`nav.${mediaType}`).toLowerCase() })
            }
            autoFocus={!hasSearched}
            inputAriaLabel={t("search.search")}
            clearAriaLabel={t("search.clearSearch")}
            submitAriaLabel={t("search.search")}
            showClear={query.trim() !== ""}
            onClear={() => {
              rememberScrollTop();
              setQuery("");
              setHasSearched(false);
              setSearchError(null);
              setResults([]);
              setUserResults([]);
              searchInputRef.current?.focus({ preventScroll: true });
              restoreScrollTop();
            }}
            disableSubmitWhenEmpty
            loading={loading}
          />
        </div>
        {hasSearched && searchFilter !== SEARCH_USERS_TYPE && (
          <CardViewChips
            value={searchLogView === "grid" ? "grid" : "list"}
            onChange={setSearchLogView}
          />
        )}
      </div>
      {hasSearched && searchFilter !== SEARCH_USERS_TYPE && (
        <div className="flex w-full min-w-0 flex-wrap items-center gap-4">
          <div className="flex min-w-0 w-full flex-1 flex-wrap items-center gap-2 sm:min-w-[12rem]">
            <Select
              value={sortBy}
              onValueChange={(v) => {
                setSortBy(v);
                if (query.trim()) runSearch(query, undefined, v);
              }}
              options={SEARCH_SORT_OPTIONS[mediaType].map((opt) => ({
                value: opt.value,
                label: t(opt.labelKey),
              }))}
              className="min-w-0 w-full sm:max-w-lg sm:flex-1"
              triggerClassName="h-9 min-w-0 w-full max-w-none"
              aria-label={t("search.sortBy")}
            />
          </div>
        </div>
      )}
    </div>
  );

  const searchBarTop = (
    <form onSubmit={handleSearch} className="w-full">
      {searchFormContent}
    </form>
  );

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="pointer-events-none absolute inset-0 z-0 flex flex-col items-center justify-center gap-2 overflow-hidden" aria-hidden>
        <Logo alt="" className="h-24 w-auto max-w-[90vw] opacity-20 sm:h-40 md:h-48 md:pr-4" />
        <div className=" flex flex-col items-center">
          <span className="text-xl font-bold text-[var(--color-lightest)] opacity-80 sm:text-2xl">
            {t("app.name")}
          </span>
          <span className="text-sm text-[var(--color-light)] opacity-80">
            {t("app.subtitle")}
          </span>
        </div>
      </div>

      <div className="relative z-10 flex min-w-0 flex-1 flex-col gap-6">
      {!hasSearched && recommendationsSection}
      {!hasSearched && browseSection}

      {hasSearched && searchBarTop}

      {hasSearched && loading && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.2 }}
        >
          <SearchSkeleton view={searchLogView === "grid" ? "grid" : "list"} />
        </motion.div>
      )}

      {hasSearched && !loading && searchError && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: "spring", stiffness: 300, damping: 25 }}
        >
          <Card className="flex flex-col items-center gap-3 border-[var(--color-surface-border)] bg-[var(--color-dark)] p-6 text-center shadow-[var(--shadow-sm)]">
            <div className="flex flex-col gap-1">
              <p className="font-medium text-[var(--color-lightest)]">{searchError}</p>
              <p className="text-sm text-[var(--color-light)]">{t("search.searchErrorHint")}</p>
            </div>
            <Button type="button" size="sm" onClick={() => void runSearch(query)}>
              {t("common.tryAgain")}
            </Button>
          </Card>
        </motion.div>
      )}

      {hasSearched && !loading && searchFilter === SEARCH_USERS_TYPE && userResults.length > 0 && (
        <motion.div {...listStaggerParentProps}>
          <div className="flex flex-col gap-2">
            {userResults.map((user) => {
              const isOwnProfile = token && me?.user?.id === user.id;
              const showFollowButton = token && !isOwnProfile;
              const followLoading = loadingFollowId === user.id;
              return (
                <motion.div
                  key={user.id}
                  variants={listStaggerItemVariants}
                  className={`${listStaggerItemClassName} flex min-w-0 items-center gap-3 overflow-hidden rounded-lg border border-[var(--color-surface-border)] bg-[var(--color-dark)] p-4 shadow-[var(--shadow-sm)]`}
                >
                  <Link
                    to={`/${user.username ?? user.id}`}
                    className="flex min-w-0 flex-1 items-center gap-3 overflow-hidden text-inherit no-underline transition-opacity hover:opacity-95"
                  >
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--color-mid)]/30 text-lg font-semibold text-[var(--color-lightest)]">
                      {(user.username ?? user.id).slice(0, 1).toUpperCase()}
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <OverflowMarquee className="min-w-0 font-medium text-[var(--color-lightest)]">
                        {user.username ?? user.id}
                      </OverflowMarquee>
                      {user.logCount != null && (
                        <span className="text-xs text-[var(--color-light)]">
                          {t("search.userLogCount", { count: String(user.logCount) })}
                        </span>
                      )}
                    </div>
                  </Link>
                  {showFollowButton && (
                    <Button
                      type="button"
                      variant={user.following ? "secondary" : "default"}
                      size="sm"
                      className="shrink-0"
                      disabled={followLoading}
                      onClick={(e) => handleFollowClick(e, user.id, !!user.following)}
                    >
                      {followLoading ? (
                        t("common.saving")
                      ) : user.following ? (
                        <>
                          <UserCheck className="h-4 w-4 shrink-0" aria-hidden />
                          <span className="ml-1.5">{t("social.following")}</span>
                        </>
                      ) : (
                        t("social.follow")
                      )}
                    </Button>
                  )}
                </motion.div>
              );
            })}
          </div>
        </motion.div>
      )}

      {hasSearched && !loading && !searchError && searchFilter === SEARCH_USERS_TYPE && query && userResults.length === 0 && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: "spring", stiffness: 300, damping: 25 }}
        >
          <Card className="border-[var(--color-surface-border)] bg-[var(--color-dark)] p-6 shadow-[var(--shadow-sm)]">
            <p className="text-center text-[var(--color-light)]">
              {t("search.noUsersFound")}
            </p>
          </Card>
        </motion.div>
      )}

      {hasSearched && !loading && searchFilter !== SEARCH_USERS_TYPE && results.length > 0 && (
        <motion.div {...listStaggerParentProps} className="min-w-0">
          <div
            className={
              searchLogView === "grid"
                ? SEARCH_RESULT_CARD_GRID_MULTI
                : SEARCH_RESULT_CARD_GRID
            }
          >
            {results.map((item) => {
              const userLog = token ? logsByExternalId.get(item.id) : undefined;
              return (
                <motion.div
                  key={item.id}
                  variants={listStaggerItemVariants}
                  className={cn(
                    "min-h-0 min-w-0",
                    searchLogView !== "grid" && "sm:h-full",
                    listStaggerItemClassName
                  )}
                >
                  <SearchResultCard
                    item={item}
                    mediaType={mediaType}
                    view={searchLogView === "grid" ? "grid" : "list"}
                    token={token}
                    userLog={userLog}
                    boardGameProvider={boardGameProvider}
                    onOpen={() => openItemDetail(mediaType, item.id)}
                    t={t}
                  />
                </motion.div>
              );
            })}
          </div>
        </motion.div>
      )}

      {hasSearched && !loading && !searchError && searchFilter !== SEARCH_USERS_TYPE && query && results.length === 0 && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: "spring", stiffness: 300, damping: 25 }}
        >
          <Card className="border-[var(--color-surface-border)] bg-[var(--color-dark)] p-6 shadow-[var(--shadow-sm)]">
            <p className="text-center text-[var(--color-light)]">
              {t("search.noResults")} {t("search.noResultsHint")}
            </p>
          </Card>
        </motion.div>
      )}

      </div>

      {!hasSearched && (
        <div
          className="sticky bottom-[max(5.5rem,calc(4.75rem+env(safe-area-inset-bottom)))] z-30 mt-6 flex min-w-0 justify-center px-4 py-2 md:bottom-[max(1.5rem,env(safe-area-inset-bottom))]"
        >
          <form onSubmit={handleSearch} className="w-full max-w-xl">
            {searchFormContent}
          </form>
        </div>
      )}

      <OnboardingSpotlight
        storageKey={ONBOARDING_SPOTLIGHT_KEYS.searchCategory}
        getTarget={getSearchCategorySpotlightTarget}
        message={t("onboarding.spotlightSearchCategory")}
      />
    </div>
  );
}
