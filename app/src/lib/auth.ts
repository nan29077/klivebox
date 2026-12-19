import { AGENCY_MODE, BRAND_ACCOUNTS_ENABLED, SELLER_SERVICE_NAME } from "@/lib/accountLabels";
import { ACCOUNT_SCOPE_ERROR, parseAuthScope, type AuthScope } from "@/lib/authScope";
import NextAuth, { CredentialsSignin, type NextAuthConfig } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Kakao from "next-auth/providers/kakao";
import Naver from "next-auth/providers/naver";
import Google from "next-auth/providers/google";
import { PrismaAdapter } from "@auth/prisma-adapter";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { accountState, forgetAccountState } from "@/lib/sessionGuard";
import {
  SELLER_REF_COOKIE,
  isValidSellerSlug,
  linkReferralForNewBuyer,
} from "@/lib/referral";
import { verifyChannelToken, verifyImpersonationToken } from "@/lib/impersonation";
import { clearLoginFails, loginLockKeys, loginLocked, recordLoginFail } from "@/lib/loginLock";
import { randomAvatar, preferredProfileImage } from "@/lib/defaults";
import {
  completeEnrollment,
  verifyEnrolledTotp,
  resolveTotpSecret,
} from "@/lib/totp";

import { isReadonlyPreview } from "@/lib/hq/readonly";
import { recordSocialPhone } from "@/lib/socialPhone";

class AccountScopeError extends CredentialsSignin {
  code = ACCOUNT_SCOPE_ERROR;
}

async function accountMatchesScope(user: { id: string; role: string }, scope: AuthScope) {
  let isBuyer = user.role === "BUYER";
  // 에이전시 계정은 BUYER 역할로 저장되며, 가입 신청·반려 상태도 연결 정보로 구분한다.
  if (isBuyer && AGENCY_MODE) {
    const agency = await prisma.kliveboxAgencyAccount.findUnique({
      where: { userId: user.id },
      select: { userId: true },
    }).catch((error: unknown) => {
      if ((error as { code?: string } | null)?.code === "P2021") return null;
      throw error;
    });
    isBuyer = !agency;
  }
  return isBuyer === (scope === "buyer");
}

async function checkLoginScope(user: { id: string; role: string }, value: unknown) {
  if (value === undefined) return;
  const scope = parseAuthScope(value);
  if (!scope || !(await accountMatchesScope(user, scope))) throw new AccountScopeError();
}

