import type { Design } from "./config";

// PC 원본과 분리된 모바일 전용 세로 구도. 기존 자산은 복구를 위해 보존한다.
export function mobileSceneImage(design: Design, index: number) {
  return `/izbeau/${design}/mobile-${index}-20261119.webp`;
}
