import { normalizeSellerAvatar } from "./sellerAvatars";

/** 셀러 이외 계정이 공유하는 마이크·헤드셋 없는 사람 캐릭터 50종. */
export const ACCOUNT_AVATARS = Array.from(
  { length: 50 },
  (_, index) =>
    `/avatars/accounts/v2/account-${String(index + 1).padStart(2, "0")}.webp`,
);
export const ACCOUNT_FEMALE_AVATARS = ACCOUNT_AVATARS.filter(
  (_, index) => index % 2 === 0,
);
export const ACCOUNT_MALE_AVATARS = ACCOUNT_AVATARS.filter(
  (_, index) => index % 2 === 1,
);

export function randomAccountAvatar(gender?: string | null): string {
  const normalized = gender?.toLowerCase();
  const pool =
    normalized === "female"
      ? ACCOUNT_FEMALE_AVATARS
      : normalized === "male"
        ? ACCOUNT_MALE_AVATARS
        : ACCOUNT_AVATARS;
  return pool[Math.floor(Math.random() * pool.length)];
}

export function normalizeProfileAvatar(
  src: string | null | undefined,
): string | null {
  const seller = normalizeSellerAvatar(src);
  if (!seller) return null;
  try {
    const pathname = decodeURIComponent(
      new URL(seller, "http://127.0.0.1:3099").pathname,
    );
    const match = pathname.match(
      /^\/avatars\/(관리자|중간관리자|파트너|브랜드사|여성구매회원|남성구매회원)_([1-9]|1[0-3])\.png$/,
    );
    if (match) {
      const ranges: Record<string, { offset: number; count: number }> = {
        관리자: { offset: 0, count: 5 },
        파트너: { offset: 5, count: 5 },
        // 예전 파일 이름(public/avatars/중간관리자_N.png)으로 저장된 파트너 사진도 같은 새 사진으로 바꾼다.
        중간관리자: { offset: 5, count: 5 },
        브랜드사: { offset: 10, count: 6 },
        여성구매회원: { offset: 16, count: 13 },
        남성구매회원: { offset: 29, count: 13 },
      };
      const group = ranges[match[1]],
        index = Number(match[2]);
      if (index <= group.count)
        return ACCOUNT_AVATARS[group.offset + index - 1];
    }
  } catch {
    /* 직접 등록한 사진 주소는 원문 그대로 유지한다. */
  }
  return seller;
}

export function isDefaultProfileAvatar(
  src: string | null | undefined,
): boolean {
  if (!src) return false;
  const normalized = normalizeProfileAvatar(src);
  if (normalized !== src) return true;
  try {
    return /^\/avatars\/(sellers|accounts)\/v2\/(seller|account)-\d{2}\.webp$/.test(
      new URL(src, "http://127.0.0.1:3099").pathname,
    );
  } catch {
    return false;
  }
}

/** 직접 올린 사진 > 직접 고른 사진 아바타 > 소셜 사진 > 배정 캐릭터 순서. */
export function preferredProfileImage(
  uploaded?: string | null,
  avatar?: string | null,
  provider?: string | null,
): string | null {
  if (uploaded) return normalizeProfileAvatar(uploaded);
  if (avatar && !isDefaultProfileAvatar(avatar)) return avatar;
  if (provider && !isDefaultProfileAvatar(provider)) return provider;
  return normalizeProfileAvatar(avatar || provider);
}
