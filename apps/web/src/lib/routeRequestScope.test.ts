import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./persistClientCache.js", () => ({
  loadPersistedGetCache: vi.fn().mockResolvedValue([]),
  schedulePersistGetEntry: vi.fn(),
  scheduleDeletePersistedKeysMatching: vi.fn(),
}));

type PendingFetch = { url: string; signal?: AbortSignal; respond: (body: unknown) => void };

function installControllableFetch(): PendingFetch[] {
  const calls: PendingFetch[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(
      (url: string, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          const signal = init?.signal ?? undefined;
          const abort = () => reject(new DOMException("The operation was aborted.", "AbortError"));
          if (signal?.aborted) return abort();
          signal?.addEventListener("abort", abort, { once: true });
          calls.push({
            url,
            signal,
            respond: (body) =>
              resolve(
                new Response(JSON.stringify(body), {
                  status: 200,
                  headers: { "Content-Type": "application/json" },
                })
              ),
          });
        })
    )
  );
  return calls;
}

async function loadModules() {
  vi.resetModules();
  const api = await import("./api");
  const scope = await import("./routeRequestScope");
  return { api, scope };
}

function navigate(pathname: string, enterRouteScope: (p: string) => void): void {
  window.history.pushState({}, "", pathname);
  enterRouteScope(pathname);
}

