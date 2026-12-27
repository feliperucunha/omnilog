import { readFile } from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { IN_PROGRESS_STATUSES, SPEND_TRACKED_MEDIA_TYPES } from "@geeklogs/shared";
import { prisma } from "./prisma.js";
import { logSpendStatsDateWhereHalfOpen } from "./purchaseFields.js";
import { rollupHoursFromCompletedLogs, type CompletedLogForHours } from "./completedLogHours.js";
import { attachBoardGameSessionHours } from "./boardGameSessionHours.js";
import { buildBoardGameMatchStatsWhere } from "./statsCategoryMetrics.js";
import { isSmtpConfigured, sendMonthlyDigestEmail } from "./email.js";
import { APP_SETTING_KEYS, getAppSettingValue, upsertAppSettingValue } from "./appSettings.js";
import { formatDigestMonthLabel, normalizeDigestLocale } from "./digestI18n.js";
import {
  DIGEST_IN_PROGRESS_LIMIT,
  countActiveDays,
  summarizeCompletedLogs,
  toDigestTitleRef,
  type DigestTitleRef,
  type UserDigestStats,
} from "./monthlyDigestSummary.js";
import { buildDigestHtml, buildDigestText, digestSubject } from "./monthlyDigestTemplate.js";

export type { UserDigestStats } from "./monthlyDigestSummary.js";

/** Embedded logo: same CID in HTML img and nodemailer attachment. */
export const DIGEST_LOGO_CID = "geeklogs-logo@geeklogs";

export type DigestPeriod = {
  start: Date;
  endExclusive: Date;
};

/** Stable id for the digest window, e.g. `2026-02` for all of February UTC. */
export function digestPeriodKey(period: DigestPeriod): string {
  const y = period.start.getUTCFullYear();
  const m = period.start.getUTCMonth() + 1;
  return `${y}-${String(m).padStart(2, "0")}`;
}

/**
 * Previous calendar month in UTC [start, endExclusive), e.g. in March 2025 → all of February 2025.
 * Automated monthly jobs can call this on the 1st of each month.
 */
export function getPreviousCalendarMonthUtc(now: Date = new Date()): DigestPeriod {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const endExclusive = new Date(Date.UTC(y, m, 1, 0, 0, 0, 0));
  const start = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0, 0));
  return {
    start,
    endExclusive,
  };
}

const BOARDGAMES_MEDIA = "boardgames" as const;

const HOURS_LOG_SELECT = {
  id: true,
  completedAt: true,
  contentHours: true,
  startedAt: true,
  mediaType: true,
  hoursToBeat: true,
  matchesPlayed: true,
  pagesRead: true,
} as const;

async function rollupHours(logs: CompletedLogForHours[]) {
  return rollupHoursFromCompletedLogs(await attachBoardGameSessionHours(logs));
}

