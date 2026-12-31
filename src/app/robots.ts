import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/book", "/booking-status", "/terms", "/privacy"],
        disallow: ["/admin", "/admin/", "/api", "/api/"],
      },
    ],
  };
}
