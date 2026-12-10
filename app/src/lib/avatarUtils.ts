import { SELLER_AVATARS } from "./sellerAvatars";
import {
  ACCOUNT_AVATARS,
  ACCOUNT_FEMALE_AVATARS,
  ACCOUNT_MALE_AVATARS,
} from "./accountAvatars";
import { pickRoleAvatar } from "./defaults";
export type UserRole =
  | "SUPER_ADMIN"
  | "MIDDLE_ADMIN"
  | "BRAND_ADMIN"
  | "SELLER"
  | "NODE"
  | "BUYER";

export function getDefaultAvatar(
  role: UserRole,
  gender?: "male" | "female",
  index?: number,
): string {
  const pool =
    role === "SELLER"
      ? SELLER_AVATARS
      : role === "BUYER" && gender === "male"
        ? ACCOUNT_MALE_AVATARS
        : role === "BUYER" && gender === "female"
          ? ACCOUNT_FEMALE_AVATARS
          : ACCOUNT_AVATARS;
  const value = Number.isFinite(index) ? Math.trunc(index!) : 0;
  return pool[((value % pool.length) + pool.length) % pool.length];
}
export function getAvatarCount(role: UserRole): number {
  return role === "SELLER" ? SELLER_AVATARS.length : ACCOUNT_AVATARS.length;
}
export function getAvatarByIdHash(
  userId: string,
  role: UserRole,
  gender?: "male" | "female",
): string {
  return pickRoleAvatar(userId, role, gender);
}
