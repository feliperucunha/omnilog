export function loadImage(src: string, crossOrigin: boolean, timeoutMs = 20_000): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (crossOrigin) img.crossOrigin = "anonymous";
    img.decoding = "async";
    const timer = window.setTimeout(() => {
      img.src = "";
      reject(new Error(`Image load timed out: ${src}`));
    }, timeoutMs);
    img.onload = () => {
      window.clearTimeout(timer);
      if (img.naturalWidth > 0 && img.naturalHeight > 0) resolve(img);
      else reject(new Error(`Image has no dimensions: ${src}`));
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error(`Image failed to load: ${src}`));
    };
    img.src = src;
  });
}

/** True when the image can be read back from a canvas (CORS-clean). */
function isCanvasReadable(img: HTMLImageElement): boolean {
  try {
    const c = document.createElement("canvas");
    c.width = 1;
    c.height = 1;
    const ctx = c.getContext("2d");
    if (!ctx) return false;
    ctx.drawImage(img, 0, 0, 1, 1);
    ctx.getImageData(0, 0, 1, 1);
    return true;
  } catch {
    return false;
  }
}

/** Loads the first candidate that yields a CORS-clean image, or null when none do. */
export async function loadCanvasSafeImage(candidates: string[]): Promise<HTMLImageElement | null> {
  for (const src of candidates) {
    try {
      const img = await loadImage(src, !/^(?:data|blob):/i.test(src));
      if (isCanvasReadable(img)) return img;
    } catch {
      /* try next candidate */
    }
  }
  return null;
}

export interface ArtworkAmbient {
  /** Tiny PNG of the artwork; upscaled by the browser it reads as a soft blur without CSS `filter`. */
  dataUrl: string;
  /** Average colour, for glows and tints. */
  rgb: [number, number, number];
}

/** Tiny downsampled canvas of the artwork (cover-cropped to `aspect`). */
export function drawAmbientCanvas(img: HTMLImageElement, width: number, height: number): HTMLCanvasElement | null {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  const scale = Math.max(width / img.naturalWidth, height / img.naturalHeight);
  const w = img.naturalWidth * scale;
  const h = img.naturalHeight * scale;
  ctx.drawImage(img, (width - w) / 2, (height - h) / 2, w, h);
  return c;
}

export function computeArtworkAmbient(img: HTMLImageElement): ArtworkAmbient | null {
  try {
    const c = drawAmbientCanvas(img, 12, 12);
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return null;
    const { data } = ctx.getImageData(0, 0, c.width, c.height);
    let r = 0;
    let g = 0;
    let b = 0;
    const n = data.length / 4;
    for (let i = 0; i < data.length; i += 4) {
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
    }
    return { dataUrl: c.toDataURL("image/png"), rgb: [Math.round(r / n), Math.round(g / n), Math.round(b / n)] };
  } catch {
    return null;
  }
}
