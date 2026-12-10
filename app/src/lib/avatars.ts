import {
  ACCOUNT_AVATARS,
  ACCOUNT_MALE_AVATARS,
  ACCOUNT_FEMALE_AVATARS,
  randomAccountAvatar,
} from "./accountAvatars";
import { SELLER_AVATARS, randomSellerAvatar } from "./sellerAvatars";

// 이전 선택 UI의 export 이름을 유지하며 모든 계정이 같은 캐릭터 계열을 사용한다.
export const AVATAR_SETS = {
  BUYER_MALE: ACCOUNT_MALE_AVATARS,
  BUYER_FEMALE: ACCOUNT_FEMALE_AVATARS,
  ADMIN: ACCOUNT_AVATARS,
  ADMIN_MALE: ACCOUNT_MALE_AVATARS,
  ADMIN_FEMALE: ACCOUNT_FEMALE_AVATARS,
  MIDDLE_ADMIN: ACCOUNT_AVATARS,
  MIDDLE_ADMIN_MALE: ACCOUNT_MALE_AVATARS,
  MIDDLE_ADMIN_FEMALE: ACCOUNT_FEMALE_AVATARS,
  SELLER: SELLER_AVATARS,
  BRAND_ADMIN: ACCOUNT_AVATARS,
  BRAND_ADMIN_MALE: ACCOUNT_MALE_AVATARS,
  BRAND_ADMIN_FEMALE: ACCOUNT_FEMALE_AVATARS,
};

/** 가입·계정 생성 시에만 호출하고 결과를 저장한다. 직접 등록한 사진은 덮어쓰지 않는다. */
export function getRandomAvatar(role: string, gender?: string | null): string {
  return role === "SELLER" ? randomSellerAvatar() : randomAccountAvatar(gender);
}
