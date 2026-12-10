"use client";

import { useFeatureFlags } from "@/components/shared/FeatureFlagsProvider";

// PC 여백의 생성형 일러스트와 대시보드 마크 장식을 관리하는 컴포넌트.
// 최고관리자 "브랜드 마크 장식" 스위치가 켜져 있을 때만 표시.
// 라이브·내 PICK·주문내역 등 모든 공개 페이지에 공통 노출한다.
// 별도의 마크 스티커는 겹치지 않는다.

// 관리자 대시보드용 마크: 화면 전체 좌우 여백에 소형으로 분포
const DASHBOARD_MARKS: {
  src: string;
  top: string;
  size: number;
  rotate: string;
  opacity: number;
  posKey: "left" | "right";
  posVal: string;
}[] = [
  // 왼쪽 — 4마리
  { src: "/klivebox/mark.svg",      top: "18%", size: 36, rotate: "-20deg", opacity: 0.4,  posKey: "left", posVal: "2%" },
  { src: "/klivebox/mark.svg",      top: "40%", size: 42, rotate: "10deg",  opacity: 0.35, posKey: "left", posVal: "8%" },
  { src: "/klivebox/mark.svg",      top: "62%", size: 36, rotate: "-5deg",  opacity: 0.4,  posKey: "left", posVal: "3%" },
  { src: "/klivebox/mark.svg", top: "82%", size: 39, rotate: "15deg",  opacity: 0.35, posKey: "left", posVal: "12%" },
  // 오른쪽 — 4마리
  { src: "/klivebox/mark.svg",      top: "22%", size: 39, rotate: "8deg",   opacity: 0.4,  posKey: "right", posVal: "3%" },
  { src: "/klivebox/mark.svg", top: "46%", size: 36, rotate: "-15deg", opacity: 0.35, posKey: "right", posVal: "10%" },
  { src: "/klivebox/mark.svg",      top: "66%", size: 42, rotate: "6deg",   opacity: 0.4,  posKey: "right", posVal: "5%" },
  { src: "/klivebox/mark.svg", top: "85%", size: 36, rotate: "-10deg", opacity: 0.35, posKey: "right", posVal: "15%" },
];

interface BrandDecorationsProps {
  isDashboard?: boolean;
}

export default function BrandDecorations({ isDashboard = false }: BrandDecorationsProps) {
  const flags = useFeatureFlags();
  if (!flags.brandDecoration) return null;

  const marks = isDashboard ? DASHBOARD_MARKS : [];

  return (
    <>
      {!isDashboard && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-0 hidden bg-[#f8faff] lg:block"
        >
          {/* 앱 양옆에도 안전 여백을 두어 일러스트가 중앙 콘텐츠 뒤로 파고들어 보이지 않게 한다. */}
          <div
            className="absolute inset-y-0 left-0 bg-left bg-no-repeat"
            style={{
              right: "calc(50% + var(--app-half) + clamp(64px, 6vw, 140px))",
              backgroundImage: 'url("/klivebox/studio.webp")',
              backgroundSize: "auto 100%",
              opacity: 0.4,
              filter: "saturate(0.75)",
              maskImage: "linear-gradient(to right, #000 0%, #000 78%, transparent 100%)",
              WebkitMaskImage: "linear-gradient(to right, #000 0%, #000 78%, transparent 100%)",
            }}
          />
          <div
            className="absolute inset-y-0 right-0 bg-right bg-no-repeat"
            style={{
              left: "calc(50% + var(--app-half) + clamp(64px, 6vw, 140px))",
              backgroundImage: 'url("/klivebox/studio.webp")',
              backgroundSize: "auto 100%",
              opacity: 0.4,
              filter: "saturate(0.75)",
              maskImage: "linear-gradient(to left, #000 0%, #000 78%, transparent 100%)",
              WebkitMaskImage: "linear-gradient(to left, #000 0%, #000 78%, transparent 100%)",
            }}
          />
        </div>
      )}
      {marks.map((mark, i) => {
        const style: React.CSSProperties = {
          position: "fixed",
          top: mark.top,
          [mark.posKey]: mark.posVal,
          zIndex: 5,
          opacity: mark.opacity,
          transform: `rotate(${mark.rotate})`,
          pointerEvents: "none",
          userSelect: "none",
        };
        return (
          <img
            key={i}
            src={mark.src}
            alt=""
            width={mark.size}
            height={mark.size}
            style={style}
            className="hidden lg:block"
          />
        );
      })}
    </>
  );
}
