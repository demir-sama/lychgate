import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

// The home page and the privacy page. Shared reports (/r/*) are not listed.
export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: `${SITE_URL}/` }, { url: `${SITE_URL}/privacy` }];
}