// 환경변수 미설정 provider 는 등록하지 않는다 (getProviders() 결과에서도 자동 제외).
const providers: NextAuthConfig["providers"] = [
  Credentials({
    name: "credentials",
    credentials: {
      email: { label: "Email", type: "email" },
      password: { label: "Password", type: "password" },
      otp: { label: "OTP", type: "text" },
      scope: { label: "Account scope", type: "text" },
    },
    async authorize(credentials, request) {
      if (!credentials?.email || !credentials?.password) return null;
      // 로그인 5회 실패 시 10분 잠금 (2026-11-26)
      const lockKeys = loginLockKeys(String(credentials.email), request as Request | undefined);
      if (loginLocked(lockKeys)) return null;

      const user = await prisma.user.findUnique({
        where: { email: credentials.email as string },
        include: {
          sellerProfile: { select: { slug: true, isApproved: true } },
          brandProfile: { select: { id: true } },
          middleAdminProfile: { select: { id: true } },
        },
      });

      if (!user || !user.isActive || !user.password) {
        // 없는 계정·정지 계정·소셜 전용 계정도 같은 방식으로 센다(계정 존재 여부를 알 수 없게)
        recordLoginFail(lockKeys);
        return null;
      }

      const isValid = await bcrypt.compare(
        credentials.password as string,
        user.password,
      );
      if (!isValid) {
        recordLoginFail(lockKeys);
        return null;
      }

      // 계정 유형은 비밀번호 확인 후, OTP와 세션 발급 전에 검사한다.
      await checkLoginScope(user, credentials.scope);

      if (
        user.role === "SELLER" &&
        user.sellerProfile &&
        !user.sellerProfile.isApproved
      ) {
        throw new Error("SELLER_NOT_APPROVED");
      }
      // K 라이브 박스·K 브랜드몰은 브랜드사(바이어) 계정을 쓰지 않는다(2026-11-23) — 본사가 상품을 직접·API로 등록
      if (user.role === "BRAND_ADMIN" && !BRAND_ACCOUNTS_ENABLED) throw new Error("BRAND_CLOSED");

      // 최고관리자는 비밀번호 외에 Google OTP(TOTP) 6자리까지 맞아야 로그인된다.
      // 미등록 계정은 /api/auth/otp-status 가 발급한 QR 의 임시 시크릿으로 첫 코드를 검증해 등록을 완료한다.
      if (user.role === "SUPER_ADMIN") {
        const otp = String(credentials.otp || "").replace(/\D/g, "");
        if (!otp) return null;
        const encrypted = resolveTotpSecret(
          user.id,
          (user as any).totpSecret as string | null,
        );
        const check = encrypted
          ? await verifyEnrolledTotp(user.id, encrypted, otp)
          : await completeEnrollment(user.id, otp);
        if (!check.ok) {
          recordLoginFail(lockKeys);
          return null;
        }
      }
      clearLoginFails(lockKeys);

      return {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        // 직접 등록한 사진·소셜 사진을 기본 캐릭터보다 우선한다.
        image: preferredProfileImage(null, user.avatar, (user as any).image),
        sellerSlug: user.sellerProfile?.slug || null,
        brandId: user.brandProfile?.id || null,
        middleAdminId: user.middleAdminProfile?.id || null,
        mustResetPassword: user.mustResetPassword,
        mfaVerified: user.role === "SUPER_ADMIN",
      } as any;
    },
  }),
  // 최고관리자 "임시 로그인" 전용 provider — 서명 토큰(/api/admin/impersonate 발급)만 검증.
  Credentials({
    id: "impersonate",
    name: "impersonate",
    credentials: { token: { label: "Token", type: "text" } },
    async authorize(credentials) {
      const token = credentials?.token as string | undefined;
      if (!token) return null;
      const grant = verifyImpersonationToken(token);
      if (!grant) return null;
      const admin = (await auth())?.user;
      if (admin?.role !== "SUPER_ADMIN" || admin.id !== grant.adminId) return null;

      const user = await prisma.user.findUnique({
        where: { id: grant.userId },
        include: {
          sellerProfile: { select: { slug: true } },
          brandProfile: { select: { id: true } },
          middleAdminProfile: { select: { id: true } },
        },
      });
      if (!user?.isActive || user.role === "SUPER_ADMIN") return null;

      return {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        image: preferredProfileImage(null, user.avatar, (user as any).image),
        sellerSlug: user.sellerProfile?.slug || null,
        brandId: user.brandProfile?.id || null,
        middleAdminId: user.middleAdminProfile?.id || null,
      } as any;
    },
  }),
  // 2026-12-08 K 라이브 박스: 파트너·에이전시 채널 방송실 들어가기/돌아오기 — /api/live-channel/enter·exit 가 발급한 서명 토큰만
  Credentials({
    id: "channel",
    name: "channel",
    credentials: { token: { label: "Token", type: "text" } },
    async authorize(credentials) {
      const token = credentials?.token as string | undefined;
      if (!token) return null;
      const v = verifyChannelToken(token);
      if (!v) return null;
      const user = await prisma.user.findUnique({
        where: { id: v.userId },
        include: {
          sellerProfile: { select: { id: true, slug: true } },
          brandProfile: { select: { id: true } },
          middleAdminProfile: { select: { id: true } },
        },
      });
      if (!user || !user.isActive || user.role === "SUPER_ADMIN") return null;
      // 방송실 번호(1 = 채널 스튜디오) — 화면·API 잠금에 쓴다(2026-12-08 2차)
      let channelSlotNo: number | null = null;
      if (v.back) {
        const { slotOf } = await import("@/lib/liveChannel");
        channelSlotNo = (await slotOf(user.sellerProfile?.id))?.slotNo ?? null;
        if (!channelSlotNo) return null; // 방송실이 아닌 계정으로는 채널 세션을 만들지 않는다
      }
      return {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        image: preferredProfileImage(null, user.avatar, (user as any).image),
        sellerSlug: user.sellerProfile?.slug || null,
        brandId: user.brandProfile?.id || null,
        middleAdminId: user.middleAdminProfile?.id || null,
        mfaVerified: false,
        channelBack: v.back,
        channelSlotNo,
      } as any;
    },
  }),
  // 로그인 화면 '테스트 계정' 버튼 전용 provider (2026-11-22 회의 결정)
  // test_accounts 표에 등록된 계정만, 최고관리자가 켜 둔 경우에만 로그인된다. 최고관리자 계정은 절대 허용하지 않는다.
  Credentials({
    id: "test-login",
    name: "test-login",
    credentials: {
      userId: { label: "User", type: "text" },
      scope: { label: "Account scope", type: "text" },
    },
    async authorize(credentials) {
      const userId = String(credentials?.userId || "");
      const { demoAccounts, demoId, localTestMode } = await import("@/lib/klivebox/accounts");
      if (!localTestMode() || !userId) return null;
      const demo = demoAccounts.find(a => demoId(a.key) === userId);
      const { canTestLogin } = await import("@/lib/testLogin");
      if (!(await canTestLogin(userId))) return null;
      const user = await prisma.user.findUnique({
        where: { id: userId },
        include: {
          sellerProfile: { select: { slug: true } },
          brandProfile: { select: { id: true } },
          middleAdminProfile: { select: { id: true } },
        },
      });
      if (!user?.isActive || (demo && (user.role !== demo.role || user.email !== demo.key + "@klivebox.test"))) return null;
      if (user.role === "SUPER_ADMIN" && demo?.key !== "admin") return null;
      if (user.role === "BRAND_ADMIN" && !BRAND_ACCOUNTS_ENABLED) return null;
      await checkLoginScope(user, credentials.scope);
      return {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        image: preferredProfileImage(null, user.avatar, (user as any).image),
        sellerSlug: user.sellerProfile?.slug || null,
        brandId: user.brandProfile?.id || null,
        middleAdminId: user.middleAdminProfile?.id || null,
        mfaVerified: demo?.key === "admin",
      } as any;
    },
  }),
];

