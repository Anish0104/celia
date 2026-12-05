import "./globals.css";
import type { ReactNode } from "react";
import { Figtree } from "next/font/google";
import { POLYFILL_BOOT } from "@/lib/polyfills";
import { THEME_BOOT } from "@/lib/theme";
import Navbar from "./_components/Navbar";

// One variable font for everything (Google Sans Flex isn't in next/font, so Figtree).
const sans = Figtree({ subsets: ["latin"], variable: "--font-sans", display: "swap" });

export const metadata = {
  title: "Celia",
  description: "Celia: a finance agent bold enough to act, safe enough to trust.",
  manifest: "/manifest.webmanifest",
};
export const viewport = {
  width: "device-width", initialScale: 1,
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#EAF2F8" }, { media: "(prefers-color-scheme: dark)", color: "#0E1A24" }],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="light" className={sans.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: POLYFILL_BOOT }} />
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      </head>
      <body>
        <div className="bg-wash" aria-hidden="true">
          <div className="bg-blob bg-blob-a" />
          <div className="bg-blob bg-blob-b" />
        </div>
        <div className="bg-grain" aria-hidden="true" />
        <Navbar />
        {children}
        <footer className="foot">demo · fictional customer · sandbox payments</footer>
      </body>
    </html>
  );
}
