import { BrandSymbol } from "./BrandProvider";

interface Props {
  className?: string;
  iconSize?: number; // 하위 호환용, 사용 안 함
}

/**
 * 상품 사진이 없을 때 모든 화면에서 쓰는 표준 "노이미지" 스티커.
 * - 기본 이미지와 동일한 비율로 현재 콘셉트의 심벌을 표시한다.
 * - 배경: 연한 크림색(brand-50) — 라이브 상품 미리보기 첫 칸과 같은 모양
 * - 칸 크기는 className(w-·h-·rounded-·border 등)으로 사용처가 정하고, 비율·여백은 여기서만 정한다.
 * (2026-11-17) 화면마다 상자 아이콘·회색 빈칸 등으로 제각각이던 대체 표시를 이 컴포넌트 하나로 통일.
 */
export default function NoImagePlaceholder({ className = "w-full h-full" }: Props) {
  return (
    <div
      className={`flex items-center justify-center bg-brand-50 overflow-hidden ${className}`}
      role="img"
      aria-label="이미지 없음"
    >
      <BrandSymbol className="h-[22%] w-[22%] object-contain" draggable={false} />
    </div>
  );
}
