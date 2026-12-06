// Shrinks images before they're uploaded for email: most emails are 600px wide, so anything wider than 1200px
// (sharp on high-density screens) is resized, and photos are re-encoded as JPEG. Smaller images load faster and
// keep emails under Gmail's clipping size. GIFs (they may be animated) and SVGs are left alone.
//
// WebP is converted too: Outlook and some older apps can't show it in email.

const MAX_W = 1200;
const OK_AS_IS = new Set(["image/png", "image/jpeg"]);

export type Shrunk = { file: File; before: number; after: number; changed: boolean };

function hasAlpha(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const d = ctx.getImageData(0, 0, w, h).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 255) return true;
  return false;
}

const blob = (c: HTMLCanvasElement, type: string, q?: number) => new Promise<Blob | null>((ok) => c.toBlob(ok, type, q));

/** Resizes and recompresses an image for email. Returns the original when that's already smaller. */
export async function shrinkImage(file: File, opts: { maxWidth?: number } = {}): Promise<Shrunk> {
  const before = file.size;
  const same = { file, before, after: before, changed: false };
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || typeof createImageBitmap !== "function") return same;
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file); } catch { return same; }
  const maxW = opts.maxWidth || MAX_W;
  const scale = Math.min(1, maxW / bmp.width);
  const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return same;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  // Transparent images (logos, icons) stay PNG; everything else becomes a JPEG.
  const alpha = file.type !== "image/jpeg" && hasAlpha(ctx, w, h);
  const type = alpha ? "image/png" : "image/jpeg";
  const out = await blob(c, type, alpha ? undefined : 0.82);
  if (!out) return same;
  // Keep the original when it's an email-safe type, wasn't resized and is already smaller.
  if (scale === 1 && OK_AS_IS.has(file.type) && out.size >= before) return same;
  const name = file.name.replace(/\.\w+$/, "") + (type === "image/png" ? ".png" : ".jpg");
  return { file: new File([out], name, { type, lastModified: Date.now() }), before, after: out.size, changed: true };
}

const kb = (n: number) => n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
/** "2.4 MB → 180 KB" for a toast, or "" when nothing changed. */
export const shrinkNote = (r: Shrunk) => r.changed && r.after < r.before ? `${kb(r.before)} → ${kb(r.after)}` : "";
