import {
  Suspense,
  lazy,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ComponentType,
} from "react";
import { useOutlet, useLocation } from "react-router-dom";
import { routeOutletClassName } from "@/lib/motionPolicy";
import { useAuth } from "@/contexts/AuthContext";
import { Dashboard } from "@/pages/Dashboard";
import { cn } from "@/lib/utils";
import { consumeInterruptedRouteScope } from "@/lib/routeRequestScope";
import { KeptPaneProvider } from "@/contexts/KeptPaneContext";

const CHUNK_RELOAD_ONCE_KEY = "geeklogs_chunk_reload_once";

const isChunkLoadError = (error: unknown): boolean => {
  const message =
    typeof error === "string"
      ? error
      : error instanceof Error
        ? error.message
        : "";
  const lower = message.toLowerCase();
  return (
    lower.includes("failed to fetch dynamically imported module") ||
    lower.includes("importing a module script failed") ||
    lower.includes("loading chunk")
  );
};

const lazyWithChunkRecovery = <T extends ComponentType<unknown>>(
  importer: () => Promise<{ default: T }>
) =>
  lazy(async () => {
    try {
      const mod = await importer();
      if (typeof window !== "undefined") {
        sessionStorage.removeItem(CHUNK_RELOAD_ONCE_KEY);
      }
      return mod;
    } catch (error) {
      if (
        typeof window !== "undefined" &&
        isChunkLoadError(error) &&
        sessionStorage.getItem(CHUNK_RELOAD_ONCE_KEY) !== "1"
      ) {
        sessionStorage.setItem(CHUNK_RELOAD_ONCE_KEY, "1");
        window.location.reload();
        return new Promise<never>(() => {});
      }
      throw error;
    }
  });

const Search = lazyWithChunkRecovery(() => import("@/pages/Search").then((m) => ({ default: m.Search })));
const Statistics = lazyWithChunkRecovery(() =>
  import("@/pages/Statistics").then((m) => ({ default: m.Statistics }))
);

const KEEP_ALIVE_CLASS = `${routeOutletClassName} flex min-w-0 w-full shrink-0 flex-col`;
/** Fill the scrollport (Search). Statistics/Dashboard must grow with content so widgets are not clipped. */
const KEEP_ALIVE_FILL_CLASS = `${KEEP_ALIVE_CLASS} min-h-0 flex-1`;

function KeptPane({
  active,
  resumeToken = 0,
  fill,
  children,
}: {
  active: boolean;
  resumeToken?: number;
  fill?: boolean;
  children: React.ReactNode;
}) {
  const paneState = useMemo(() => ({ active, resumeToken }), [active, resumeToken]);
  return (
    <div
      hidden={!active}
      className={cn(fill ? KEEP_ALIVE_FILL_CLASS : KEEP_ALIVE_CLASS, !active && "hidden")}
      aria-hidden={!active}
    >
      <KeptPaneProvider value={paneState}>
        <Suspense
          fallback={
            <div className="min-h-[28vh] animate-pulse rounded-xl bg-[var(--color-mid)]/10" aria-hidden />
          }
        >
          {children}
        </Suspense>
      </KeptPaneProvider>
    </div>
  );
}

/**
 * Keep Search / Dashboard / Statistics mounted after first visit so returning to a tab
 * does not refetch browse rails or drop in-memory page state.
 */
export function AnimatedOutlet() {
  const location = useLocation();
  const outlet = useOutlet();
  const { token } = useAuth();

  const isSearch = location.pathname === "/search";
  const isDashboard = location.pathname === "/dashboard";
  const isStatistics = location.pathname === "/statistics";
  const isKept = isSearch || isDashboard || isStatistics;
  const showGuardOutlet = (isDashboard || isStatistics) && !token;

  const [seenSearch, setSeenSearch] = useState(isSearch);
  const [seenDashboard, setSeenDashboard] = useState(isDashboard);
  const [seenStatistics, setSeenStatistics] = useState(isStatistics);

  useEffect(() => {
    if (isSearch) setSeenSearch(true);
    if (isDashboard && token) setSeenDashboard(true);
    if (isStatistics && token) setSeenStatistics(true);
  }, [isSearch, isDashboard, isStatistics, token]);

  useEffect(() => {
    if (!token) {
      setSeenDashboard(false);
      setSeenStatistics(false);
    }
  }, [token]);

  /**
   * A hidden pane's in-flight requests are cancelled when the user leaves it. On return, Search
   * resumes in place (it holds the typed query and results in memory); Dashboard and Statistics,
   * which were still loading, remount and repaint from the URL and SWR cache.
   */
  const [paneGeneration, setPaneGeneration] = useState<Record<string, number>>({});
  useLayoutEffect(() => {
    if (!isKept || !consumeInterruptedRouteScope(location.pathname)) return;
    setPaneGeneration((prev) => ({
      ...prev,
      [location.pathname]: (prev[location.pathname] ?? 0) + 1,
    }));
  }, [isKept, location.pathname]);

  return (
    <>
      {seenSearch ? (
        <KeptPane active={isSearch} resumeToken={paneGeneration["/search"] ?? 0} fill>
          <Search />
        </KeptPane>
      ) : null}
      {seenDashboard && token ? (
        <KeptPane key={`dashboard-${paneGeneration["/dashboard"] ?? 0}`} active={isDashboard}>
          <Dashboard />
        </KeptPane>
      ) : null}
      {seenStatistics && token ? (
        <KeptPane key={`statistics-${paneGeneration["/statistics"] ?? 0}`} active={isStatistics}>
          <Statistics />
        </KeptPane>
      ) : null}
      {isKept && !showGuardOutlet ? null : <div className={KEEP_ALIVE_CLASS}>{outlet}</div>}
    </>
  );
}