// User.email 은 schema 상 @unique 필수. 비즈니스 앱 미인증 카카오/네이버 앱은 이메일이
// "선택 동의" 라 미동의 시 응답에 이메일이 빠진다. 이때 가입 자체가 막히지 않도록
// provider 별로 placeholder 이메일(예: kakao_<id>@no-email.local) 을 주입한다.
// 실제 이메일이 필요한 기능(주문 영수증 등) 은 별도 UI 에서 사용자에게 채우도록 유도.

function placeholderEmail(provider: string, id: string | number) {
  return `${provider}_${id}@no-email.local`;
}

// ── 소셜 프로필 부가정보(성별/생일/휴대전화/주소) 정규화 ──────────────────────
// User 컬럼 규약: gender "male"|"female", birthday "YYYY-MM-DD", phone 숫자만("01012345678").
// 모든 항목이 provider 에서 "선택 동의" 라 사용자가 거부하면 응답에서 빠진다.
// 이때 undefined 를 반환해야 PrismaAdapter 의 stripUndefined 가 걸러내어 컬럼을 건드리지 않는다.

type SocialExtras = {
  gender?: string;
  birthday?: string;
  phone?: string;
  zipCode?: string;
  address1?: string;
  address2?: string;
};

// 카카오는 E.164("+82 10-1234-5678"), 네이버는 국내형("010-1234-5678") 으로 준다.
function normalizeKoreanPhone(raw: unknown): string | undefined {
  if (typeof raw !== "string" || !raw.trim()) return undefined;
  const digits = raw.replace(/[^0-9]/g, "");
  // +82 국가번호는 선행 0 으로 치환 (821012345678 → 01012345678)
  const local = raw.trim().startsWith("+82") ? `0${digits.slice(2)}` : digits;
  return local || undefined;
}

