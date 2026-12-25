import { Router } from "express";
import { parseAllowedImageUrl } from "../lib/imageProxyAllowlist.js";

/**
 * GET /api/images/proxy?url=<https image url>
 *
 * Re-serves provider artwork with permissive CORS so the client can draw it on a canvas
 * (share image, ambient colours). Several CDNs (BGG, Kitsu, Ludopedia, Comic Vine) don't send
 * `Access-Control-Allow-Origin`, which taints the canvas and makes export fail.
 */
export const imageProxyRouter = Router();

const MAX_BYTES = 10 * 1024 * 1024;
/** Open Library covers are served by archive.org and regularly take 5–8s. */
const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 3;
const USER_AGENT = "Geeklogs/1.0 (artwork proxy)";

class ProxyError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}

async function fetchAllowedImage(start: URL, signal: AbortSignal): Promise<Response> {
  let current = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetch(current, {
      redirect: "manual",
      signal,
      headers: { "User-Agent": USER_AGENT, Accept: "image/avif,image/webp,image/*;q=0.8" },
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      const next = location ? parseAllowedImageUrl(new URL(location, current).toString()) : null;
      if (!next) throw new ProxyError(502, "Redirect target not allowed");
      current = next;
      continue;
    }
    return res;
  }
  throw new ProxyError(502, "Too many redirects");
}

async function readCapped(res: Response): Promise<Buffer> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BYTES) throw new ProxyError(413, "Image too large");
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      await reader.cancel();
      throw new ProxyError(413, "Image too large");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

imageProxyRouter.get("/proxy", async (req, res) => {
  const target = parseAllowedImageUrl(req.query.url);
  if (!target) {
    res.status(400).json({ error: "Unsupported image URL" });
    return;
  }
  try {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    let upstream = await fetchAllowedImage(target, signal).catch((err: unknown) => {
      if (err instanceof ProxyError || signal.aborted) throw err;
      return null;
    });
    if (!upstream || upstream.status >= 500) {
      upstream = await fetchAllowedImage(target, signal);
    }
    if (!upstream.ok) {
      res.status(upstream.status === 404 ? 404 : 502).json({ error: "Upstream image unavailable" });
      return;
    }
    const contentType = upstream.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
    if (!contentType.startsWith("image/") || contentType === "image/svg+xml") {
      res.status(415).json({ error: "Upstream did not return a raster image" });
      return;
    }
    const body = await readCapped(upstream);
    res.removeHeader("Access-Control-Allow-Credentials");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Type", contentType);
    res.setHeader("Cache-Control", "public, max-age=604800, immutable");
    res.status(200).send(body);
  } catch (err) {
    if (err instanceof ProxyError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    res.status(timedOut ? 504 : 502).json({ error: "Failed to fetch image" });
  }
});
