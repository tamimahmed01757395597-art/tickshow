/**
 * Image URL helpers for the public storefront.
 *
 * Supabase Storage can resize and compress images on the fly. External images
 * (for example the hero artwork) already request compressed variants from
 * their own provider, so they are left untouched here.
 */
export function optimizedImageUrl(url: string | undefined, width: number): string {
  if (!url) return "";
  try {
    const parsed = new URL(url);
    if (!parsed.pathname.includes("/storage/v1/object/")) return url;
    parsed.searchParams.set("width", String(width));
    parsed.searchParams.set("quality", "80");
    parsed.searchParams.set("format", "webp");
    return parsed.toString();
  } catch {
    return url;
  }
}

export function responsiveImageSrcSet(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    if (!parsed.pathname.includes("/storage/v1/object/")) return undefined;
    return [400, 800, 1200].map((width) => `${optimizedImageUrl(url, width)} ${width}w`).join(", ");
  } catch {
    return undefined;
  }
}