const PENDING = Symbol("pending");
function settledWithin<T>(promise: Promise<T>, ms = 30): Promise<T | typeof PENDING> {
  return Promise.race([promise, new Promise<typeof PENDING>((r) => setTimeout(() => r(PENDING), ms))]);
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("routeScopeKey", () => {
  it("groups paths by their first segment", async () => {
    const { scope } = await loadModules();
    expect(scope.routeScopeKey("/")).toBe("/");
    expect(scope.routeScopeKey("/search")).toBe("/search");
    expect(scope.routeScopeKey("/item/movies/42")).toBe("/item");
    expect(scope.routeScopeKey("/felipe/store")).toBe("/felipe");
  });
});

describe("route-scoped API requests", () => {
  beforeEach(() => {
    window.history.pushState({}, "", "/search");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("aborts a page's GETs when leaving it and never settles the caller", async () => {
    const calls = installControllableFetch();
    const { api, scope } = await loadModules();
    navigate("/search", scope.enterRouteScope);

    const request = api.apiFetch("/search/browse?type=movies");
    await flush();
    expect(calls).toHaveLength(1);

    navigate("/movies", scope.enterRouteScope);
    expect(calls[0]!.signal?.aborted).toBe(true);
    await expect(settledWithin(request)).resolves.toBe(PENDING);
    expect(scope.consumeInterruptedRouteScope("/search")).toBe(true);
    expect(scope.consumeInterruptedRouteScope("/search")).toBe(false);
  });

  it("does not retry a request whose page was left", async () => {
    const calls = installControllableFetch();
    const { api, scope } = await loadModules();
    navigate("/search", scope.enterRouteScope);

    void api.apiFetch("/search/recommendations");
    await flush();
    navigate("/movies", scope.enterRouteScope);
    await new Promise((r) => setTimeout(r, 50));
    expect(calls).toHaveLength(1);
  });

  it("keeps global reads and mutations running across navigation", async () => {
    const calls = installControllableFetch();
    const { api, scope } = await loadModules();
    navigate("/search", scope.enterRouteScope);

    const me = api.apiFetch<{ id: string }>("/me", { scope: "global" });
    const save = api.apiFetch<{ ok: boolean }>("/logs", { method: "POST", body: "{}" });
    await flush();
    navigate("/movies", scope.enterRouteScope);

    expect(calls.every((c) => !c.signal?.aborted)).toBe(true);
    calls.find((c) => c.url.endsWith("/me"))!.respond({ id: "u1" });
    calls.find((c) => c.url.endsWith("/logs"))!.respond({ ok: true });
    await expect(me).resolves.toEqual({ id: "u1" });
    await expect(save).resolves.toEqual({ ok: true });
    expect(scope.consumeInterruptedRouteScope("/search")).toBe(false);
  });

  it("does not cancel when navigating within the same route segment", async () => {
    const calls = installControllableFetch();
    const { api, scope } = await loadModules();
    navigate("/item/movies/1", scope.enterRouteScope);

    const request = api.apiFetch<{ id: number }>("/items/movies/1");
    await flush();
    navigate("/item/movies/2", scope.enterRouteScope);

    expect(calls[0]!.signal?.aborted).toBe(false);
    calls[0]!.respond({ id: 1 });
    await expect(request).resolves.toEqual({ id: 1 });
  });

  it("re-issues a deduped SWR request for a caller whose route is still active", async () => {
    const calls = installControllableFetch();
    const { api, scope } = await loadModules();
    navigate("/search", scope.enterRouteScope);

    const fromSearch = api.apiFetchSWR("/logs/counts");
    await flush();
    expect(calls).toHaveLength(1);

    // The next page mounts and joins the in-flight request before the old route is torn down.
    window.history.pushState({}, "", "/dashboard");
    const fromDashboard = api.apiFetchSWR<{ total: number }>("/logs/counts");
    await flush();
    scope.enterRouteScope("/dashboard");
    await flush();

    expect(calls).toHaveLength(2);
    expect(calls[1]!.signal?.aborted).toBe(false);
    calls[1]!.respond({ total: 3 });
    await expect(fromDashboard).resolves.toEqual({ data: { total: 3 }, fromCache: false });
    await expect(settledWithin(fromSearch)).resolves.toBe(PENDING);
  });
});

describe("SWR request sharing", () => {
  beforeEach(() => {
    window.history.pushState({}, "", "/dashboard");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("re-issues for a joiner when the original caller aborts", async () => {
    const calls = installControllableFetch();
    const { api } = await loadModules();

    const first = new AbortController();
    const owner = api.apiFetchSWR("/logs?mediaType=movies&limit=12", { signal: first.signal });
    await flush();
    const joiner = api.apiFetchSWR<{ data: string[] }>("/logs?mediaType=movies&limit=12");
    await flush();
    first.abort();
    await flush();

    expect(calls).toHaveLength(2);
    calls[1]!.respond({ data: ["m1"] });
    await expect(joiner).resolves.toEqual({ data: { data: ["m1"] }, fromCache: false });
    await expect(owner).rejects.toMatchObject({ name: "AbortError" });
  });

  it("shares one /me request between session validation and SWR readers", async () => {
    const calls = installControllableFetch();
    const { api } = await loadModules();

    const session = api.apiFetchFresh<{ id: string }>("/me", { scope: "global" });
    const meContext = api.apiFetchSWR<{ id: string }>("/me", { scope: "global" });
    await flush();

    expect(calls).toHaveLength(1);
    calls[0]!.respond({ id: "u1" });
    await expect(session).resolves.toEqual({ id: "u1" });
    await expect(meContext).resolves.toEqual({ data: { id: "u1" }, fromCache: false });
  });
});

describe("low-priority prefetch", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("waits for the API to answer once before sending prefetches", async () => {
    const calls = installControllableFetch();
    const { api, scope } = await loadModules();
    navigate("/dashboard", scope.enterRouteScope);

    const prefetch = api.apiFetch("/logs/stats?group=summary", { priority: "low" });
    await flush();
    expect(calls).toHaveLength(0);

    const me = api.apiFetch("/me", { scope: "global" });
    await flush();
    expect(calls).toHaveLength(1);
    calls[0]!.respond({ id: "u1" });
    await me;
    await flush();

    expect(calls).toHaveLength(2);
    expect(calls[1]!.url).toContain("/logs/stats?group=summary");
    calls[1]!.respond({ ok: true });
    await expect(prefetch).resolves.toEqual({ ok: true });
  });
});
