import "./globals.css";
import type { ReactNode } from "react";
import Celia from "./_components/Celia";

export const metadata = { title: "Celia", description: "Celia: a finance agent bold enough to act, safe enough to trust.", manifest: "/manifest.webmanifest" };
export const viewport = { themeColor: "#13100e", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="wrap">
          <header className="topbar">
            <a href="/" className="brand"><Celia size={38} still tier={1} />Celia</a>
            <nav className="nav">
              <a href="/">Dashboard</a><a href="/futures">Futures</a><a href="/trust">Trust</a>
              <a href="/twin">Try to break it</a><a href="/submit">Send an email</a>
              <a href="/approve/latest">Approvals</a><a href="/register">Passkey</a>
            </nav>
          </header>
          {children}
        </div>
      </body>
    </html>
  );
}
