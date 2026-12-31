// 서버 시계가 UTC(클라우드 기본값)여도 "오늘·이번 달"과 화면 날짜가 한국 시간으로 나오게 한다.
process.env.TZ = "Asia/Seoul";

// 개발 서버 실시간 갱신(웹소켓) 주소. 운영 도메인이 정해지면 NEXT_PUBLIC_APP_URL 만 바꾸면 된다.
const appUrl = new URL(process.env.NEXT_PUBLIC_APP_URL || "http://127.0.0.1:3099");
const socketOrigins =
  appUrl.protocol === "https:"
    ? `wss://${appUrl.host}`
    : `ws://${appUrl.host} ws://localhost:${appUrl.port || "80"}`;

// 개발 서버는 브라우저에서도 외부 연결을 막는다(원본 서비스·외부 연동과 분리).
// 운영 빌드는 라이브 영상(IVS)·결제창(PG) 등 외부 연동이 필요하므로 연결을 막지 않고, 결제창 form 전송만 PG 주소로 허용한다.
const PG_FORM_HOSTS = "https://*.seedpayments.co.kr https://*.smartropay.co.kr";
const contentSecurityPolicy =
  process.env.NODE_ENV === "production"
    ? `form-action 'self' ${PG_FORM_HOSTS}; object-src 'none'; base-uri 'self'`
    : `connect-src 'self' ${socketOrigins}; form-action 'self'; object-src 'none'; base-uri 'self'`;

/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: process.env.NODE_ENV === "development" ? ".next-klivebox-dev" : ".next-klivebox",
  webpack: (config, { dev, nextRuntime, webpack }) => {
    if (dev || process.env.KLIVEBOX_BUILD_LOW_MEMORY === "1") {
      config.cache = false;
    }
    if (nextRuntime === "edge") {
      const compression = require.resolve("./src/lib/edgeCompression.ts");
      config.plugins.unshift(new webpack.ProvidePlugin({
        CompressionStream: [compression, "EdgeCompressionStream"],
        DecompressionStream: [compression, "EdgeDecompressionStream"],
      }));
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
    return [{ source: "/:path*", headers: [{ key: "Content-Security-Policy", value: contentSecurityPolicy }] }];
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
    serverComponentsExternalPackages: ["@resvg/resvg-js"],
    ...(process.env.KLIVEBOX_BUILD_LOW_MEMORY === "1" ? { cpus: 1, webpackBuildWorker: true } : {}),
    optimizePackageImports: ["date-fns", "@prisma/client"],
    // 로컬 설정과 시험용 Prisma 스키마는 배포 파일이 아니다. Windows에서는 경로 패턴 대신 파일명도 명시한다.
    outputFileTracingExcludes: {
      "**/*": [
        ".env", ".env.local", ".env.production", ".env.production.local", ".env.*", ".klivebox/**/*", "tmp/**/*",
        ...(process.platform === "win32" ? require("node:fs").globSync?.("tmp/**/schema.prisma") ?? [] : []),
      ],
    },
    serverActions: {
      bodySizeLimit: "25mb",
    },
  },
};

module.exports = nextConfig;