// 연도까지 동의받지 못하면 YYYY-MM-DD 를 만들 수 없어 저장하지 않는다.
function toBirthday(
  year: unknown,
  month: unknown,
  day: unknown,
): string | undefined {
  const y = String(year ?? "");
  const m = String(month ?? "").padStart(2, "0");
  const d = String(day ?? "").padStart(2, "0");
  if (!/^\d{4}$/.test(y) || !/^\d{2}$/.test(m) || !/^\d{2}$/.test(d))
    return undefined;
  return `${y}-${m}-${d}`;
}

// 네이버: gender "M"/"F"/"U", birthday "MM-DD", birthyear "1990", mobile "010-1234-5678"
// (네이버는 배송지 주소를 제공하지 않는다)
function naverExtras(r: any): SocialExtras {
  const [month, day] = String(r?.birthday ?? "").split("-");
  return {
    gender:
      r?.gender === "M" ? "male" : r?.gender === "F" ? "female" : undefined,
    birthday: toBirthday(r?.birthyear, month, day),
    phone: normalizeKoreanPhone(r?.mobile),
  };
}

// 카카오 배송지: /v2/user/me 응답에는 없고 별도 API 로만 조회된다.
// shipping_addresses 는 배열이고 기본 배송지(is_default) 가 없을 수도 있다.
// 우편번호는 신주소 zone_number(5자리) 우선, 없으면 구주소 zip_code(6자리).
// 도로명 주소가 없으면 주소로서 의미가 없으므로 세 컬럼 모두 채우지 않는다.
function kakaoAddress(
  listRaw: unknown,
): Pick<SocialExtras, "zipCode" | "address1" | "address2"> {
  const list: any[] = Array.isArray(listRaw) ? listRaw : [];
  const addr = list.find((a) => a?.is_default) ?? list[0];
  const address1 = addr?.base_address?.trim();
  if (!address1) return {};
  return {
    zipCode: addr.zone_number?.trim() || addr.zip_code?.trim() || undefined,
    address1,
    address2: addr.detail_address?.trim() || undefined,
  };
}

// 배송지 조회 실패(미동의/scope 미승인/네트워크)는 로그인 자체를 막지 않는다.
async function fetchKakaoShippingAddress(
  accessToken?: string,
): Promise<Pick<SocialExtras, "zipCode" | "address1" | "address2">> {
  if (!accessToken) return {};
  try {
    const res = await fetch("https://kapi.kakao.com/v1/user/shipping_address", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      console.error(
        "[kakao] shipping_address API",
        res.status,
        await res.text().catch(() => ""),
      );
      return {};
    }
    const data: any = await res.json();
    return kakaoAddress(data?.shipping_addresses);
  } catch (e) {
    console.error("[kakao] shipping_address API error", e);
    return {};
  }
}

// 카카오: gender "male"/"female"(앱 규약과 동일), birthday "MMDD", birthyear "1990",
// phone_number "+82 10-1234-5678". 미동의 항목은 *_needs_agreement=true 이고 값이 빠진다.
function kakaoExtras(acc: any): SocialExtras {
  const bd = String(acc?.birthday ?? "");
  return {
    gender:
      acc?.gender === "male" || acc?.gender === "female"
        ? acc.gender
        : undefined,
    birthday: toBirthday(acc?.birthyear, bd.slice(0, 2), bd.slice(2, 4)),
    phone: normalizeKoreanPhone(acc?.phone_number),
  };
}

