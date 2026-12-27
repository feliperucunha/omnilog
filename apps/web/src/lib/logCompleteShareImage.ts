import { drawAmbientCanvas } from "@/lib/canvasImage";

export type StatusTone = "completed" | "inProgress" | "dropped" | "neutral";

export interface SharePlayerRow {
  name: string;
  /** Preformatted score ("42 pts"), or null when unscored. */
  score: string | null;
  winner: boolean;
}

export type ShareChipIcon = "calendar" | "clock";

export interface ShareMetaChip {
  label: string;
  icon?: ShareChipIcon;
}

export interface LogCompleteShareContent {
  title: string;
  statusLabel: string;
  statusTone: StatusTone;
  /** 0–5 in half steps, or null when ungraded. */
  stars: number | null;
  meta: ShareMetaChip[];
  review: string;
  footer: string;
  /** Emoji shown when there is no artwork. */
  placeholderGlyph: string;
  /** Board-game match: one row per player. */
  players?: SharePlayerRow[];
  /** Label for the overflow row, given the number of hidden players. */
  morePlayersLabel?: (count: number) => string;
}

export interface LogCompleteShareRenderInput {
  content: LogCompleteShareContent;
  artwork: HTMLImageElement | null;
  logo: HTMLImageElement | null;
  scheme: "light" | "dark";
}

export const SHARE_IMAGE_WIDTH = 1080;
export const SHARE_IMAGE_HEIGHT = 1350;

type Measure = (text: string) => number;

/**
 * Greedy word wrap that honours explicit newlines, breaks words longer than the line (URLs, CJK),
 * collapses blank-line runs and ellipsizes the last visible line when `maxLines` is exceeded.
 */
export function wrapText(text: string, maxWidth: number, measure: Measure, maxLines: number): string[] {
  if (maxLines <= 0) return [];
  const lines: string[] = [];
  const pushLine = (line: string) => {
    if (line === "" && (lines.length === 0 || lines[lines.length - 1] === "")) return;
    lines.push(line);
  };
  for (const paragraph of text.replace(/\r\n?/g, "\n").split("\n")) {
    const words = paragraph.split(/[ \t]+/).filter(Boolean);
    if (words.length === 0) {
      pushLine("");
      continue;
    }
    let line = "";
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (measure(candidate) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) pushLine(line);
      line = "";
      if (measure(word) <= maxWidth) {
        line = word;
        continue;
      }
      for (const ch of Array.from(word)) {
        if (line && measure(line + ch) > maxWidth) {
          pushLine(line);
          line = "";
        }
        line += ch;
      }
    }
    if (line) pushLine(line);
  }
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  if (lines.length <= maxLines) return lines;

  const visible = lines.slice(0, maxLines);
  while (visible.length > 1 && visible[visible.length - 1] === "") visible.pop();
  let last = visible[visible.length - 1].trimEnd();
  while (last.length > 0 && measure(`${last}…`) > maxWidth) {
    last = Array.from(last).slice(0, -1).join("").trimEnd();
  }
  visible[visible.length - 1] = `${last}…`;
  return visible;
}

/**
 * Height bounds (canvas px) of the artwork band. The band takes whatever the text leaves free,
 * within these bounds: portrait art can grow tallest, landscape art stops once it spans the card.
 */
export function shareArtworkBandHeight(aspect: number | null, contentWidth: number): { min: number; max: number } {
  if (aspect == null) return { min: 300, max: 520 };
  if (aspect >= 1.12) {
    const fitWidth = Math.round(contentWidth / aspect) + 96;
    return { min: 400, max: Math.max(440, Math.min(680, fitWidth + 120)) };
  }
  if (aspect > 0.88) return { min: 460, max: 780 };
  return { min: 500, max: 860 };
}

export const PLAYER_ROW_H = 62;
export const PLAYER_ROW_GAP = 10;
/** With a player list the artwork band may shrink this far so the result stays readable. */
const MATCH_BAND_MIN = 300;
const PLAYERS_TOP_GAP = 30;

export function playerRowsHeight(rows: number): number {
  return rows > 0 ? PLAYERS_TOP_GAP + rows * PLAYER_ROW_H + (rows - 1) * PLAYER_ROW_GAP : 0;
}

