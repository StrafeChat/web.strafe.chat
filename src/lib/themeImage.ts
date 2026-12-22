/**
 * A picture for a theme. Themes may not load anything (theme/cssSafety.ts), so it goes in the
 * CSS itself as a data: URL, and the whole theme has to stay under THEME_CSS_MAX: scale and
 * compress until it fits what is left. Re-encoding also drops the photo's metadata.
 */
const SIDES = [1920, 1600, 1280, 960, 720, 480];
const QUALITIES = [0.82, 0.68, 0.5];

function encode(canvas: HTMLCanvasElement, type: string, quality: number): string | null {
  const url = canvas.toDataURL(type, quality);
  // A browser that cannot write the type hands back a PNG.
  return url.startsWith(`data:${type}`) ? url : null;
}

/** The picture as a data: URL of at most `budget` characters, or null when it cannot be read or cannot fit. */
export async function themeImageUrl(file: Blob, budget: number): Promise<string | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return null;
  }
  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    let last = 0;
    for (const side of SIDES) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      if (scale === last) continue;
      last = scale;
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const q of QUALITIES) {
        const url = encode(canvas, 'image/webp', q) ?? encode(canvas, 'image/jpeg', q);
        if (url && url.length <= budget) return url;
      }
    }
    return null;
  } finally {
    bitmap.close();
  }
}
