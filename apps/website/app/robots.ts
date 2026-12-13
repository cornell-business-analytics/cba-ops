import type { MetadataRoute } from "next";

const BASE_URL =
  process.env["NEXT_PUBLIC_SITE_URL"] ?? "https://cornellbusinessanalytics.org";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: "/alumni/" },
    sitemap: `${BASE_URL}/sitemap.xml`,
  };
}
