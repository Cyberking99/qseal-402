import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@qseal/core"],
  reactStrictMode: true,
};

export default nextConfig;
