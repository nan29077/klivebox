import type { DefaultSession } from "next-auth";

type AppRole = "SUPER_ADMIN" | "NODE" | "MIDDLE_ADMIN" | "BRAND_ADMIN" | "SELLER" | "GROUP_SELLER" | "BUYER";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: AppRole;
      sellerSlug: string | null;
      brandId: string | null;
      middleAdminId: string | null;
      mustResetPassword: boolean;
      impersonating?: boolean;
      // 최고관리자 Google OTP 미인증 세션(도입 이전 발급) — role 은 BUYER 로 강등되어 내려간다
      mfaRequired: boolean;
      // 2026-12-08 파트너·에이전시 채널 방송실 세션 — 돌아갈 계정(User.id). 일반 로그인은 null
      channelBack?: string | null;
      // 2026-12-08 2차 방송실 번호(1 = 채널 스튜디오)
      channelSlotNo?: number | null;
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    role: AppRole;
    sellerSlug: string | null;
    brandId: string | null;
    middleAdminId: string | null;
    mustResetPassword: boolean;
    mfaVerified?: boolean;
    channelBack?: string | null;
    channelSlotNo?: number | null;
  }
}
