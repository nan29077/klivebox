import type { Viewport } from "next";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default function GameLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {/* 글자 그대로 넣는다 — <style>{`...`}</style> 로 쓰면 서버가 ">" 를 "&gt;" 로 바꿔 하이드레이션이 깨지고
          화면 전체를 다시 그리다 가끔 빈 화면으로 남는다 (새로고침해야 보이던 원인) */}
      <style dangerouslySetInnerHTML={{ __html: `
        html, body {
          margin: 0 !important;
          padding: 0 !important;
          overflow: hidden !important;
          background: transparent !important;
          background-color: transparent !important;
          background-image: none !important;
          min-height: 0 !important;
          height: 100dvh !important;
          width: 100vw !important;
        }
        html {
          background: transparent !important;
          background-color: transparent !important;
          background-image: none !important;
        }
        body::before, body::after {
          display: none !important;
        }
        nextjs-portal,
        body > nextjs-portal,
        [data-nextjs-dialog-overlay],
        .__next-build-watcher,
        #__next-build-indicator {
          display: none !important;
        }
      ` }} />
      {children}
    </>
  );
}
