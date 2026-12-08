import { useEffect, useRef, useState } from "react";
import { Crown, Loader2, User } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Logo } from "@/components/Logo";
import { apiFetch } from "@/lib/api";
import type { TFunction } from "@/contexts/LocaleContext";
import { cn } from "@/lib/utils";

function initialsFromName(name: string): string {
  const t = name.trim();
  if (!t) return "?";
  const parts = t.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    const a = parts[0]![0] ?? "";
    const b = parts[parts.length - 1]![0] ?? "";
    return (a + b).toUpperCase() || "?";
  }
  return t.slice(0, 2).toUpperCase() || "?";
}

export type AvatarColor = { backgroundColor: string; color: string };

const AVATAR_COLORS: AvatarColor[] = [
  { backgroundColor: "#3b82f6", color: "#ffffff" },
  { backgroundColor: "#ef4444", color: "#ffffff" },
  { backgroundColor: "#16a34a", color: "#ffffff" },
  { backgroundColor: "#facc15", color: "#422006" },
  { backgroundColor: "#f97316", color: "#ffffff" },
  { backgroundColor: "#8b5cf6", color: "#ffffff" },
  { backgroundColor: "#0891b2", color: "#ffffff" },
  { backgroundColor: "#ec4899", color: "#ffffff" },
  { backgroundColor: "#65a30d", color: "#ffffff" },
  { backgroundColor: "#d946ef", color: "#ffffff" },
  { backgroundColor: "#0d9488", color: "#ffffff" },
  { backgroundColor: "#e11d48", color: "#ffffff" },
];

function avatarColorForIndex(index: number): AvatarColor {
  if (index < AVATAR_COLORS.length) return AVATAR_COLORS[index]!;
  const hue = (index * 137.508) % 360;
  return { backgroundColor: `hsl(${hue} 70% 45%)`, color: "#ffffff" };
}

export function avatarColorsForPlayers(players: ReadonlyArray<{ name: string; appUserId?: string | null }>): AvatarColor[] {
  const used = new Set<number>();
  return players.map((player) => {
    const seed = (player.appUserId || player.name).trim().toLowerCase() || player.name || "?";
    let hash = 0;
    for (let i = 0; i < seed.length; i += 1) {
      hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
    }
    let index = hash % AVATAR_COLORS.length;
    while (used.has(index)) index += 1;
    used.add(index);
    return avatarColorForIndex(index);
  });
}

export function PlayerAvatar({
  name,
  color,
  size = "md",
  winner,
  className,
}: {
  name: string;
  color: AvatarColor;
  size?: "sm" | "md" | "lg";
  winner?: boolean;
  className?: string;
}) {
  const initials = initialsFromName(name);
  const sizeClass =
    size === "sm" ? "h-9 w-9 text-[11px]" : size === "lg" ? "h-12 w-12 text-base" : "h-9 w-9 text-[11px]";

  return (
    <div className={cn("relative inline-flex shrink-0", className)}>
      <div
        className={cn(
          "flex items-center justify-center rounded-full font-semibold",
          sizeClass,
          winner && "ring-2 ring-[var(--btn-gradient-start)]",
        )}
        style={color}
        aria-hidden
      >
        {initials}
      </div>
      {winner && (
        <Crown
          className="absolute -top-2 left-1/2 h-4 w-4 -translate-x-1/2 text-amber-400 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]"
          aria-hidden
        />
      )}
    </div>
  );
}

