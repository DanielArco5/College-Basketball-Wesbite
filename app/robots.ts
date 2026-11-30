import type { MetadataRoute } from "next";

// Written once, at build time, to out/robots.txt.
export const dynamic = "force-static";

// Every page is a static file now, so crawlers are welcome everywhere:
// a visit costs nothing.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
  };
}
