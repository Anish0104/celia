/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Next's gzip buffers the proxied event stream (/api/events/stream) until it closes; Vercel compresses at its edge anyway
  compress: false,
  // the old separate pages are now sections of the one-page story
  async redirects() {
    return [
      { source: "/futures", destination: "/#think", permanent: false },
      { source: "/trust", destination: "/#trust", permanent: false },
      { source: "/twin", destination: "/#fool", permanent: false },
      { source: "/approve/latest", destination: "/approve", permanent: false },
    ];
  },
  // the browser reaches the backend through this origin: /api/x -> BACKEND_URL/x (default http://localhost:8000)
  // (streamed through, so Server-Sent Events from /api/events/stream arrive as they are sent)
  async rewrites() {
    const backend = (process.env.BACKEND_URL || "http://localhost:8000").replace(/\/+$/, "");
    return [{ source: "/api/:path*", destination: `${backend}/:path*` }];
  },
};
export default nextConfig;