// 인가 요청에 scope 를 명시해야 "이미 연결된" 사용자에게도 미동의 항목의 추가 동의
// 화면이 뜬다 (동의 항목을 콘솔에 나중에 추가한 경우 이 방법뿐).
// ⚠️ 콘솔 동의 항목에 없는 scope 를 요청하면 KOE205 로 로그인 전체가 실패한다 —
// 아래 목록은 카카오 개발자센터 동의 항목 설정과 반드시 일치해야 한다.
// 2026-07-21 비즈 앱 전환 + 전화번호·배송지(선택동의) 활성화 → phone_number, shipping_address 추가.
// 콘솔에서 성별/생일/출생연도를 추가로 활성화하면
// "gender", "birthday", "birthyear" 를 다시 추가할 것.
const KAKAO_SCOPES = [
  "profile_nickname",
  "profile_image",
  "account_email",
  "phone_number",
  "shipping_address",
].join(",");

if (process.env.KAKAO_CLIENT_ID && process.env.KAKAO_CLIENT_SECRET) {
  providers.push(
    Kakao({
      clientId: process.env.KAKAO_CLIENT_ID,
      clientSecret: process.env.KAKAO_CLIENT_SECRET,
      // params 만 주면 provider 기본 URL 이 placeholder 로 대체되고, 카카오는 issuer 가
      // 없어 discovery 시도 중 Invalid URL 로 로그인이 죽는다 — url 을 반드시 함께 명시.
      authorization: {
        url: "https://kauth.kakao.com/oauth/authorize",
        params: { scope: KAKAO_SCOPES },
      },
      async profile(profile: any, tokens: any) {
        const acc = profile?.kakao_account ?? {};
        const props = profile?.properties ?? {};
        const email =
          (acc.is_email_valid && !acc.email_needs_agreement && acc.email) ||
          placeholderEmail("kakao", profile.id);
        const name = acc.profile?.nickname || props.nickname || "카카오사용자";
        const image =
          acc.profile?.profile_image_url || props.profile_image || null;
        return {
          id: String(profile.id),
          name,
          email,
          image,
          ...kakaoExtras(acc),
          ...(await fetchKakaoShippingAddress(tokens?.access_token)),
        };
      },
    }),
  );
}
if (process.env.NAVER_CLIENT_ID && process.env.NAVER_CLIENT_SECRET) {
  providers.push(
    Naver({
      clientId: process.env.NAVER_CLIENT_ID,
      clientSecret: process.env.NAVER_CLIENT_SECRET,
      profile(profile: any) {
        const r = profile?.response ?? profile;
        const id = r.id ?? profile.id;
        const email = r.email || placeholderEmail("naver", id);
        const name = r.name || r.nickname || "네이버사용자";
        const image = r.profile_image || null;
        // 성별/생일/휴대전화 동의 항목 — PrismaAdapter.createUser 가 User 컬럼에 그대로 저장한다.
        return { id: String(id), name, email, image, ...naverExtras(r) };
      },
    }),
  );
}
// 구글은 id_token / userinfo 응답에 성별·생일·전화번호가 없다 (People API + 민감 scope 필요).
// 민감 scope 는 별도 검수 대상이라 수집하지 않는다 — 부가정보는 카카오/네이버에서만 받는다.
if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
  providers.push(
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      // 구글은 사실상 이메일이 항상 오지만 방어적 fallback 만 추가.
      profile(profile: any) {
        const email = profile.email || placeholderEmail("google", profile.sub);
        return {
          id: profile.sub,
          name: profile.name || "구글사용자",
          email,
          image: profile.picture || null,
        };
      },
    }),
  );
}