/**
 * Rows to draw for `total` players within `room` px. When they don't all fit, the last visible
 * row becomes a "+N more" row, so `overflow` is the number of players it stands for.
 */
export function fitPlayerRows(total: number, room: number): { shown: number; overflow: number } {
  if (total <= 0) return { shown: 0, overflow: 0 };
  const capacity = Math.max(0, Math.floor((room - PLAYERS_TOP_GAP + PLAYER_ROW_GAP) / (PLAYER_ROW_H + PLAYER_ROW_GAP)));
  if (capacity >= total) return { shown: total, overflow: 0 };
  if (capacity <= 1) return { shown: 0, overflow: total };
  return { shown: capacity - 1, overflow: total - (capacity - 1) };
}

export const CHIP_H = 50;
export const CHIP_GAP = 12;
const CHIP_ROW_GAP = 12;

export function chipRowsHeight(rows: number): number {
  return rows > 0 ? rows * CHIP_H + (rows - 1) * CHIP_ROW_GAP : 0;
}

/**
 * Flows chips of the given widths into rows, like `flex-wrap`. Chips wider than the line are
 * clamped to it; chips past `maxRows` are dropped.
 */
export function layoutChipRows(
  widths: number[],
  maxWidth: number,
  maxRows: number
): { index: number; x: number; width: number }[][] {
  const rows: { index: number; x: number; width: number }[][] = [];
  let x = 0;
  for (let i = 0; i < widths.length; i++) {
    const width = Math.min(widths[i], maxWidth);
    const row = rows[rows.length - 1];
    if (row && x + CHIP_GAP + width <= maxWidth) {
      row.push({ index: i, x: x + CHIP_GAP, width });
      x += CHIP_GAP + width;
      continue;
    }
    if (rows.length >= maxRows) break;
    rows.push([{ index: i, x: 0, width }]);
    x = width;
  }
  return rows;
}

/** Band height for the free space left by the text (`textHeight` includes the review lines we want to show). */
export function resolveShareBandHeight(
  bounds: { min: number; max: number },
  cardHeight: number,
  textHeight: number
): number {
  return Math.max(bounds.min, Math.min(bounds.max, cardHeight - textHeight));
}

interface Palette {
  card: string;
  border: string;
  text: string;
  muted: string;
  divider: string;
  backdropTint: string;
  bandTint: string;
  rowBg: string;
  rowBorder: string;
  chipBg: string;
  reviewAccent: string;
  starEmpty: string;
  fallbackA: string;
  fallbackB: string;
  tones: Record<StatusTone, { fg: string; bg: string }>;
}

const PALETTES: Record<"light" | "dark", Palette> = {
  dark: {
    card: "#18181b",
    border: "rgba(255,255,255,0.09)",
    text: "#f4f4f5",
    muted: "#a1a1aa",
    divider: "rgba(255,255,255,0.1)",
    backdropTint: "rgba(9,9,11,0.55)",
    bandTint: "rgba(9,9,11,0.35)",
    rowBg: "rgba(255,255,255,0.05)",
    rowBorder: "rgba(255,255,255,0.1)",
    chipBg: "rgba(255,255,255,0.08)",
    reviewAccent: "rgba(126,232,223,0.6)",
    starEmpty: "rgba(255,255,255,0.18)",
    fallbackA: "#27272a",
    fallbackB: "#0f0f12",
    tones: {
      completed: { fg: "#34d399", bg: "rgba(52,211,153,0.16)" },
      inProgress: { fg: "#fbbf24", bg: "rgba(251,191,36,0.16)" },
      dropped: { fg: "#f87171", bg: "rgba(248,113,113,0.16)" },
      neutral: { fg: "#d4d4d8", bg: "rgba(255,255,255,0.1)" },
    },
  },
  light: {
    card: "#ffffff",
    border: "rgba(15,23,42,0.08)",
    text: "#0f172a",
    muted: "#64748b",
    divider: "rgba(15,23,42,0.1)",
    backdropTint: "rgba(255,255,255,0.5)",
    bandTint: "rgba(255,255,255,0.18)",
    rowBg: "rgba(15,23,42,0.035)",
    rowBorder: "rgba(15,23,42,0.1)",
    chipBg: "rgba(15,23,42,0.06)",
    reviewAccent: "rgba(14,110,107,0.6)",
    starEmpty: "rgba(15,23,42,0.14)",
    fallbackA: "#e2e8f0",
    fallbackB: "#f8fafc",
    tones: {
      completed: { fg: "#047857", bg: "rgba(16,185,129,0.14)" },
      inProgress: { fg: "#b45309", bg: "rgba(245,158,11,0.16)" },
      dropped: { fg: "#b91c1c", bg: "rgba(239,68,68,0.14)" },
      neutral: { fg: "#334155", bg: "rgba(15,23,42,0.07)" },
    },
  },
};

