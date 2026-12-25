import { isCapacitorNative } from "@/lib/androidOverlayBack";

export type ShareImageOutcome = "shared" | "downloaded" | "cancelled";

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      resolve(result.slice(result.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read image"));
    reader.readAsDataURL(blob);
  });
}

function isUserCancel(err: unknown): boolean {
  if (err instanceof DOMException && err.name === "AbortError") return true;
  const message = err instanceof Error ? err.message : String(err ?? "");
  return /cancel/i.test(message);
}

/** True when this environment can hand files to a share sheet (otherwise we download). */
export function canShareImageFiles(): boolean {
  if (isCapacitorNative()) return true;
  if (typeof navigator === "undefined" || typeof navigator.canShare !== "function") return false;
  try {
    const probe = new File([new Uint8Array([0])], "probe.png", { type: "image/png" });
    return navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/**
 * Share a PNG through the best channel available:
 * Capacitor share sheet (Android/iOS) → Web Share with files (mobile browsers) → file download (desktop).
 * Call synchronously from the click handler when possible: Safari drops the user gesture after long awaits.
 */
export async function shareImageFile(
  blob: Blob,
  { fileName, title }: { fileName: string; title: string }
): Promise<ShareImageOutcome> {
  if (isCapacitorNative()) {
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([
      import("@capacitor/filesystem"),
      import("@capacitor/share"),
    ]);
    const data = await blobToBase64(blob);
    await Filesystem.writeFile({ path: fileName, data, directory: Directory.Cache });
    const { uri } = await Filesystem.getUri({ directory: Directory.Cache, path: fileName });
    try {
      await Share.share({ files: [uri], dialogTitle: title, title });
      return "shared";
    } catch (err) {
      if (isUserCancel(err)) return "cancelled";
      throw err;
    }
  }

  const file = new File([blob], fileName, { type: "image/png" });
  if (typeof navigator !== "undefined" && navigator.share && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return "shared";
    } catch (err) {
      if (isUserCancel(err)) return "cancelled";
      if (!(err instanceof DOMException && err.name === "NotAllowedError")) throw err;
    }
  }

  downloadBlob(blob, fileName);
  return "downloaded";
}
