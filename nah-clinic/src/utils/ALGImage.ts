/**
 * Image upload limits (v2.2.18, A6): a logo / QR code is stored as a base64
 * data URL inside the settings, so an unresized photo can eat the whole
 * ~5 MB localStorage quota on its own (a 1.5 MB file is ~2 MB as base64, and
 * the db + safety copy already take ~1 MB). Every upload is therefore
 * downscaled to at most 512px on its longest side and compressed to at most
 * 200 KB — measured as the base64 string length, which is what storage
 * actually costs.
 */

export const ALG_IMAGE_MAX_DIM = 512;
export const ALG_IMAGE_MAX_BYTES = 200_000;

/** Fit (width × height) inside a maxDim × maxDim box, keeping the aspect ratio. Never upscales. */
export function algScaledSize(width: number, height: number, maxDim: number = ALG_IMAGE_MAX_DIM): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return { width: 0, height: 0 };
  const scale = Math.min(1, maxDim / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export type ALGDownscaleResult = { ok: true; dataUrl: string } | { ok: false; error: string };

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('unreadable'));
    img.src = dataUrl;
  });
}

function renderToDataUrl(img: HTMLImageElement, mime: string, quality?: number): string | null {
  const { width, height } = algScaledSize(img.naturalWidth, img.naturalHeight);
  if (width === 0 || height === 0) return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, width, height);
  try {
    return quality === undefined ? canvas.toDataURL(mime) : canvas.toDataURL(mime, quality);
  } catch {
    return null;
  }
}

/**
 * Downscale + compress a data-URL image to the upload limits. PNG stays PNG
 * when it fits (logos keep their transparency, QR codes stay crisp); WebP
 * tries WebP first for the same reason; otherwise a JPEG quality ladder
 * (0.85 → 0.3) almost always fits 512px into 200 KB. Returns an error
 * instead of an oversized image — storing it would only fail later at save
 * time, when the user has already moved on.
 */
export async function algDownscaleImageDataUrl(
  dataUrl: string, maxDim: number = ALG_IMAGE_MAX_DIM, maxBytes: number = ALG_IMAGE_MAX_BYTES,
): Promise<ALGDownscaleResult> {
  try {
    const img = await loadImage(dataUrl);
    const candidates: [string, number?][] = [];
    if (dataUrl.startsWith('data:image/png')) {
      candidates.push(['image/png']);
    } else if (dataUrl.startsWith('data:image/webp')) {
      candidates.push(['image/webp', 0.85], ['image/webp', 0.7], ['image/webp', 0.5]);
    }
    for (const q of [0.85, 0.7, 0.5, 0.3]) candidates.push(['image/jpeg', q]);
    let rendered = false;
    for (const [mime, q] of candidates) {
      const out = renderToDataUrl(img, mime, q);
      if (!out) continue;
      rendered = true;
      if (out.length <= maxBytes) return { ok: true, dataUrl: out };
    }
    return rendered
      ? { ok: false, error: `This image is still too large after compression (over ${Math.round(maxBytes / 1000)} KB at ${maxDim}px). Use a smaller or simpler image.` }
      : { ok: false, error: 'This image could not be processed in this browser. Try a different file.' };
  } catch {
    return { ok: false, error: 'That image could not be read. Try a different PNG or JPG file.' };
  }
}
