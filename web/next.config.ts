import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      { source: "/standings", destination: "/standings/pilotos", permanent: true },
    ];
  },
  async headers() {
    return [
      {
        // Hand the calendar to the phone's calendar app instead of showing it as text.
        source: "/calendario/gkd-2027.ics",
        headers: [
          { key: "Content-Disposition", value: 'attachment; filename="GKD-2027-pretemporada.ics"' },
        ],
      },
    ];
  },
  async rewrites() {
    return [
      { source: "/calendario", destination: "/calendario/index.html" },
    ];
  },
};

export default nextConfig;
