import type { Metadata, Viewport } from "next";
import "./gkd.css";

export const metadata: Metadata = {
  title: "GKD Championship 2027",
  description:
    "Campeonato GKD 2027 — Standings, tiempos, equipos y Driver of the Day",
  openGraph: {
    title: "GKD Championship 2027",
    description: "Standings, tiempos, equipos y más del Campeonato GKD 2027",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#0a0a0e",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
