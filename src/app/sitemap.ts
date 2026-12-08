import type { MetadataRoute } from "next";

const siteUrl = (
  process.env.NEXT_PUBLIC_APP_URL ||
  process.env.NEXT_PUBLIC_SITE_URL ||
  "https://makindoorpool.vercel.app"
).replace(/\/+$/, "");

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: `${siteUrl}/`,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${siteUrl}/book`,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: `${siteUrl}/booking-status`,
      changeFrequency: "weekly",
      priority: 0.6,
    },
  ];
}
