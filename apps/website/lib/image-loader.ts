// Custom next/image loader (see next.config.mjs).
//
// Vercel's optimizer is off (its quota ran out — see apps/website/next.config.mjs),
// so the backend resizes instead: /web/v1/assets/{key}?w=N returns a cached WebP
// N px wide. Every other image (e.g. /logo.png) is served as-is.

const WIDTHS = [64, 128, 256, 384, 640, 828, 1080, 1600];

export default function imageLoader({ src, width }: { src: string; width: number }): string {
  if (!src.includes("/web/v1/assets/uploads/")) return src;
  const w = WIDTHS.find((x) => x >= width) ?? WIDTHS[WIDTHS.length - 1];
  return `${src}${src.includes("?") ? "&" : "?"}w=${w}`;
}
