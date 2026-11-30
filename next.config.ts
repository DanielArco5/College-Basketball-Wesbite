import type { NextConfig } from "next";

/**
 * The site is a static export: `next build` writes plain HTML to out/,
 * from the JSON scripts/export-data.ts saved, and nothing runs when
 * someone visits. See STATIC-PLAN.md.
 */
const nextConfig: NextConfig = {
  output: "export",
  // The image optimiser needs a server.
  images: { unoptimized: true },
  // Static hosts serve /player/123/index.html for /player/123/.
  trailingSlash: true,
  // Next stamps this id into every page. Left to itself it's new on every
  // build, which would make all ~5,500 pages look changed and upload again
  // on each deploy. Tied to the commit, a page whose data didn't change
  // comes out byte-for-byte the same and the host skips it.
  generateBuildId: async () => process.env.GITHUB_SHA ?? "local",
};

export default nextConfig;