export async function computeUserDigestStats(userId: string, period: DigestPeriod): Promise<UserDigestStats> {
  const { start, endExclusive } = period;
  const window = { gte: start, lt: endExclusive };
  const previousStart = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - 1, 1));
  const yearStart = new Date(Date.UTC(start.getUTCFullYear(), 0, 1));
  const inProgressWhere = { userId, status: { in: [...IN_PROGRESS_STATUSES] } };

  const [
    addedLogs,
    reviewsCount,
    completedLogs,
    previousCompletedLogs,
    yearToDateCompleted,
    purchaseLogs,
    boardGameMatches,
    inProgressCount,
    inProgressLogs,
  ] = await Promise.all([
    prisma.log.findMany({
      where: { userId, createdAt: window },
      select: { createdAt: true, mediaType: true },
    }),
    prisma.log.count({
      where: { userId, grade: { not: null }, updatedAt: window },
    }),
    prisma.log.findMany({
      where: { userId, completedAt: window },
      select: { ...HOURS_LOG_SELECT, title: true, externalId: true, image: true, grade: true, genres: true },
    }),
    prisma.log.findMany({
      where: { userId, completedAt: { gte: previousStart, lt: start } },
      select: HOURS_LOG_SELECT,
    }),
    prisma.log.count({
      where: { userId, completedAt: { gte: yearStart, lt: endExclusive } },
    }),
    prisma.log.findMany({
      where: {
        userId,
        purchaseAmountMinor: { not: null },
        purchaseCurrency: { not: null },
        mediaType: { in: [...SPEND_TRACKED_MEDIA_TYPES] },
        AND: [logSpendStatsDateWhereHalfOpen(window)],
      },
      select: { purchaseAmountMinor: true, purchaseCurrency: true },
    }),
    prisma.boardGameMatch.findMany({
      where: buildBoardGameMatchStatsWhere(userId, { playedAtWhere: { playedAt: window } }),
      select: { playedAt: true },
    }),
    prisma.log.count({ where: inProgressWhere }),
    prisma.log.findMany({
      where: inProgressWhere,
      orderBy: { updatedAt: "desc" },
      take: DIGEST_IN_PROGRESS_LIMIT,
      select: { title: true, mediaType: true, externalId: true, image: true },
    }),
  ]);

  const [completedHours, previousHours] = await Promise.all([
    rollupHours(completedLogs),
    rollupHours(previousCompletedLogs),
  ]);

  const spendByCurrency: Record<string, number> = {};
  for (const row of purchaseLogs) {
    const n = row.purchaseAmountMinor;
    const cur = row.purchaseCurrency?.toUpperCase();
    if (n == null || cur == null) continue;
    spendByCurrency[cur] = (spendByCurrency[cur] ?? 0) + n;
  }

  return {
    logsAdded: addedLogs.length,
    completedCount: completedLogs.length,
    reviewsCount,
    totalHours: completedHours.totalHours,
    logsWithPositiveHours: completedHours.logsWithPositiveHours,
    spendByCurrency,
    boardGameSessionsLogged: boardGameMatches.length,
    boardGamesCompleted: completedLogs.filter((l) => l.mediaType === BOARDGAMES_MEDIA).length,
    boardGamesAdded: addedLogs.filter((l) => l.mediaType === BOARDGAMES_MEDIA).length,
    activeDays: countActiveDays([
      ...addedLogs.map((l) => l.createdAt),
      ...completedLogs.map((l) => l.completedAt),
      ...boardGameMatches.map((m) => m.playedAt),
    ]),
    previous: { completedCount: previousCompletedLogs.length, totalHours: previousHours.totalHours },
    yearToDateCompleted,
    completed: summarizeCompletedLogs(completedLogs),
    inProgress: {
      count: inProgressCount,
      items: inProgressLogs.flatMap((l): DigestTitleRef[] => {
        const ref = toDigestTitleRef(l);
        return ref ? [ref] : [];
      }),
    },
  };
}

function appOriginForDigest(): string {
  const raw = process.env.WEB_ORIGIN?.trim() || "http://localhost:5173";
  return raw.replace(/\/$/, "");
}

/**
 * Load logo bytes for CID embedding. Set DIGEST_LOGO_PATH to an absolute path in production if the
 * monorepo path is not available (e.g. minimal Docker image).
 */
export async function loadDigestLogoBuffer(): Promise<Buffer | null> {
  const envPath = process.env.DIGEST_LOGO_PATH?.trim();
  if (envPath) {
    try {
      return await readFile(envPath);
    } catch {
      console.warn("[monthlyDigest] DIGEST_LOGO_PATH read failed:", envPath);
    }
  }
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [path.join(__dirname, "../../../web/public/logo.png")];
  for (const p of candidates) {
    try {
      return await readFile(p);
    } catch {
      /* try next */
    }
  }
  console.warn(
    "[monthlyDigest] Logo file not found; digest will use text branding. Set DIGEST_LOGO_PATH or ensure apps/web/public/logo.png exists relative to the API."
  );
  return null;
}

export type SendDigestOutcome =
  | { ok: true; kind: "sent" }
  | { ok: true; kind: "skipped"; reason: "recap_disabled" }
  | { ok: false; kind: "no_user" | "smtp" };

export async function sendDigestForUser(
  userId: string,
  toEmail: string,
  period: DigestPeriod,
  options?: { force?: boolean }
): Promise<SendDigestOutcome> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      username: true,
      email: true,
      preferredLocale: true,
      preferredTheme: true,
      recapEmailsEnabled: true,
    },
  });
  if (!user) return { ok: false, kind: "no_user" };

  if (!options?.force && !user.recapEmailsEnabled) {
    return { ok: true, kind: "skipped", reason: "recap_disabled" };
  }

  const locale = normalizeDigestLocale(user.preferredLocale);
  const emailTheme = user.preferredTheme === "light" ? "light" : "dark";
  const monthLabel = formatDigestMonthLabel(period.start, locale);

  const stats = await computeUserDigestStats(userId, period);
  const displayName = user.username?.trim() || user.email.split("@")[0] || "there";
  const appOrigin = appOriginForDigest();

  const logoBuffer = await loadDigestLogoBuffer();
  const logoImgTag = logoBuffer
    ? `<img src="cid:${DIGEST_LOGO_CID}" alt="Geeklogs" width="120" style="display:block;margin:0 auto;max-width:120px;height:auto;border:0;"/>`
    : `<div style="font-size:22px;font-weight:700;letter-spacing:-0.02em;color:${emailTheme === "dark" ? "#fafafa" : "#18181b"};">Geeklogs</div>`;

  const templateParams = {
    displayName,
    monthLabel,
    periodYear: period.start.getUTCFullYear(),
    stats,
    appOrigin,
    locale,
  };
  const html = buildDigestHtml({ ...templateParams, logoImgTag, emailTheme });
  const text = buildDigestText(templateParams);
  const subject = digestSubject({ monthLabel, stats, locale });

  const attachments = logoBuffer
    ? [{ filename: "logo.png", content: logoBuffer, cid: DIGEST_LOGO_CID }]
    : undefined;

  const sent = await sendMonthlyDigestEmail(toEmail, subject, html, text, attachments);
  if (!sent) return { ok: false, kind: "smtp" };
  return { ok: true, kind: "sent" };
}

