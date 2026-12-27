import { type DigestLocale, digestCopy, formatDigestNumber } from "./digestI18n.js";
import { type DigestTitleRef, type UserDigestStats, hasDigestActivity } from "./monthlyDigestSummary.js";

/** Same decimal rules as apps/web/src/lib/moneyInput.ts (keep in sync for display). */
const DECIMALS: Record<string, number> = {
  BHD: 3,
  IQD: 3,
  JOD: 3,
  KWD: 3,
  LYD: 3,
  OMR: 3,
  TND: 3,
  JPY: 0,
  KRW: 0,
  VND: 0,
  CLP: 0,
  PYG: 0,
  RWF: 0,
  UGX: 0,
  VUV: 0,
  XAF: 0,
  XOF: 0,
  XPF: 0,
};

function currencyMinorDecimals(currency: string): number {
  return DECIMALS[currency.toUpperCase()] ?? 2;
}

function formatMinorAsCurrency(minor: number, currency: string, locale: DigestLocale): string {
  const d = currencyMinorDecimals(currency);
  return new Intl.NumberFormat(locale, { style: "currency", currency: currency.toUpperCase() }).format(minor / 10 ** d);
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

type Copy = ReturnType<typeof digestCopy>;

type EmailPalette = {
  cardBg: string;
  outerBg: string;
  text: string;
  muted: string;
  border: string;
  accent: string;
  accentSoft: string;
  statBg: string;
  star: string;
};

function paletteForEmail(theme: "light" | "dark"): EmailPalette {
  if (theme === "dark") {
    return {
      cardBg: "#18181b",
      outerBg: "#09090b",
      text: "#fafafa",
      muted: "#a1a1aa",
      border: "#27272a",
      accent: "#818cf8",
      accentSoft: "#1e1b4b",
      statBg: "#1f1f23",
      star: "#fbbf24",
    };
  }
  return {
    cardBg: "#ffffff",
    outerBg: "#f4f4f5",
    text: "#18181b",
    muted: "#71717a",
    border: "#e4e4e7",
    accent: "#6366f1",
    accentSoft: "#eef2ff",
    statBg: "#fafafa",
    star: "#d97706",
  };
}

export type DigestTemplateParams = {
  displayName: string;
  monthLabel: string;
  periodYear: number;
  stats: UserDigestStats;
  appOrigin: string;
  locale: DigestLocale;
};

export function digestSubject(params: { monthLabel: string; stats: UserDigestStats; locale: DigestLocale }): string {
  const copy = digestCopy(params.locale);
  return params.stats.completedCount > 0
    ? copy.subjectFinished(params.stats.completedCount, params.monthLabel)
    : `${copy.subjectPrefix} — ${params.monthLabel}`;
}

export function itemUrl(appOrigin: string, ref: Pick<DigestTitleRef, "mediaType" | "externalId">): string {
  return `${appOrigin}/item/${encodeURIComponent(ref.mediaType)}/${encodeURIComponent(ref.externalId)}`;
}

function mediaCountLabel(copy: Copy, mediaType: DigestTitleRef["mediaType"], count: number, locale: DigestLocale): string {
  const [one, many] = copy.mediaNoun[mediaType];
  return `${formatDigestNumber(count, locale)} ${count === 1 ? one : many}`;
}

export function deltaLabel(current: number, previous: number, copy: Copy, locale: DigestLocale): string | null {
  if (current === 0 && previous === 0) return null;
  const diff = Math.round((current - previous) * 10) / 10;
  if (diff > 0) return copy.deltaUp(formatDigestNumber(diff, locale));
  if (diff < 0) return copy.deltaDown(formatDigestNumber(-diff, locale));
  return copy.deltaSame;
}

function spendLabel(stats: UserDigestStats, locale: DigestLocale): string | null {
  const parts = Object.entries(stats.spendByCurrency)
    .filter(([, v]) => v > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([cur, minor]) => formatMinorAsCurrency(minor, cur, locale));
  return parts.length > 0 ? parts.join(" · ") : null;
}

function starsLabel(stars: number, locale: DigestLocale): string {
  return `★ ${formatDigestNumber(stars, locale)}`;
}

function sectionHeading(label: string, p: EmailPalette): string {
  return `<p style="margin:0 0 10px;font-size:12px;font-weight:600;letter-spacing:0.05em;text-transform:uppercase;color:${p.muted};">${escapeHtml(label)}</p>`;
}

function sectionRow(inner: string, padding = "8px 24px 16px"): string {
  return `<tr><td style="padding:${padding};">${inner}</td></tr>`;
}

function statCells(
  cells: { label: string; value: string; note?: string | null }[],
  p: EmailPalette,
  valueSize = 26
): string {
  const width = Math.floor(100 / cells.length);
  const tds = cells
    .map(
      (c, i) => `<td width="${width}%" valign="top" style="padding:0 ${i === cells.length - 1 ? 0 : 4}px 0 ${i === 0 ? 0 : 4}px;">
        <div style="padding:14px 12px;background:${p.statBg};border:1px solid ${p.border};border-radius:12px;text-align:center;">
          <div style="font-size:${valueSize}px;line-height:1.1;font-weight:700;color:${p.text};">${escapeHtml(c.value)}</div>
          <div style="margin-top:6px;font-size:11px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:${p.muted};">${escapeHtml(c.label)}</div>
          ${c.note ? `<div style="margin-top:6px;font-size:11px;color:${p.accent};">${escapeHtml(c.note)}</div>` : ""}
        </div>
      </td>`
    )
    .join("");
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>${tds}</tr></table>`;
}

function posterCell(image: string | null, p: EmailPalette): string {
  const size = "width:44px;height:64px;border-radius:6px;";
  return image
    ? `<img src="${escapeHtml(image)}" alt="" width="44" height="64" style="${size}display:block;object-fit:cover;border:0;"/>`
    : `<div style="${size}background:${p.border};"></div>`;
}

function titleList(
  rows: { ref: DigestTitleRef; meta: string; metaColor: string; showPoster: boolean }[],
  appOrigin: string,
  p: EmailPalette
): string {
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0">${rows
    .map(
      ({ ref, meta, metaColor, showPoster }, i) => `<tr>
        ${showPoster ? `<td width="44" valign="middle" style="padding:${i === 0 ? 0 : 10}px 12px 0 0;">${posterCell(ref.image, p)}</td>` : ""}
        <td valign="middle" style="padding:${i === 0 ? 0 : 10}px 0 0;">
          <a href="${escapeHtml(itemUrl(appOrigin, ref))}" style="font-size:15px;font-weight:600;line-height:1.3;color:${p.text};text-decoration:none;">${escapeHtml(ref.title)}</a>
          <div style="margin-top:3px;font-size:13px;color:${metaColor};">${escapeHtml(meta)}</div>
        </td>
      </tr>`
    )
    .join("")}</table>`;
}

export function buildDigestHtml(params: DigestTemplateParams & { logoImgTag: string; emailTheme: "light" | "dark" }): string {
  const { displayName, monthLabel, periodYear, stats, logoImgTag, appOrigin, locale, emailTheme } = params;
  const copy = digestCopy(locale);
  const p = paletteForEmail(emailTheme);
  const num = (n: number) => formatDigestNumber(n, locale);
  const active = hasDigestActivity(stats);
  const sections: string[] = [];

  if (active) {
    sections.push(
      sectionRow(
        statCells(
          [
            {
              label: copy.completed,
              value: num(stats.completedCount),
              note: deltaLabel(stats.completedCount, stats.previous.completedCount, copy, locale),
            },
            {
              label: copy.contentHours,
              value: num(stats.totalHours),
              note: deltaLabel(stats.totalHours, stats.previous.totalHours, copy, locale),
            },
            { label: copy.activeDays, value: num(stats.activeDays) },
          ],
          p
        )
      )
    );

    if (stats.completed.byMedia.length > 0) {
      const chips = stats.completed.byMedia
        .map(
          (m) =>
            `<span style="display:inline-block;margin:0 6px 6px 0;padding:6px 12px;border-radius:999px;background:${p.accentSoft};color:${p.accent};font-size:13px;font-weight:600;">${escapeHtml(mediaCountLabel(copy, m.mediaType, m.count, locale))}</span>`
        )
        .join("");
      sections.push(sectionRow(sectionHeading(copy.finishedHeading, p) + `<div>${chips}</div>`, "4px 24px 10px"));
    }

    if (stats.completed.highlights.length > 0) {
      sections.push(
        sectionRow(
          sectionHeading(copy.highlightsHeading, p) +
            titleList(
              stats.completed.highlights.map((h) => ({
                ref: h,
                meta: h.stars != null ? starsLabel(h.stars, locale) : copy.unrated,
                metaColor: h.stars != null ? p.star : p.muted,
                showPoster: true,
              })),
              appOrigin,
              p
            )
        )
      );
    }

    const more: { label: string; value: string }[] = [];
    if (stats.completed.topGenre) more.push({ label: copy.topGenre, value: stats.completed.topGenre.name });
    if (stats.completed.averageStars != null)
      more.push({ label: copy.averageRating, value: starsLabel(stats.completed.averageStars, locale) });
    if (stats.logsAdded > 0) more.push({ label: copy.newLogs, value: num(stats.logsAdded) });
    if (more.length < 3 && stats.reviewsCount > 0) more.push({ label: copy.reviewsSaved, value: num(stats.reviewsCount) });
    if (more.length > 0) sections.push(sectionRow(statCells(more.slice(0, 3), p, 17)));

    if (stats.boardGameSessionsLogged > 0 || stats.boardGamesCompleted > 0 || stats.boardGamesAdded > 0) {
      sections.push(
        sectionRow(
          sectionHeading(copy.boardGamesHeading, p) +
            statCells(
              [
                { label: copy.boardGameMatchesLogged, value: num(stats.boardGameSessionsLogged) },
                { label: copy.boardGamesCompleted, value: num(stats.boardGamesCompleted) },
                { label: copy.boardGamesAdded, value: num(stats.boardGamesAdded) },
              ],
              p,
              20
            )
        )
      );
    }
  } else {
    sections.push(
      sectionRow(
        `<div style="padding:20px;background:${p.statBg};border:1px solid ${p.border};border-radius:12px;text-align:center;">
          <p style="margin:0;font-size:17px;font-weight:700;color:${p.text};">${escapeHtml(copy.quietTitle)}</p>
          <p style="margin:8px 0 0;font-size:14px;line-height:1.5;color:${p.muted};">${escapeHtml(copy.quietBody)}</p>
        </div>`
      )
    );
  }

  const spend = spendLabel(stats, locale);
  if (spend) {
    sections.push(
      sectionRow(
        `<div style="padding:14px 16px;background:${p.statBg};border:1px solid ${p.border};border-radius:12px;">
          <p style="margin:0 0 4px;font-size:12px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:${p.muted};">${escapeHtml(copy.purchaseTotal)}</p>
          <p style="margin:0;font-size:18px;font-weight:700;color:${p.text};">${escapeHtml(spend)}</p>
        </div>`
      )
    );
  }

  if (stats.inProgress.items.length > 0) {
    const extra = stats.inProgress.count - stats.inProgress.items.length;
    sections.push(
      sectionRow(
        sectionHeading(copy.inProgressHeading, p) +
          titleList(
            stats.inProgress.items.map((ref) => ({
              ref,
              meta: copy.mediaNoun[ref.mediaType][0],
              metaColor: p.muted,
              showPoster: true,
            })),
            appOrigin,
            p
          ) +
          (extra > 0 ? `<p style="margin:10px 0 0;font-size:13px;color:${p.muted};">${escapeHtml(copy.inProgressMore(extra))}</p>` : "")
      )
    );
  }

  if (stats.yearToDateCompleted > 0) {
    sections.push(
      sectionRow(
        `<p style="margin:0;font-size:13px;text-align:center;color:${p.muted};">${escapeHtml(copy.yearToDate(periodYear, num(stats.yearToDateCompleted)))}</p>`,
        "0 24px 16px"
      )
    );
  }

  const lang = locale === "pt-BR" ? "pt-BR" : locale;

  return `<!DOCTYPE html>
<html lang="${lang}">
<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width"/><title>Geeklogs — ${escapeHtml(monthLabel)}</title></head>
<body style="margin:0;padding:0;background:${p.outerBg};font-family:system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:${p.text};">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${p.outerBg};padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:${p.cardBg};border-radius:16px;border:1px solid ${p.border};overflow:hidden;">
          <tr>
            <td style="padding:28px 24px 8px;text-align:center;">
              ${logoImgTag}
            </td>
          </tr>
          <tr>
            <td style="padding:8px 24px 4px;text-align:center;">
              <p style="margin:0;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:${p.muted};">${escapeHtml(copy.monthlyRecapKicker)}</p>
              <h1 style="margin:8px 0 0;font-size:24px;line-height:1.25;font-weight:700;color:${p.text};">${escapeHtml(monthLabel)}</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 24px 12px;">
              <p style="margin:0;font-size:15px;line-height:1.5;color:${p.text};">${escapeHtml(copy.greeting(displayName))}</p>
              ${active ? `<p style="margin:6px 0 0;font-size:15px;line-height:1.55;color:${p.muted};">${escapeHtml(copy.intro)}</p>` : ""}
            </td>
          </tr>
          ${sections.join("\n          ")}
          <tr>
            <td style="padding:8px 24px 24px;text-align:center;">
              <a href="${escapeHtml(appOrigin)}/dashboard" style="display:inline-block;padding:12px 22px;background:${p.accent};color:#ffffff;text-decoration:none;border-radius:10px;font-size:14px;font-weight:600;">${escapeHtml(copy.openApp)}</a>
            </td>
          </tr>
          <tr>
            <td style="padding:0 24px 28px;">
              <p style="margin:0;font-size:12px;line-height:1.5;color:${p.muted};text-align:center;">${escapeHtml(copy.footer)}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function buildDigestText(params: DigestTemplateParams): string {
  const { displayName, monthLabel, periodYear, stats, appOrigin, locale } = params;
  const copy = digestCopy(locale);
  const num = (n: number) => formatDigestNumber(n, locale);
  const withDelta = (value: string, delta: string | null) => (delta ? `${value} (${delta})` : value);
  const lines = [copy.greeting(displayName), ""];

  if (hasDigestActivity(stats)) {
    lines.push(copy.textYourRecap(monthLabel));
    lines.push(
      `- ${copy.completed}: ${withDelta(num(stats.completedCount), deltaLabel(stats.completedCount, stats.previous.completedCount, copy, locale))}`
    );
    lines.push(
      `- ${copy.contentHours}: ${withDelta(num(stats.totalHours), deltaLabel(stats.totalHours, stats.previous.totalHours, copy, locale))}`
    );
    lines.push(`- ${copy.activeDays}: ${num(stats.activeDays)}`);
    if (stats.logsAdded > 0) lines.push(`- ${copy.newLogs}: ${num(stats.logsAdded)}`);
    if (stats.completed.byMedia.length > 0) {
      lines.push("", `${copy.finishedHeading}:`);
      lines.push(stats.completed.byMedia.map((m) => mediaCountLabel(copy, m.mediaType, m.count, locale)).join(" · "));
    }
    if (stats.completed.highlights.length > 0) {
      lines.push("", `${copy.highlightsHeading}:`);
      for (const h of stats.completed.highlights) {
        lines.push(`- ${h.title} — ${h.stars != null ? starsLabel(h.stars, locale) : copy.unrated}`);
      }
    }
    if (stats.completed.topGenre) lines.push("", `${copy.topGenre}: ${stats.completed.topGenre.name}`);
    if (stats.completed.averageStars != null)
      lines.push(`${copy.averageRating}: ${starsLabel(stats.completed.averageStars, locale)}`);
    if (stats.boardGameSessionsLogged > 0 || stats.boardGamesCompleted > 0 || stats.boardGamesAdded > 0) {
      lines.push(
        "",
        `${copy.boardGamesHeading}: ${copy.boardGameMatchesLogged} ${num(stats.boardGameSessionsLogged)} · ${copy.boardGamesCompleted} ${num(stats.boardGamesCompleted)} · ${copy.boardGamesAdded} ${num(stats.boardGamesAdded)}`
      );
    }
  } else {
    lines.push(copy.quietTitle, copy.quietBody);
  }

  const spend = spendLabel(stats, locale);
  if (spend) lines.push("", `${copy.purchaseTotal}: ${spend}`);
  if (stats.inProgress.items.length > 0) {
    lines.push("", `${copy.inProgressHeading}:`);
    for (const ref of stats.inProgress.items) lines.push(`- ${ref.title} (${itemUrl(appOrigin, ref)})`);
    const extra = stats.inProgress.count - stats.inProgress.items.length;
    if (extra > 0) lines.push(copy.inProgressMore(extra));
  }
  if (stats.yearToDateCompleted > 0) lines.push("", copy.yearToDate(periodYear, num(stats.yearToDateCompleted)));
  lines.push("", `${copy.openApp}: ${appOrigin}/dashboard`, "", copy.textReceiving);
  return lines.join("\n");
}