export function MatchPlayerNameField({
  value,
  appUserId,
  onChange,
  excludeUserId,
  t,
}: {
  value: string;
  appUserId?: string | null;
  onChange: (next: { name: string; appUserId?: string | null }) => void;
  excludeUserId?: string;
  t: TFunction;
}) {
  const [open, setOpen] = useState(false);
  const [debounced, setDebounced] = useState(value);
  const [loading, setLoading] = useState(false);
  const [appHits, setAppHits] = useState<{ id: string; username?: string }[]>([]);
  const [customHits, setCustomHits] = useState<{ id: string; label: string }[]>([]);
  const wrapRef = useRef<HTMLDivElement>(null);
  const fetchGen = useRef(0);

  useEffect(() => {
    const h = setTimeout(() => setDebounced(value), 220);
    return () => clearTimeout(h);
  }, [value]);

  useEffect(() => {
    function onDocMouseDown(e: MouseEvent) {
      const el = wrapRef.current;
      if (!el || el.contains(e.target as Node)) return;
      setOpen(false);
    }
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, []);

  useEffect(() => {
    if (!open) return;
    const q = debounced.trim();
    const gen = ++fetchGen.current;
    setLoading(true);
    void (async () => {
      try {
        const customPath = q
          ? `/me/board-game-custom-opponents?q=${encodeURIComponent(q)}`
          : "/me/board-game-custom-opponents";
        const [customRes, userRes] = await Promise.all([
          apiFetch<{ data: { id: string; label: string }[] }>(customPath),
          q.length >= 1
            ? apiFetch<{ users: { id: string; username?: string }[] }>(`/search/users?q=${encodeURIComponent(q)}`)
            : Promise.resolve({ users: [] as { id: string; username?: string }[] }),
        ]);
        if (gen !== fetchGen.current) return;
        setCustomHits(customRes.data ?? []);
        const users = (userRes.users ?? []).filter((u) => u.id !== excludeUserId && u.username);
        setAppHits(users);
      } catch {
        if (gen !== fetchGen.current) return;
        setCustomHits([]);
        setAppHits([]);
      } finally {
        if (gen === fetchGen.current) setLoading(false);
      }
    })();
  }, [open, debounced, excludeUserId]);

  const trimmed = value.trim();
  const showSuggestions = open && (loading || appHits.length > 0 || customHits.length > 0 || trimmed.length > 0);

  return (
    <div ref={wrapRef} className="relative min-w-0">
      <Input
        placeholder={t("boardGameMatches.playerName")}
        value={value}
        onChange={(e) => onChange({ name: e.target.value, appUserId: null })}
        onFocus={() => setOpen(true)}
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={showSuggestions}
        className="rounded-[10px] border-[var(--color-surface-border)] bg-[var(--color-dark)]"
        aria-label={t("boardGameMatches.playerName")}
      />
      {showSuggestions && (
        <div
          role="listbox"
          className="absolute z-50 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-[var(--color-mid)]/35 bg-[var(--color-darkest)] py-1 shadow-xl ring-1 ring-black/20"
        >
          {loading && (
            <div className="flex items-center justify-center gap-2 px-3 py-2.5 text-xs text-[var(--color-light)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden />
            </div>
          )}
          {!loading && appHits.length > 0 && (
            <div className="px-2 pt-1">
              <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--color-light)]/80">
                {t("boardGameMatches.suggestionsAppMembers")}
              </p>
              {appHits.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  role="option"
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm text-[var(--color-lightest)] hover:bg-[var(--color-mid)]/20",
                    appUserId === u.id && "bg-[var(--color-mid)]/15 ring-1 ring-[var(--btn-gradient-start)]/25"
                  )}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onChange({ name: u.username ?? "", appUserId: u.id });
                    setOpen(false);
                  }}
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--color-mid)]/25 p-1 ring-1 ring-[var(--color-mid)]/30">
                    <Logo className="h-5 w-5 object-contain" alt="" />
                  </span>
                  <span className="min-w-0 truncate font-medium">{u.username}</span>
                </button>
              ))}
            </div>
          )}
          {!loading && customHits.length > 0 && (
            <div className="px-2 pt-1">
              <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--color-light)]/80">
                {t("boardGameMatches.suggestionsSavedNames")}
              </p>
              {customHits.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="option"
                  className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm text-[var(--color-lightest)] hover:bg-[var(--color-mid)]/20"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onChange({ name: c.label, appUserId: null });
                    setOpen(false);
                  }}
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--color-mid)]/20 text-[var(--color-light)] ring-1 ring-[var(--color-mid)]/25">
                    <User className="h-4 w-4" aria-hidden />
                  </span>
                  <span className="min-w-0 truncate font-medium">{c.label}</span>
                </button>
              ))}
            </div>
          )}
          {trimmed.length > 0 && (
            <div className="border-t border-[var(--color-mid)]/20 px-2 py-1">
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs text-[var(--color-light)] hover:bg-[var(--color-mid)]/15 hover:text-[var(--color-lightest)]"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange({ name: trimmed, appUserId: null });
                  setOpen(false);
                }}
              >
                {t("boardGameMatches.useTypedAsCustom", { name: trimmed })}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
