import "./globals.css";
import "./app.css";
import type { ReactNode } from "react";
import { THEME_BOOT } from "@/lib/theme";
import AppShell from "./_ui/AppShell";

export const metadata = {
  title: "Celia", description: "Celia: your pocket co-signer.", manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Celia", statusBarStyle: "default" },
};
export const viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#FFFFFF" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} /></head>
      <body><AppShell>{children}</AppShell></body>
    </html>
  );
}
