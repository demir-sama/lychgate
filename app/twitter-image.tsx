import { ImageResponse } from "next/og";
import { SiteImage } from "@/lib/site-image";

export const alt = "Lychgate: every dead link, and how it died.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image() {
  return new ImageResponse(<SiteImage />, { ...size });
}
