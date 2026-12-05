import { Figtree } from "next/font/google";
import type { ReactNode } from "react";
import "./app.css";
import "./screens.css";
import AppShell from "./_ui/AppShell";

// Figtree 300–700, bound to --font-sans (app.css). Set on <body>, so it wins over the :root fallback.
const figtree = Figtree({ subsets: ["latin"], weight: ["300", "400", "500", "600", "700"], variable: "--font-sans", display: "swap" });

export const metadata = {
  title: "Celia", description: "Celia: your pocket co-signer.", manifest: "/manifest.webmanifest",
  icons: { icon: "/icons/celia-192.png", apple: "/icons/celia-192.png" },
  appleWebApp: { capable: true, title: "Celia", statusBarStyle: "default" },
};
export const viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#FFFFFF" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className={figtree.variable}><AppShell>{children}</AppShell></body>
    </html>
  );
}
