import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /**
   * Pinned to this directory.
   *
   * Without it, Turbopack walks upward looking for a lockfile, finds one in a
   * parent OneDrive folder outside the project, and warns on every build. The
   * web app is self-contained, so its root is here.
   */
  turbopack: {
    root: __dirname,
  },
};

export default nextConfig;
