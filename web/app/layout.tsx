import "./globals.css";
import type { ReactNode } from "react";
import { THEME_BOOT } from "@/lib/theme";
import ActivityDrawer from "./_components/ActivityDrawer";
import CeliaSVG from "./_components/CeliaSVG";
import ThemeToggle from "./_components/ThemeToggle";

export const metadata = {
  title: "Celia",
  description: "Celia: a finance agent bold enough to act, safe enough to trust.",
  manifest: "/manifest.webmanifest",
};
export const viewport = {
  width: "device-width", initialScale: 1,
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#ffffff" }, { media: "(prefers-color-scheme: dark)", color: "#000000" }],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} /></head>
      <body>
        <header className="topbar">
          <div className="container">
            <a href="/" className="brand"><CeliaSVG size={28} still tier={0} />Celia</a>
            <nav className="topnav" aria-label="Main">
              <a className="sec" href="/#case">The case</a><a className="sec" href="/#think">Thinking</a>
              <a className="sec" href="/#approve">Approval</a><a className="sec" href="/#trust">Trust</a><a className="sec" href="/#fool">Try it</a>
              <ActivityDrawer />
              <ThemeToggle />
            </nav>
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}
