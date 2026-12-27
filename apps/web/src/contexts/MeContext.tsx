import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useAuth } from "@/contexts/AuthContext";
import { apiFetchSWR, ApiError, getCachedEntry, invalidateApiCache } from "@/lib/api";
import type { ProfileVisibility } from "@geeklogs/shared";

export interface MeResponse {
  user: { id: string; username?: string; email: string; onboarded: boolean };
  theme: "light" | "dark";
  locale: "en" | "pt-BR" | "es";
  /** Monthly activity recap email (default on). */
  recapEmailsEnabled?: boolean;
  visibleMediaTypes: string[];
  profileVisibility?: ProfileVisibility;
  boardGameProvider: "bgg" | "ludopedia";
  animeMangaTitleLanguage: "original" | "english";
  tier: "free" | "beta" | "pro" | "admin";
  subscriptionEndsAt: string | null;
  /** True when the user is still Pro but Stripe is set to cancel at period end. */
  subscriptionCancelAtPeriodEnd?: boolean;
  /** Current Stripe subscription cadence. Used to default the interval toggle on /tiers. */
  subscriptionInterval?: "monthly" | "yearly" | null;
  daysRemaining: number | null; // Pro subscription days left (null if not pro or no end date)
  /** Where the current Pro subscription is billed (if applicable). */
  billingProvider?: "stripe" | "google_play" | null;
  /** Google Play base product id; use with Play Store subscription management URL. */
  googlePlayProductId?: string;
  country?: string; // ISO 3166-1 alpha-2 e.g. BR for pricing
  city?: string;
  cityLabel?: string;
  phone?: string;
  /** Last ISO 4217 currency used when saving a purchase amount (default for spend fields). */
  defaultPurchaseCurrency?: string;
  logCount: number;
  apiKeys: { tmdb: boolean; rawg: boolean; bgg: boolean; ludopedia: boolean; comicvine: boolean };
  /** App-wide flags from server (e.g. admin-toggled UX). */
  featureFlags?: { disableApiKeyRequirements: boolean };
  /** ISO time when the user may start the next board-game collection import (24h cooldown); null if allowed now. */
  boardGameCollectionImportNextAt?: string | null;
  announcements?: {
    betaBanner?: {
      enabled: boolean;
      message: string;
    };
  };
  onboardingSpotlightsDismissed?: string[];
}

interface MeContextValue {
  me: MeResponse | null;
  refetch: () => Promise<void>;
  loading: boolean;
}

const MeContext = createContext<MeContextValue | null>(null);

function searchIdentityKey(me: MeResponse): string {
  return JSON.stringify({
    disableApiKeyRequirements: me.featureFlags?.disableApiKeyRequirements ?? false,
    apiKeys: me.apiKeys,
    boardGameProvider: me.boardGameProvider,
    animeMangaTitleLanguage: me.animeMangaTitleLanguage,
  });
}

export function MeProvider({ children }: { children: ReactNode }) {
  const { token, initializing } = useAuth();
  const cachedMe = getCachedEntry<MeResponse>("GET", "/me");
  const [me, setMe] = useState<MeResponse | null>(() => cachedMe?.data ?? null);
  const [loading, setLoading] = useState(() => !cachedMe);
  const searchIdentityRef = useRef<string | null>(
    cachedMe?.data ? searchIdentityKey(cachedMe.data) : null
  );

  const refetch = useCallback(async () => {
    if (!token) {
      setMe(null);
      setLoading(false);
      searchIdentityRef.current = null;
      return;
    }
    const existing = getCachedEntry<MeResponse>("GET", "/me");
    if (!existing) setLoading(true);
    try {
      const { data } = await apiFetchSWR<MeResponse>("/me", {
        ttlMs: 30_000,
        scope: "global",
        skipAuthRedirect: true,
        priority: "high",
      });
      const nextKey = searchIdentityKey(data);
      if (searchIdentityRef.current != null && searchIdentityRef.current !== nextKey) {
        invalidateApiCache("/search");
      }
      searchIdentityRef.current = nextKey;
      setMe(data);
    } catch (e) {
      setMe(null);
      searchIdentityRef.current = null;
      // Only clear session on 401 (expired/invalid). Timeout or network error should not log the user out.
      if (e instanceof ApiError && e.statusCode === 401) {
        window.dispatchEvent(new CustomEvent("auth:logout"));
      }
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (initializing) return;
    if (!token) {
      setMe(null);
      setLoading(false);
      searchIdentityRef.current = null;
      return;
    }
    refetch();
  }, [token, initializing, refetch]);

  const value: MeContextValue = { me, refetch, loading };

  return <MeContext.Provider value={value}>{children}</MeContext.Provider>;
}

export function useMe(): MeContextValue {
  const ctx = useContext(MeContext);
  if (!ctx) throw new Error("useMe must be used within MeProvider");
  return ctx;
}