// 이미 소셜 가입된 사용자의 빈 프로필 항목을 재로그인 시 보충한다.
// 신규 가입은 profile() → PrismaAdapter.createUser 가 처리하므로 여기 대상이 아니다.
async function backfillSocialProfile(
  existing: any,
  account: any,
  profile: any,
) {
  let extras: SocialExtras;
  if (account.provider === "naver") {
    extras = naverExtras(profile?.response ?? profile);
  } else if (account.provider === "kakao") {
    extras = kakaoExtras(profile?.kakao_account ?? {});
    // 배송지는 별도 API — 채울 여지가 있을 때만 호출해 불필요한 왕복을 피한다.
    if (!existing.address1) {
      Object.assign(
        extras,
        await fetchKakaoShippingAddress(account.access_token),
      );
    }
  } else {
    return; // 구글은 부가정보를 수집하지 않는다.
  }

  const fill: Record<string, string> = {};
  for (const key of ["gender", "birthday", "phone"] as const) {
    const value = extras[key];
    if (!existing[key] && value) fill[key] = value;
  }
  // 주소는 세 컬럼이 한 세트다. address1 이 이미 있으면 우편번호만 갈아끼워
  // 서로 어긋난 주소가 되지 않도록 통째로 건너뛴다.
  if (!existing.address1 && extras.address1) {
    fill.address1 = extras.address1;
    if (extras.zipCode) fill.zipCode = extras.zipCode;
    if (extras.address2) fill.address2 = extras.address2;
  }
  if (!Object.keys(fill).length) return;

  try {
    await prisma.user.update({ where: { id: existing.id }, data: fill });
  } catch (e) {
    console.error(`[signIn] ${account.provider} profile backfill error`, e);
  }
}

