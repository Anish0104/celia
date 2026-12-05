import "./globals.css";
import type { ReactNode } from "react";

export const metadata = { title: "Moneyverse", manifest: "/manifest.webmanifest" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="wrap">
          <nav className="muted">
            <b>MONEYVERSE</b>&nbsp;&nbsp;
            <a href="/">Dashboard</a><a href="/futures">Futures</a><a href="/twin">Twin</a>
            <a href="/trust">Trust</a><a href="/submit">Submit email</a><a href="/register">Register passkey</a>
          </nav>
          {children}
        </div>
      </body>
    </html>
  );
}
