import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      { source: "/standings", destination: "/standings/pilotos", permanent: true },
    ];
  },
  async rewrites() {
    return [
      { source: "/calendario", destination: "/calendario/index.html" },
    ];
  },
};

export default nextConfig;
