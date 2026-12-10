/** @type {import('next').NextConfig} */
const nextConfig = {
  // Windows 로컬 빌드는 설치된 node_modules로 실행한다. 패키징용 파일 추적은 배포 플랫폼에서 수행한다.
  outputFileTracing: process.platform !== "win32",
  distDir: process.env.NODE_ENV === "development" ? ".next-klivebox-dev" : ".next-klivebox",
  webpack: (config, { dev }) => {
    if (dev || process.env.KLIVEBOX_BUILD_LOW_MEMORY === "1") {
      config.cache = false;
    }
    return config;
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**" },
      { protocol: "http", hostname: "**" },
    ],
    unoptimized: true,
    minimumCacheTTL: 86400,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  async headers() {
    return [{ source: "/:path*", headers: [{ key: "Content-Security-Policy", value: "connect-src \'self\' ws://127.0.0.1:3099 ws://localhost:3099; form-action \'self\'; object-src \'none\'; base-uri \'self\'" }] }];
  },
  // 공동구매 기능 제거(2026-10) — 예전 링크(알림톡·배너·북마크)가 404 가 되지 않도록 돌려보낸다
  async redirects() {
    return [
      { source: "/campaigns", destination: "/", permanent: false },
      { source: "/campaigns/:path*", destination: "/", permanent: false },
      { source: "/seller/campaigns", destination: "/seller", permanent: false },
      { source: "/admin/campaigns", destination: "/admin", permanent: false },
      { source: "/brand/campaigns", destination: "/brand", permanent: false },
    ];
  },
  poweredByHeader: false,
  compress: true,
  reactStrictMode: false,
  experimental: {
    ...(process.env.KLIVEBOX_BUILD_LOW_MEMORY === "1" ? { cpus: 1, webpackBuildWorker: true } : {}),
    optimizePackageImports: ["date-fns", "@prisma/client"],
    // Windows에서 사용자 홈 디렉터리까지 추적해 EPERM이 나는 Prisma 생성 파일을 제외한다.
    ...(process.platform === "win32" ? { outputFileTracingExcludes: { "**/*": ["./src/generated/prisma/**/*"] } } : {}),
    serverActions: {
      bodySizeLimit: "25mb",
    },
  },
};

module.exports = nextConfig;