export type MonthlyDigestBatchResult = {
  period: DigestPeriod;
  attempted: number;
  sent: number;
  skipped: number;
  failed: number;
  errors: { userId: string; email: string; message: string }[];
};

/**
 * Sends the digest for the given period to every user at their account email (skips recap opt-outs).
 */
export async function broadcastMonthlyDigest(period: DigestPeriod): Promise<MonthlyDigestBatchResult> {
  const users = await prisma.user.findMany({
    where: { recapEmailsEnabled: true },
    select: { id: true, email: true },
  });
  const errors: MonthlyDigestBatchResult["errors"] = [];
  let sent = 0;
  for (const u of users) {
    const outcome = await sendDigestForUser(u.id, u.email, period);
    if (outcome.ok && outcome.kind === "sent") sent += 1;
    else if (!outcome.ok)
      errors.push({
        userId: u.id,
        email: u.email,
        message: outcome.kind === "no_user" ? "user missing" : "send failed or SMTP not configured",
      });
  }
  return {
    period,
    attempted: users.length,
    sent,
    skipped: 0,
    failed: errors.length,
    errors,
  };
}

export type MonthlyDigestAutoResult =
  | { ran: false; reason: "disabled" | "no_smtp" | "already_sent" | "smtp_all_failed" }
  | { ran: true; periodKey: string; result: MonthlyDigestBatchResult };

/** Default: automatic monthly digest is on (set `MONTHLY_DIGEST_AUTO=false` to disable). */
export const MONTHLY_DIGEST_AUTO_DEFAULT = true;

export function isMonthlyDigestAutoEnabled(): boolean {
  const raw = process.env.MONTHLY_DIGEST_AUTO?.trim();
  if (raw === undefined || raw === "") return MONTHLY_DIGEST_AUTO_DEFAULT;
  const lower = raw.toLowerCase();
  if (lower === "false" || lower === "0" || lower === "no") return false;
  if (lower === "true" || lower === "1" || lower === "yes") return true;
  return MONTHLY_DIGEST_AUTO_DEFAULT;
}

/**
 * Sends the previous UTC calendar month digest to all opted-in users if it has not been sent yet
 * for that period (tracked in AppSetting). Call from process startup and on a timer — no external cron.
 *
 * - Skips when `MONTHLY_DIGEST_AUTO` disables auto-send (default is **on**; use `false` / `0` / `no` to turn off).
 * - Skips when SMTP is not configured (retries on later runs).
 * - Does not advance the "last sent" marker if every send failed (retries).
 * - Advances the marker when there were no recipients or at least one successful send.
 */
export async function runMonthlyDigestIfDue(): Promise<MonthlyDigestAutoResult> {
  if (!isMonthlyDigestAutoEnabled()) {
    return { ran: false, reason: "disabled" };
  }

  if (!isSmtpConfigured()) {
    return { ran: false, reason: "no_smtp" };
  }

  const period = getPreviousCalendarMonthUtc();
  const periodKey = digestPeriodKey(period);

  const lastSent = await getAppSettingValue(APP_SETTING_KEYS.MONTHLY_DIGEST_LAST_SENT_PERIOD);
  if (lastSent === periodKey) {
    return { ran: false, reason: "already_sent" };
  }

  const result = await broadcastMonthlyDigest(period);

  if (result.attempted > 0 && result.sent === 0) {
    console.warn(
      "[monthlyDigest] Auto digest: no messages accepted by SMTP; not advancing last-sent marker (will retry)."
    );
    return { ran: false, reason: "smtp_all_failed" };
  }

  await upsertAppSettingValue(APP_SETTING_KEYS.MONTHLY_DIGEST_LAST_SENT_PERIOD, periodKey);
  console.log(
    `[monthlyDigest] Auto digest completed for period ${periodKey}: sent=${result.sent}, failed=${result.failed}`
  );
  return { ran: true, periodKey, result };
}
