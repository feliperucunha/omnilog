import type { Log } from "@geeklogs/shared";

/** Sentinel season number for "Final Season" titles so they sort last. */
const FINAL_SEASON = 1000;

const ROMAN: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 };

function toNumber(raw: string): number | null {
  const lower = raw.toLowerCase();
  if (/^\d+$/.test(lower)) return Number(lower);
  return ROMAN[lower] ?? null;
}

export type SeasonMarker = { season: number | null; part: number | null };

export type ParsedAnimeTitle = {
  /** Title with season / part markers removed, original casing. */
  base: string;
  /** Normalized base used to match seasons of the same series. */
  key: string;
  /** Null when the title carries no season or part marker. */
  marker: SeasonMarker | null;
};

const SEP = String.raw`\s*[:\-–—]?\s*`;
const NUM = String.raw`(\d{1,3}|[ivx]{1,4})`;

const TRAILING_PATTERNS: Array<{ re: RegExp; apply: (m: RegExpMatchArray, marker: SeasonMarker) => void }> = [
  { re: new RegExp(`${SEP}\\b(?:the\\s+)?final\\s+season$`, "i"), apply: (_m, k) => (k.season ??= FINAL_SEASON) },
  {
    re: new RegExp(`${SEP}\\b(?:season|temporada|saison)\\s*${NUM}$`, "i"),
    apply: (m, k) => (k.season ??= toNumber(m[1])),
  },
  { re: /\s+s(\d{1,2})$/i, apply: (m, k) => (k.season ??= Number(m[1])) },
  {
    re: new RegExp(`${SEP}\\b(\\d{1,2})(?:st|nd|rd|th)\\s+season$`, "i"),
    apply: (m, k) => (k.season ??= Number(m[1])),
  },
  { re: new RegExp(`${SEP}\\b(?:part|cour|pt\\.?)\\s*${NUM}$`, "i"), apply: (m, k) => (k.part ??= toNumber(m[1])) },
  { re: /\s+(ii|iii|iv|vi|vii|viii|ix)$/i, apply: (m, k) => (k.season ??= toNumber(m[1])) },
  {
    re: /\s+([2-9]|1\d|20)$/,
    apply: (m, k) => (k.season ??= Number(m[1])),
  },
];

/** "Mushoku Tensei II: Isekai…" → marker before a subtitle. */
const MID_MARKER = new RegExp(
  `^(.+?)\\s+(?:season\\s*${NUM}|(\\d{1,2})(?:st|nd|rd|th)\\s+season|(ii|iii|iv|vi|vii|viii|ix))(\\s*[:\\-–—]\\s+.+)$`,
  "i"
);

export function normalizeSeriesKey(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff]+/g, " ")
    .trim();
}

export function parseAnimeTitle(title: string): ParsedAnimeTitle {
  let base = title.trim().replace(/\s*\((?:19|20)\d{2}\)$/, "");
  const marker: SeasonMarker = { season: null, part: null };
  let found = false;

  for (let changed = true; changed; ) {
    changed = false;
    for (const { re, apply } of TRAILING_PATTERNS) {
      const m = base.match(re);
      if (!m || m.index == null || m.index === 0) continue;
      apply(m, marker);
      base = base.slice(0, m.index).trim();
      found = changed = true;
      break;
    }
  }

  const mid = base.match(MID_MARKER);
  if (mid) {
    marker.season ??= toNumber(mid[2] ?? mid[3] ?? mid[4] ?? "");
    base = `${mid[1]}${mid[5]}`.trim();
    found = true;
  }

  base = base.replace(/[\s:\-–—]+$/, "");
  const key = normalizeSeriesKey(base);
  if (key.length < 2) return { base: title.trim(), key: normalizeSeriesKey(title), marker: null };
  return { base, key, marker: found ? marker : null };
}

function markerOrder(marker: SeasonMarker | null): number {
  return (marker?.season ?? 1) * 100 + (marker?.part ?? 0);
}

