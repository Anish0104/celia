// The browser talks only to this app; /api/* is forwarded to the Celia backend (CELIA_API_URL).
// Same origin means no CORS setup, and on an iPhone one ngrok tunnel (this app) is enough.
const API = (process.env.CELIA_API_URL || "http://localhost:8000").replace(/\/$/, "");

/** @type {import('next').NextConfig} */
export default {
  reactStrictMode: true,
  devIndicators: false,   // the dev badge sits on the tab bar on a phone
  allowedDevOrigins: ["*.ngrok-free.app", "*.ngrok-free.dev", "*.ngrok.app", "*.ngrok.io"],
  async rewrites() { return [{ source: "/api/:path*", destination: `${API}/:path*` }]; },
};