export const { handlers, signIn, signOut, auth } = NextAuth({
  adapter: PrismaAdapter(prisma as any) as any,
  session: { strategy: "jwt" },
  trustHost: true,
  cookies: {
    sessionToken: { name: "klivebox.session", options: { httpOnly: true, sameSite: "lax", path: "/" } },
    callbackUrl: { name: "klivebox.callback", options: { httpOnly: true, sameSite: "lax", path: "/" } },
    csrfToken: { name: "klivebox.csrf", options: { httpOnly: true, sameSite: "lax", path: "/" } }
  },
  pages: {
    signIn: "/auth/login",
    error: "/auth/login",
  },
  providers,
  callbacks: {
    /**
     * OAuth signIn 시 이메일 충돌 차단.
     * 기존 일반 가입 사용자(같은 이메일, OAuth Account 없음)와 OAuth 이메일이 같으면
     * 자동 link 하지 않는다. 사용자는 비밀번호로 로그인해야 함.
     */
    async signIn({ user, account, profile }) {
      // 비밀번호·임시 로그인·테스트 계정 로그인(credentials 방식)은 소셜 이메일 충돌 검사 대상이 아니다
      if (!account || account.provider === "credentials" || account.type === "credentials") return true;

      const email = user?.email;
      if (!email) return true;

      // Account 모델은 prisma generate 후 인식 — 빌드 안전 위해 as any
      const existing = await (prisma.user as any).findUnique({
        where: { email },
        include: { accounts: true },
      });
      if (!existing)
        return isReadonlyPreview()
          ? "/auth/login?error=PreviewExistingOnly"
          : true; // 신규 → Adapter 가 User+Account 생성 → events.createUser

      const accounts: Array<{ provider: string; providerAccountId: string }> =
        existing.accounts ?? [];

      const hasSameOAuth = accounts.some(
        (a) =>
          a.provider === account.provider &&
          a.providerAccountId === account.providerAccountId,
      );
      if (hasSameOAuth) {
        if (SELLER_SERVICE_NAME === "K 라이브 박스" && !(await accountMatchesScope(existing, "buyer"))) {
          return "/auth/login?tab=buyer&error=AccountScope";
        }
        // 이미 가입된 사용자는 events.createUser 가 다시 불리지 않는다. 동의 항목을 나중에
        // 추가했거나 최초 가입 때 거부했다가 재동의한 경우를 위해 "비어 있는 값만" 보충한다.
        // (사용자가 마이페이지에서 직접 고친 값은 덮어쓰지 않는다.)
        if (!isReadonlyPreview())
          await backfillSocialProfile(existing, account, profile);
        return true;
      }

      const hasOnlyCredentials = accounts.length === 0 && !!existing.password;
      if (hasOnlyCredentials) {
        return "/auth/login?error=EmailExists";
      }

      // 이 이메일이 "실제로 가입된" 로그인 방식을 팝업에서 안내하기 위해 함께 넘긴다.
      const methods: string[] = [];
      if (existing.password) methods.push("credentials");
      for (const a of accounts) methods.push(a.provider);
      const methodParam = methods.length
        ? `&method=${encodeURIComponent(methods.join(","))}`
        : "";
      return `/auth/login?error=OAuthAccountNotLinked${methodParam}`;
    },

    async jwt({ token, user, account, trigger, session }) {
      if (user) {
        token.role = (user as any).role;
        token.groupSeller = token.role === "SELLER" && !!(await prisma.groupStore.findFirst({ where: { seller: { userId: user.id } }, select: { sellerId: true } }));
        token.sellerSlug = (user as any).sellerSlug;
        token.brandId = (user as any).brandId;
        token.middleAdminId = (user as any).middleAdminId;
        token.picture = (user as any).image || null;
        token.mustResetPassword = Boolean((user as any).mustResetPassword);
        token.mfaVerified = Boolean((user as any).mfaVerified);
        token.impersonating = account?.provider === "impersonate";
        // 채널 방송실 세션이면 돌아갈 계정(파트너·에이전시 본인)을 기억한다. 다른 로그인은 지운다
        token.channelBack = (user as any).channelBack ?? null;
        token.channelSlotNo = (user as any).channelSlotNo ?? null;
        // 방금 로그인한 계정은 보관해 둔 상태 값을 지우고 다음 요청에서 DB 를 새로 읽는다(lib/sessionGuard.ts)
        if (user.id) forgetAccountState(user.id);
      }
      // 2026-12-03: 정지·삭제된 계정은 이미 로그인돼 있어도 로그아웃시키고, DB 에서 역할이 바뀌었으면 반영한다.
      //   60초마다 한 번만 DB 를 확인하고(lib/sessionGuard.ts), 확인이 실패하면 로그인 상태를 그대로 둔다.
      if (!user && token.sub) {
        const state = await accountState(token.sub);
        if (state === "gone" || (token.impersonating && state?.role === "SUPER_ADMIN")) return null;
        if (state && token.role && state.role !== token.role) {
          token.role = state.role as typeof token.role;
          token.sellerSlug = state.sellerSlug;
          token.brandId = state.brandId;
          token.middleAdminId = state.middleAdminId;
        }
      }
      // 강제 재설정 완료 시 클라이언트 update({ mustResetPassword: false }) 로 토큰 갱신
      if (
        trigger === "update" &&
        typeof (session as any)?.mustResetPassword === "boolean"
      ) {
        // 2026-11-26: 화면이 보낸 값을 그대로 믿지 않고 DB 값으로 다시 확인한다
        const fresh = token.sub
          ? await prisma.user
              .findUnique({ where: { id: token.sub }, select: { mustResetPassword: true } })
              .catch(() => null)
          : null;
        token.mustResetPassword = fresh ? Boolean(fresh.mustResetPassword) : Boolean(token.mustResetPassword);
      }
      // 가입 승인 후 '승인 확인' — 클라이언트 update({ refreshRole: true }) 로 DB 의 현재 역할을 다시 읽는다(본인 계정만)
      const refreshRole = trigger === "update" && (session as any)?.refreshRole === true;
      if ((refreshRole || !token.role) && token.sub) {
        const u = await prisma.user.findUnique({
          where: { id: token.sub },
          include: {
            sellerProfile: { select: { slug: true } },
            brandProfile: { select: { id: true } },
            middleAdminProfile: { select: { id: true } },
          },
        });
        if (u) {
          if (token.impersonating && u.role === "SUPER_ADMIN") return null;
          token.role = u.role;
          token.sellerSlug = u.sellerProfile?.slug || null;
          token.brandId = u.brandProfile?.id || null;
          token.middleAdminId = u.middleAdminProfile?.id || null;
          token.picture = preferredProfileImage(null, u.avatar, (u as any).image);
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.sub!;
        session.user.image = (token.picture as string) || null;
        session.user.role = token.role === "SELLER" && token.groupSeller ? "GROUP_SELLER" : token.role as typeof session.user.role;
        session.user.sellerSlug = token.sellerSlug as string | null;
        session.user.brandId = token.brandId as string | null;
        session.user.middleAdminId = token.middleAdminId as string | null;
        session.user.mustResetPassword = Boolean(token.mustResetPassword);
        session.user.impersonating = Boolean(token.impersonating);
        session.user.channelBack = (token.channelBack as string | null | undefined) ?? null;
        session.user.channelSlotNo = (token.channelSlotNo as number | null | undefined) ?? null;
        // OTP 도입 이전에 발급된 최고관리자 세션(mfaVerified 없음)은 관리자 권한을 내리고
        // 재로그인(OTP 인증)을 요구한다. 모든 admin API 가 role 로 검사하므로 여기서 한 번에 차단된다.
        const mfaRequired = token.role === "SUPER_ADMIN" && !token.mfaVerified;
        session.user.mfaRequired = mfaRequired;
        if (mfaRequired) session.user.role = "BUYER";
      }
      return session;
    },
  },
  events: {
    /**
     * 로그인 성공 직후(신규·기존 모두). 카카오·네이버가 이번 로그인에서 알려 준 휴대폰 번호를
     * 별도 표에 기록한다 — 폐쇄몰은 이 번호만 문자 인증 없이 믿는다(마이페이지에서 고친 번호는 해당 없음).
     */
    async signIn({ user, account, profile }) {
      if (!user?.id || !account || isReadonlyPreview()) return;
      if (account.provider !== "kakao" && account.provider !== "naver") return;
      const p = profile as any;
      const extras =
        account.provider === "naver"
          ? naverExtras(p?.response ?? p)
          : kakaoExtras(p?.kakao_account ?? {});
      await recordSocialPhone(user.id, account.provider, extras.phone);
    },
    /**
     * OAuth 신규 가입 시 호출. Credentials 가입은 호출 안 됨 — register API 에서 직접 처리.
     * 처리:
     *  1) 소셜 프로필 사진이 없는 구매자에게 랜덤 구매자 캐릭터 배정
     *  2) 쿠키 klb_ref 에서 셀러 slug 추출
     *  3) linkReferralForNewBuyer 로 BuyerProfile 생성 + 추천인 매핑 + totalFans 재집계
     *  4) OAuth 가입자는 BUYER 역할 (schema default 유지)
     */
    async createUser({ user }) {
      if (!user?.id) return;

      // 소셜 로그인으로 생성된 구매자에게 프로필 사진이 없으면 랜덤 구매자 캐릭터 자동 배정.
      // PrismaAdapter 가 OAuth profile.image 를 User.image 에 저장하므로 null 이면 사진 미제공.
      if (!user.image) {
        try {
          await prisma.user.update({
            where: { id: user.id },
            data: { avatar: randomAvatar() },
          });
        } catch (e) {
          console.error("[createUser] buyer avatar assign error", e);
        }
      }

      // PrismaAdapter 는 image 필드만 채워주므로, 기존 UI 컬럼에는 영향 없음.
      try {
        const cookieStore = await cookies();
        const refCookie = cookieStore.get(SELLER_REF_COOKIE)?.value;
        const sellerSlug =
          refCookie && isValidSellerSlug(refCookie) ? refCookie : null;
        await linkReferralForNewBuyer(prisma, {
          userId: user.id,
          sellerRef: sellerSlug,
          referralCode: null,
        });
      } catch (e) {
        console.error("[createUser] referral link error", e);
      }
    },
  },
});