export function formatSeasonLabel(marker: SeasonMarker | null, index: number): string {
  if (!marker) return String(index + 1);
  if (marker.season === FINAL_SEASON) return marker.part ? `F·${marker.part}` : "F";
  const season = marker.season ?? 1;
  return marker.part ? `${season}·${marker.part}` : String(season);
}

export type AnimeSeason = { log: Log; label: string };

export type AnimeLogGroup =
  | { kind: "single"; log: Log }
  | { kind: "series"; key: string; title: string; seasons: AnimeSeason[] };

/**
 * Groups seasons of the same anime. Logs are linked when the API reports a sequel/prequel edge
 * between them, or when their titles match once season / part markers are removed.
 * Groups keep the list position of their first member; seasons are ordered prequel → sequel.
 */
export function groupAnimeSeasons(logs: Log[], edges: ReadonlyArray<readonly [string, string]> = []): AnimeLogGroup[] {
  const parsed = logs.map((log) => parseAnimeTitle(log.title));
  const parent = logs.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  };

  const byKey = new Map<string, number>();
  parsed.forEach((p, i) => {
    const first = byKey.get(p.key);
    if (first == null) byKey.set(p.key, i);
    else union(first, i);
  });

  const byExternalId = new Map<string, number[]>();
  logs.forEach((log, i) => {
    const list = byExternalId.get(log.externalId) ?? [];
    list.push(i);
    byExternalId.set(log.externalId, list);
  });
  const sequelsOf = new Map<number, number[]>();
  for (const [prequel, sequel] of edges) {
    for (const a of byExternalId.get(prequel) ?? []) {
      for (const b of byExternalId.get(sequel) ?? []) {
        if (a === b) continue;
        union(a, b);
        sequelsOf.set(a, [...(sequelsOf.get(a) ?? []), b]);
      }
    }
  }

  const members = new Map<number, number[]>();
  logs.forEach((_, i) => {
    const root = find(i);
    members.set(root, [...(members.get(root) ?? []), i]);
  });

  const out: AnimeLogGroup[] = [];
  const emitted = new Set<number>();
  logs.forEach((log, i) => {
    const root = find(i);
    if (emitted.has(root)) return;
    emitted.add(root);
    const group = members.get(root) ?? [i];
    if (group.length < 2) {
      out.push({ kind: "single", log });
      return;
    }
    const ordered = orderSeasons(group, logs, parsed, sequelsOf);
    out.push({
      kind: "series",
      key: `anime-series:${logs[ordered[0]].externalId}`,
      title: parsed[ordered[0]].base,
      seasons: ordered.map((idx, position) => ({
        log: logs[idx],
        label: formatSeasonLabel(parsed[idx].marker, position),
      })),
    });
  });
  return out;
}

/** Topological order over API sequel edges; ties broken by title marker, then creation date. */
function orderSeasons(
  group: number[],
  logs: Log[],
  parsed: ParsedAnimeTitle[],
  sequelsOf: Map<number, number[]>
): number[] {
  const inGroup = new Set(group);
  const indegree = new Map(group.map((i) => [i, 0]));
  for (const i of group) {
    for (const s of sequelsOf.get(i) ?? []) {
      if (inGroup.has(s)) indegree.set(s, (indegree.get(s) ?? 0) + 1);
    }
  }
  const rank = (i: number) => markerOrder(parsed[i].marker);
  const compare = (a: number, b: number) =>
    rank(a) - rank(b) || logs[a].createdAt.localeCompare(logs[b].createdAt) || a - b;

  const ready = group.filter((i) => indegree.get(i) === 0).sort(compare);
  const ordered: number[] = [];
  while (ready.length > 0) {
    const next = ready.shift()!;
    ordered.push(next);
    for (const s of sequelsOf.get(next) ?? []) {
      if (!inGroup.has(s)) continue;
      const d = (indegree.get(s) ?? 0) - 1;
      indegree.set(s, d);
      if (d === 0) {
        ready.push(s);
        ready.sort(compare);
      }
    }
  }
  if (ordered.length < group.length) {
    const rest = group.filter((i) => !ordered.includes(i)).sort(compare);
    ordered.push(...rest);
  }
  return ordered;
}
