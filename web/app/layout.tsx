import "./globals.css";
import type { ReactNode } from "react";
import { DM_Sans } from "next/font/google";
import { THEME_BOOT } from "@/lib/theme";
import Navbar from "./_components/Navbar";

const dm = DM_Sans({ subsets: ["latin"], axes: ["opsz"], variable: "--font-dm", display: "swap" });

// Only the icons the site uses (icon_names must be sorted), so the icon font stays tiny.
const ICONS = ["cancel", "check_circle", "chevron_right", "dark_mode", "description", "face", "favorite", "fingerprint",
  "light_mode", "play_arrow", "psychology", "shield", "trending_up"].sort().join(",");
const ICON_CSS = `https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@24,400,1,0&icon_names=${ICONS}&display=block`;

export const metadata = {
  title: "Celia",
  description: "Celia: a finance agent bold enough to act, safe enough to trust.",
  manifest: "/manifest.webmanifest",
};
export const viewport = {
  width: "device-width", initialScale: 1,
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#F7F7F7" }, { media: "(prefers-color-scheme: dark)", color: "#121217" }],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="light" className={dm.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link rel="stylesheet" href={ICON_CSS} />
      </head>
      <body>
        <Navbar />
        {children}
        <footer className="foot">demo · fictional customer · sandbox payments</footer>
      </body>
    </html>
  );
}
