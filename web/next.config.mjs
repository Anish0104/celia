/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // the old separate pages are now sections of the one-page story
  async redirects() {
    return [
      { source: "/futures", destination: "/#think", permanent: false },
      { source: "/trust", destination: "/#trust", permanent: false },
      { source: "/twin", destination: "/#fool", permanent: false },
      { source: "/approve/latest", destination: "/approve", permanent: false },
    ];
  },
};
export default nextConfig;
