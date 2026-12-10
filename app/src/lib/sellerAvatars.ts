/** 헤드셋을 착용한 사람 셀러 캐릭터. 버전 경로로 기존 이미지 캐시와 구분한다. */
export const SELLER_AVATARS = Array.from(
  { length: 30 },
  (_, index) =>
    `/avatars/sellers/v2/seller-${String(index + 1).padStart(2, "0")}.webp`,
);

/** 가입 시 한 번 선택해 User.avatar에 저장한다. 화면 렌더링에서는 호출하지 않는다. */
export function randomSellerAvatar(): string {
  return SELLER_AVATARS[Math.floor(Math.random() * SELLER_AVATARS.length)];
}

/** 저장된 예전 기본 아바타 경로만 치환한다. 직접 등록한 사진과 새 배정 값은 유지한다. */
export function normalizeSellerAvatar(
  src: string | null | undefined,
): string | null {
  if (!src) return null;
  try {
    const pathname = decodeURIComponent(
      new URL(src, "http://127.0.0.1:3099").pathname,
    );
    const legacy = pathname.match(/^\/avatars\/라이브셀러_([1-9]|10)\.png$/);
    if (legacy) return SELLER_AVATARS[Number(legacy[1]) - 1];
  } catch {
    // 외부 사진 주소가 잘못 인코딩되어 있어도 프로필 화면을 중단하지 않는다.
  }
  return src;
}