const FONT_BODY = `"Outfit", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
const FONT_DISPLAY = `"Fraunces", "Iowan Old Style", Georgia, serif`;

/** Ensures webfonts are ready so the canvas doesn't fall back to a system face mid-render. */
async function ensureFonts(): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return;
  const loads = Promise.all([
    document.fonts.load(`600 64px ${FONT_DISPLAY}`),
    document.fonts.load(`500 32px ${FONT_BODY}`),
    document.fonts.load(`600 24px ${FONT_BODY}`),
  ]).catch(() => undefined);
  await Promise.race([loads, new Promise((r) => setTimeout(r, 1500))]);
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number | number[]): void {
  const [tl, tr, br, bl] = Array.isArray(r) ? r : [r, r, r, r];
  ctx.beginPath();
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + tr);
  ctx.lineTo(x + w, y + h - br);
  ctx.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
  ctx.lineTo(x + bl, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - bl);
  ctx.lineTo(x, y + tl);
  ctx.quadraticCurveTo(x, y, x + tl, y);
  ctx.closePath();
}

function starPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, outer: number): void {
  const inner = outer * 0.48;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawStars(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, value: number, palette: Palette): void {
  const gap = size * 0.28;
  for (let i = 0; i < 5; i++) {
    const cx = x + i * (size + gap) + size / 2;
    const cy = y + size / 2;
    starPath(ctx, cx, cy, size / 2);
    ctx.fillStyle = palette.starEmpty;
    ctx.fill();
    const fill = Math.max(0, Math.min(1, value - i));
    if (fill > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(cx - size / 2, cy - size / 2, size * fill, size);
      ctx.clip();
      starPath(ctx, cx, cy, size / 2);
      ctx.fillStyle = "#fbbf24";
      ctx.fill();
      ctx.restore();
    }
  }
}

/** Lucide "trophy" (24×24 viewBox), stroked in amber. */
const TROPHY_PATHS = [
  "M6 9H4.5a2.5 2.5 0 0 1 0-5H6",
  "M18 9h1.5a2.5 2.5 0 0 0 0-5H18",
  "M4 22h16",
  "M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22",
  "M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22",
  "M18 2H6v7a6 6 0 0 0 12 0V2Z",
];

/** Lucide "calendar" and "clock" (24×24 viewBox). */
const CHIP_ICON_PATHS: Record<ShareChipIcon, string[]> = {
  calendar: ["M8 2v4", "M16 2v4", "M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", "M3 10h18"],
  clock: ["M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z", "M12 6v6l4 2"],
};

function drawLucide(ctx: CanvasRenderingContext2D, paths: string[], color: string, x: number, y: number, size: number): void {
  if (typeof Path2D === "undefined") return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 24, size / 24);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const d of paths) ctx.stroke(new Path2D(d));
  ctx.restore();
}

/** Cover-fills a rect with the artwork downsampled to a few pixels: a cheap, filter-free blur. */
function drawAmbient(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number): void {
  const tiny = drawAmbientCanvas(img, 16, Math.max(4, Math.round((16 * h) / w)));
  if (!tiny) return;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(tiny, x, y, w, h);
  ctx.restore();
}

function setLetterSpacing(ctx: CanvasRenderingContext2D, value: string): void {
  (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = value;
}

export async function renderLogCompleteShareImage(input: LogCompleteShareRenderInput): Promise<Blob> {
  await ensureFonts();
  const { content, artwork, logo, scheme } = input;
  const p = PALETTES[scheme];
  const W = SHARE_IMAGE_WIDTH;
  const H = SHARE_IMAGE_HEIGHT;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D unavailable");
  ctx.textBaseline = "alphabetic";

  // Backdrop
  if (artwork) {
    drawAmbient(ctx, artwork, 0, 0, W, H);
  } else {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, p.fallbackA);
    g.addColorStop(1, p.fallbackB);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.fillStyle = p.backdropTint;
  ctx.fillRect(0, 0, W, H);

  // Card
  const M = 60;
  const cardX = M;
  const cardY = M;
  const cardW = W - M * 2;
  const cardH = H - M * 2;
  const R = 44;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.35)";
  ctx.shadowBlur = 60;
  ctx.shadowOffsetY = 18;
  roundRectPath(ctx, cardX, cardY, cardW, cardH, R);
  ctx.fillStyle = p.card;
  ctx.fill();
  ctx.restore();
  roundRectPath(ctx, cardX + 0.5, cardY + 0.5, cardW - 1, cardH - 1, R);
  ctx.strokeStyle = p.border;
  ctx.lineWidth = 2;
  ctx.stroke();

  const PAD = 56;
  const contentX = cardX + PAD;
  const contentW = cardW - PAD * 2;

  // Text metrics
  const pillFont = `600 24px ${FONT_BODY}`;
  const titleFont = `600 62px ${FONT_DISPLAY}`;
  const chipFont = `500 26px ${FONT_BODY}`;
  const reviewFont = `400 32px ${FONT_BODY}`;
  const footerFont = `500 28px ${FONT_BODY}`;
  const TITLE_LH = 72;
  const REVIEW_LH = 46;
  const measureWith = (font: string): Measure => (s) => {
    ctx.font = font;
    return ctx.measureText(s).width;
  };
  const titleLines = wrapText(content.title, contentW, measureWith(titleFont), 3);
  const CHIP_PAD_X = 22;
  const CHIP_ICON = 26;
  const CHIP_ICON_GAP = 10;
  const chips = content.meta.filter((c) => c.label.trim() !== "");
  const chipWidths = chips.map(
    (c) => CHIP_PAD_X * 2 + measureWith(chipFont)(c.label) + (c.icon ? CHIP_ICON + CHIP_ICON_GAP : 0)
  );
  const chipRows = layoutChipRows(chipWidths, contentW, 2);
  const REVIEW_INDENT = 30;
  const reviewW = contentW - REVIEW_INDENT;
  const allReview = content.review ? wrapText(content.review, reviewW, measureWith(reviewFont), 200) : [];

  const PILL_H = 52;
  const STARS = 46;
  const FOOTER_H = 118;
  let fixedText = 44 + PILL_H + 26 + titleLines.length * TITLE_LH;
  if (content.stars != null) fixedText += 22 + STARS;
  if (chipRows.length) fixedText += 24 + chipRowsHeight(chipRows.length);
  const reviewGap = allReview.length ? 30 : 0;
  fixedText += reviewGap + 28;

  const players = content.players ?? [];
  const aspect = artwork ? artwork.naturalWidth / artwork.naturalHeight : null;
  const artBand = shareArtworkBandHeight(aspect, contentW);
  const band = players.length > 0 ? { min: Math.min(artBand.min, MATCH_BAND_MIN), max: artBand.max } : artBand;
  const textRoom = (bandH: number) => cardH - bandH - fixedText - FOOTER_H;
  const wantedReviewLines = Math.min(allReview.length, 8);
  const wantedPlayerRows = Math.min(players.length, 8);
  const bandH = resolveShareBandHeight(
    band,
    cardH,
    fixedText + FOOTER_H + playerRowsHeight(wantedPlayerRows) + wantedReviewLines * REVIEW_LH
  );
  const playerFit = fitPlayerRows(players.length, textRoom(bandH));
  const playerRows = playerFit.shown + (playerFit.overflow > 0 ? 1 : 0);
  const reviewRoom = textRoom(bandH) - playerRowsHeight(playerRows);
  const reviewLines = allReview.length
    ? wrapText(content.review, reviewW, measureWith(reviewFont), Math.max(0, Math.floor(reviewRoom / REVIEW_LH)))
    : [];

  // Artwork band
  ctx.save();
  roundRectPath(ctx, cardX, cardY, cardW, bandH, [R, R, 0, 0]);
  ctx.clip();
  if (artwork) {
    drawAmbient(ctx, artwork, cardX, cardY, cardW, bandH);
    ctx.fillStyle = p.bandTint;
    ctx.fillRect(cardX, cardY, cardW, bandH);
    const inset = 44;
    const boxW = cardW - inset * 2;
    const boxH = bandH - inset * 2;
    const maxUpscale = 2.5;
    const s = Math.min(
      boxW / artwork.naturalWidth,
      boxH / artwork.naturalHeight,
      Math.max(maxUpscale, 260 / Math.max(artwork.naturalWidth, artwork.naturalHeight))
    );
    const w = Math.round(artwork.naturalWidth * s);
    const h = Math.round(artwork.naturalHeight * s);
    const x = Math.round(cardX + (cardW - w) / 2);
    const y = Math.round(cardY + (bandH - h) / 2);
    const r = Math.min(22, w * 0.05, h * 0.05);
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = 48;
    ctx.shadowOffsetY = 16;
    roundRectPath(ctx, x, y, w, h, r);
    ctx.fillStyle = "#000";
    ctx.fill();
    ctx.restore();
    ctx.save();
    roundRectPath(ctx, x, y, w, h, r);
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(artwork, x, y, w, h);
    ctx.restore();
  } else {
    const g = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + bandH);
    g.addColorStop(0, p.fallbackA);
    g.addColorStop(1, p.fallbackB);
    ctx.fillStyle = g;
    ctx.fillRect(cardX, cardY, cardW, bandH);
    ctx.font = `120px ${FONT_BODY}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(content.placeholderGlyph, cardX + cardW / 2, cardY + bandH / 2);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
  }
  ctx.restore();

  // Text
  let y = cardY + bandH + 44;
  const tone = p.tones[content.statusTone];
  ctx.font = pillFont;
  setLetterSpacing(ctx, "2px");
  const label = content.statusLabel.toUpperCase();
  const pillTextW = Math.min(ctx.measureText(label).width, contentW - 48);
  roundRectPath(ctx, contentX, y, pillTextW + 48, PILL_H, PILL_H / 2);
  ctx.fillStyle = tone.bg;
  ctx.fill();
  ctx.fillStyle = tone.fg;
  ctx.textBaseline = "middle";
  ctx.fillText(label, contentX + 24, y + PILL_H / 2 + 1, contentW - 48);
  ctx.textBaseline = "alphabetic";
  setLetterSpacing(ctx, "0px");
  y += PILL_H + 26;

  ctx.font = titleFont;
  ctx.fillStyle = p.text;
  setLetterSpacing(ctx, "-1px");
  for (const line of titleLines) {
    ctx.fillText(line, contentX, y + TITLE_LH * 0.78);
    y += TITLE_LH;
  }
  setLetterSpacing(ctx, "0px");

  if (content.stars != null) {
    y += 22;
    drawStars(ctx, contentX, y, STARS, content.stars, p);
    y += STARS;
  }

  if (chipRows.length) {
    y += 24;
    ctx.font = chipFont;
    ctx.textBaseline = "middle";
    for (const row of chipRows) {
      for (const { index, x, width } of row) {
        const chip = chips[index];
        const left = contentX + x;
        roundRectPath(ctx, left, y, width, CHIP_H, CHIP_H / 2);
        ctx.fillStyle = p.chipBg;
        ctx.fill();
        let textX = left + CHIP_PAD_X;
        if (chip.icon) {
          drawLucide(ctx, CHIP_ICON_PATHS[chip.icon], p.muted, textX, y + (CHIP_H - CHIP_ICON) / 2, CHIP_ICON);
          textX += CHIP_ICON + CHIP_ICON_GAP;
        }
        const textRoom = left + width - CHIP_PAD_X - textX;
        const label = wrapText(chip.label, textRoom, measureWith(chipFont), 1)[0] ?? "";
        ctx.font = chipFont;
        ctx.fillStyle = p.muted;
        ctx.fillText(label, textX, y + CHIP_H / 2 + 1);
      }
      y += CHIP_H + CHIP_ROW_GAP;
    }
    y -= CHIP_ROW_GAP;
    ctx.textBaseline = "alphabetic";
  }

  if (playerRows > 0) {
    y += PLAYERS_TOP_GAP;
    const nameFont = `500 29px ${FONT_BODY}`;
    const scoreFont = `500 26px ${FONT_BODY}`;
    const TROPHY = 28;
    const rows: (SharePlayerRow | { more: number })[] = players.slice(0, playerFit.shown);
    if (playerFit.overflow > 0) rows.push({ more: playerFit.overflow });
    for (const row of rows) {
      const rowR = 18;
      if ("more" in row) {
        roundRectPath(ctx, contentX, y, contentW, PLAYER_ROW_H, rowR);
        ctx.fillStyle = p.rowBg;
        ctx.fill();
        ctx.font = scoreFont;
        ctx.fillStyle = p.muted;
        ctx.textBaseline = "middle";
        const label = content.morePlayersLabel?.(row.more) ?? `+${row.more}`;
        ctx.fillText(label, contentX + 26, y + PLAYER_ROW_H / 2 + 1, contentW - 52);
      } else {
        roundRectPath(ctx, contentX + 1, y + 1, contentW - 2, PLAYER_ROW_H - 2, rowR);
        if (row.winner) {
          const g = ctx.createLinearGradient(contentX, 0, contentX + contentW, 0);
          g.addColorStop(0, "rgba(245,158,11,0.18)");
          g.addColorStop(1, "rgba(245,158,11,0.02)");
          ctx.fillStyle = g;
        } else {
          ctx.fillStyle = p.rowBg;
        }
        ctx.fill();
        ctx.strokeStyle = row.winner ? "rgba(251,191,36,0.45)" : p.rowBorder;
        ctx.lineWidth = 2;
        ctx.stroke();

        const midY = y + PLAYER_ROW_H / 2;
        let right = contentX + contentW - 24;
        if (row.winner) {
          drawLucide(ctx, TROPHY_PATHS, "#fbbf24", right - TROPHY, midY - TROPHY / 2, TROPHY);
          right -= TROPHY + 14;
        }
        ctx.textBaseline = "middle";
        if (row.score) {
          ctx.font = scoreFont;
          ctx.fillStyle = p.muted;
          ctx.textAlign = "right";
          ctx.fillText(row.score, right, midY + 1);
          ctx.textAlign = "left";
          right -= ctx.measureText(row.score).width + 20;
        }
        ctx.font = nameFont;
        ctx.fillStyle = p.text;
        const nameX = contentX + 26;
        const name = wrapText(row.name, Math.max(40, right - nameX), measureWith(nameFont), 1)[0] ?? "";
        ctx.font = nameFont;
        ctx.fillText(name, nameX, midY + 1);
      }
      ctx.textBaseline = "alphabetic";
      y += PLAYER_ROW_H + PLAYER_ROW_GAP;
    }
    y -= PLAYER_ROW_GAP;
  }

  if (reviewLines.length) {
    y += reviewGap;
    roundRectPath(ctx, contentX, y + 4, 4, reviewLines.length * REVIEW_LH - 4, 2);
    ctx.fillStyle = p.reviewAccent;
    ctx.fill();
    ctx.font = reviewFont;
    ctx.fillStyle = p.muted;
    for (const line of reviewLines) {
      ctx.fillText(line, contentX + REVIEW_INDENT, y + 34);
      y += REVIEW_LH;
    }
  }

  // Footer
  const footerTop = cardY + cardH - FOOTER_H;
  ctx.fillStyle = p.divider;
  ctx.fillRect(contentX, footerTop, contentW, 2);
  const footerMid = footerTop + (FOOTER_H + 2) / 2;
  let textX = contentX;
  if (logo && logo.naturalWidth > 0) {
    const lh = 52;
    const lw = (logo.naturalWidth / logo.naturalHeight) * lh;
    ctx.save();
    if (scheme === "dark") ctx.globalCompositeOperation = "lighten";
    ctx.drawImage(logo, contentX, footerMid - lh / 2, lw, lh);
    ctx.restore();
    textX += lw + 18;
  }
  ctx.font = footerFont;
  ctx.fillStyle = p.muted;
  ctx.textBaseline = "middle";
  const footerLine = wrapText(content.footer, contentX + contentW - textX, measureWith(footerFont), 1)[0] ?? "";
  ctx.fillText(footerLine, textX, footerMid + 1);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Canvas export failed"))), "image/png");
  });
}
