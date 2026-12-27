/**
 * Route-scoped request cancellation.
 *
 * GETs are tagged with the top-level route segment active when they start ("/search", "/movies", ...).
 * Leaving that segment aborts its in-flight requests (including queued retries), so a slow cold API
 * is not kept busy with work for a page the user already left. Navigating inside one segment
 * (e.g. /item/movies/1 -> /item/movies/2) does not cancel anything.
 */

type ScopeState = { controller: AbortController; pending: number };

const scopes = new Map<string, ScopeState>();
/** Scopes whose requests were aborted mid-flight; kept-alive panes reload when they become active again. */
const interruptedScopes = new Set<string>();
let activeScopeKey: string | null = null;

export function routeScopeKey(pathname: string): string {
  const first = pathname.split("/").find((segment) => segment.length > 0);
  return first ? `/${first}` : "/";
}

export function currentRouteScopeKey(): string {
  if (typeof window === "undefined") return "/";
  return routeScopeKey(window.location.pathname);
}

export type RouteRequestHandle = { signal: AbortSignal; end: () => void };

/** Registers an in-flight request against the current route. Call `end()` once it settles. */
export function beginRouteRequest(): RouteRequestHandle {
  const key = currentRouteScopeKey();
  let state = scopes.get(key);
  if (!state) {
    state = { controller: new AbortController(), pending: 0 };
    scopes.set(key, state);
  }
  const owned = state;
  owned.pending += 1;
  let ended = false;
  return {
    signal: owned.controller.signal,
    end: () => {
      if (ended) return;
      ended = true;
      owned.pending = Math.max(0, owned.pending - 1);
      if (owned.pending === 0 && scopes.get(key) === owned && key !== activeScopeKey) {
        scopes.delete(key);
      }
    },
  };
}

/** Call on every location change; aborts requests that belong to other route segments. */
export function enterRouteScope(pathname: string): void {
  const key = routeScopeKey(pathname);
  if (key === activeScopeKey) return;
  activeScopeKey = key;
  for (const [scopeKey, state] of scopes) {
    if (scopeKey === key) continue;
    if (state.pending > 0) interruptedScopes.add(scopeKey);
    state.controller.abort();
    scopes.delete(scopeKey);
  }
}

/** True once per interruption: the route had requests aborted when the user navigated away. */
export function consumeInterruptedRouteScope(pathname: string): boolean {
  return interruptedScopes.delete(routeScopeKey(pathname));
}

/** Rejection used internally when a request is dropped because its route was left. */
export class RouteNavigationAbortError extends Error {
  constructor() {
    super("Request cancelled after navigating away");
    this.name = "RouteNavigationAbortError";
  }
}

export function isRouteNavigationAbort(err: unknown): err is RouteNavigationAbortError {
  return err instanceof RouteNavigationAbortError;
}

/**
 * Callers of a request whose page was left never hear back: no error toast, no state update on a
 * hidden page. Kept-alive panes are remounted on return (see `consumeInterruptedRouteScope`).
 */
export function dropOnRouteAbort<T>(promise: Promise<T>): Promise<T> {
  return promise.catch((err: unknown) => {
    if (isRouteNavigationAbort(err)) return new Promise<T>(() => {});
    throw err;
  });
}

export function resetRouteRequestScopesForTests(): void {
  for (const state of scopes.values()) state.controller.abort();
  scopes.clear();
  interruptedScopes.clear();
  activeScopeKey = null;
}
