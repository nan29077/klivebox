import { transactionWithRetry } from "@/lib/txRetry";
import { writeAdminNotifications } from "@/lib/notifications";
import { findDesign, storeDesigns } from "@/lib/klivebox/storefront";
import { groupCoupon } from "@/lib/klivebox/accounts";
import { withSellerSlug } from "@/lib/sellerSlug";
import { NextResponse, NextRequest } from "next/server";
import { AGENCY_MAIN_TAG, PARTNER_ENABLED } from "@/lib/accountLabels";
import { partnerByCode } from "@/lib/partnerLink";
import { isOccupation, setSellerTag } from "@/lib/agency";
import { resolveAgencyJoinCode } from "@/lib/partnerAgency";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import {
  isValidSellerSlug,
  linkReferralForNewBuyer,
} from "@/lib/referral";
import {
  generateUniqueSellerReferralCode,
  findMentorByReferralCode,
} from "@/lib/mentorReferral";
import { randomAvatar, randomSellerAvatar } from "@/lib/defaults";
import { getRegisterFieldSettings } from "@/lib/settings";
import { notifySignupWelcome } from "@/lib/alimtalkTriggers";
import { signupBlocked, signupSucceeded } from "@/lib/simpleRateLimit";

export async function POST(request: NextRequest) {
  try {
    // 가입 요청 횟수 제한(접속 주소 기준) — 자동 대량 가입 방지 (2026-11-22)
    const limited = signupBlocked(request, "register");
    if (limited) return NextResponse.json({ error: limited }, { status: 429 });
    const {
      name, email, password, role, gender, birthday, phone,
      zipCode, address1, address2,
      sellerRef: sellerRefFromBody, referralCode,
      // 셀러가입 추천인코드 (멘토-멘티 시스템)
      sellerReferralCode: sellerReferralCodeRaw,
      // 2026-11-24 셀러 직업군·에이전시 코드(선택)
      occupation: occupationRaw, groupDesign,
      agencyCode: agencyCodeRaw,
      // 2026-11-26 소속 파트너 코드(선택, K 라이브 박스)
      partnerCode: partnerCodeRaw,
    } = await request.json();
    const initialDesign = findDesign(groupDesign ?? storeDesigns[0].id);
    if (!initialDesign) return NextResponse.json({error:"공동구매 몰 디자인을 확인해 주세요."},{status:400});

    // 셀러 귀속은 URL ?ref= 에서 전달된 body 값만 신뢰한다.
    const sellerRef: string | null =
      typeof sellerRefFromBody === "string" && isValidSellerSlug(sellerRefFromBody)
        ? sellerRefFromBody
        : null;

    // 회원가입 항목 권한 설정(필수/선택/숨김)
    const fieldSettings = await getRegisterFieldSettings();

    const nameTrimmed = typeof name === "string" ? name.trim() : "";
    const emailTrimmed = typeof email === "string" ? email.trim() : "";
    const phoneDigits = typeof phone === "string" ? phone.replace(/[^0-9]/g, "") : "";
    const address1Trimmed = typeof address1 === "string" ? address1.trim() : "";
    if (!nameTrimmed) return NextResponse.json({ error: "이름을 입력해주세요." }, { status: 400 });
    if (!emailTrimmed) return NextResponse.json({ error: "이메일을 입력해주세요." }, { status: 400 });
    if (emailTrimmed.length > 190 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed)) return NextResponse.json({ error: "이메일 형식을 확인해주세요. (예: email@example.com)" }, { status: 400 });
    if (typeof password !== "string" || !password) return NextResponse.json({ error: "비밀번호를 입력해주세요." }, { status: 400 });
    if (password.length < 8) return NextResponse.json({ error: "비밀번호는 8자 이상으로 입력해주세요." }, { status: 400 });
    // 이메일 가입은 휴대전화번호 필수(폐쇄몰 '전화번호 1개당 회원 1명' 확인용) — 관리자 항목 설정과 무관
    if (!phoneDigits) return NextResponse.json({ error: "휴대전화번호를 입력해주세요." }, { status: 400 });
    if (!/^01[016789][0-9]{7,8}$/.test(phoneDigits)) return NextResponse.json({ error: "휴대전화번호를 정확히 입력해주세요. (예: 01012345678)" }, { status: 400 });
    if (fieldSettings.gender === "required" && gender !== "male" && gender !== "female") return NextResponse.json({ error: "성별을 선택해주세요." }, { status: 400 });
    if (fieldSettings.birthday === "required" && (typeof birthday !== "string" || !birthday.trim())) return NextResponse.json({ error: "생년월일을 입력해주세요." }, { status: 400 });
    if (fieldSettings.address === "required" && !address1Trimmed) return NextResponse.json({ error: "주소를 입력해주세요." }, { status: 400 });

    const existing = await prisma.user.findUnique({ where: { email: emailTrimmed } });
    if (existing) return NextResponse.json({ error: "이미 사용 중인 이메일입니다." }, { status: 400 });

    const hashedPassword = await bcrypt.hash(password, 12);
    const userRole = role === "SELLER" ? "SELLER" : "BUYER";

    // 2026-12-04 셀러 본인 가입: 파트너 코드와 에이전시 코드는 함께 넣을 수 없다(둘 중 하나만)
    const hasAgencyCode = typeof agencyCodeRaw === "string" && agencyCodeRaw.trim() !== "";
    const hasPartnerCode = typeof partnerCodeRaw === "string" && partnerCodeRaw.trim() !== "";
    if (AGENCY_MAIN_TAG && PARTNER_ENABLED && userRole === "SELLER" && hasAgencyCode && hasPartnerCode) {
      return NextResponse.json({ error: "파트너 코드와 에이전시 코드는 함께 넣을 수 없어요. 둘 중 하나만 넣어 주세요." }, { status: 400 });
    }

    // 에이전시 코드(선택) — 넣었으면 있는 코드인지 먼저 확인한다(없는 코드면 가입하지 않음)
    let agencyIdForSeller: string | null = null;
    let partnerViaAgency: string | null = null;
    if (AGENCY_MAIN_TAG && userRole === "SELLER" && typeof agencyCodeRaw === "string" && agencyCodeRaw.trim()) {
      // 2026-12-08 에이전시 기본 코드 또는 '파트너별 에이전시 코드'(그 파트너 소속까지 함께)
      const ag = await resolveAgencyJoinCode(prisma, agencyCodeRaw);
      if (!ag) return NextResponse.json({ error: "에이전시 코드를 찾을 수 없어요. 코드를 확인하거나 비워 두세요." }, { status: 400 });
      agencyIdForSeller = ag.agency.id;
      partnerViaAgency = ag.middleAdminId;
    }
    // 2026-12-04 파트너 소속 에이전시 코드면 그 파트너 소속까지 자동으로 붙인다
    const partnerFromAgency: string | null = agencyIdForSeller && PARTNER_ENABLED ? partnerViaAgency : null;

    // 파트너 코드(선택) — 넣었으면 있는 코드인지 먼저 확인한다(없는 코드면 가입하지 않음)
    let partnerMiddleAdminId: string | null = null;
    if (PARTNER_ENABLED && userRole === "SELLER" && typeof partnerCodeRaw === "string" && partnerCodeRaw.trim()) {
      const pt = await partnerByCode(prisma, partnerCodeRaw);
      if (!pt) return NextResponse.json({ error: "파트너 코드를 찾을 수 없어요. 코드를 확인하거나 비워 두세요." }, { status: 400 });
      partnerMiddleAdminId = pt.middleAdminId;
    }
    if (!partnerMiddleAdminId && partnerFromAgency) partnerMiddleAdminId = partnerFromAgency;

    const genderPick = gender === "male" || gender === "female"
      ? gender
      : Math.random() < 0.5 ? "male" : "female";
    const phoneNormalized = typeof phone === "string" && phone.trim() ? phone.replace(/[^0-9]/g, "") : null;
    const birthdayValue = typeof birthday === "string" && birthday.trim() ? birthday.trim() : null;
    const zipCodeValue = typeof zipCode === "string" && zipCode.trim() ? zipCode.trim() : null;
    const address1Value = address1Trimmed || null;
    const address2Value = typeof address2 === "string" && address2.trim() ? address2.trim() : null;

    // 셀러 가입 시 멘토 찾기
    let mentorId: string | null = null;
    let mentorReferralCodeSaved: string | null = null;
    if (userRole === "SELLER" && typeof sellerReferralCodeRaw === "string" && sellerReferralCodeRaw.trim()) {
      const codeInput = sellerReferralCodeRaw.trim().toUpperCase();
      const mentor = await findMentorByReferralCode(prisma, codeInput);
      if (mentor) {
        mentorId = mentor.id;
        mentorReferralCodeSaved = codeInput;
      }
    }

    // 셀러 가입 시 추천인코드 자동 발급
    let newSellerReferralCode: string | undefined;
    if (userRole === "SELLER") {
      newSellerReferralCode = await generateUniqueSellerReferralCode(prisma);
    }

    // 1) User 생성
    const createUser = (slug: string) => transactionWithRetry(prisma, async (tx) => {
      const user = await tx.user.create({
        data: {
          name: nameTrimmed,
          email: emailTrimmed,
          password: hashedPassword,
          role: userRole,
          isActive: true,
          gender: genderPick,
          phone: phoneNormalized,
          birthday: birthdayValue,
          zipCode: zipCodeValue,
          address1: address1Value,
          address2: address2Value,
          avatar: userRole === "SELLER"
            ? randomSellerAvatar()
            : randomAvatar(genderPick),
          // 셀러 추천인코드 필드
          ...(userRole === "SELLER" && {
            sellerReferralCode: newSellerReferralCode,
            referredBySellerCode: mentorReferralCodeSaved,
            mentorId,
            // 파트너 코드로 가입하면 그 파트너 소속(2026-11-26)
            ...(partnerMiddleAdminId ? { managedByMiddleAdminId: partnerMiddleAdminId } : {}),
          }),
          ...(userRole === "SELLER" && {
            sellerProfile: {
              create: {
                slug,
                shopName: `${nameTrimmed}의 샵`,
                isApproved: false,
                ...(occupationRaw === "공동구매 셀러" ? { groupStore: { create: { coupon: groupCoupon(), design: initialDesign.id, banner: initialDesign.initialBanner } } } : {}),
                ...(partnerMiddleAdminId ? { middleAdminId: partnerMiddleAdminId } : {}),
              },
            },
          }),
        },
      });

      if (AGENCY_MAIN_TAG && userRole === "SELLER") {
        await setSellerTag(tx, user.id, {
          occupation: isOccupation(occupationRaw) ? occupationRaw : "라이브 커머스 셀러",
          ...(agencyIdForSeller ? { agencyId: agencyIdForSeller, middleAdminId: partnerViaAgency } : {}),
        });
      }
      if (userRole === "SELLER") await writeAdminNotifications(tx, { type: "system", title: "셀러 가입 신청", message: "새로운 셀러 가입 신청이 도착했습니다.", linkUrl: "/admin/seller-approvals" });
      return user;
    });
    const user = userRole === "SELLER" ? await withSellerSlug(emailTrimmed, createUser) : await createUser("");

    // 2) BUYER 일 때만 구매자 추천인 매핑
    if (userRole === "BUYER") {
      await linkReferralForNewBuyer(prisma, {
        userId: user.id,
        sellerRef,
        referralCode: typeof referralCode === "string" ? referralCode : null,
      });
      // 회원가입 환영 알림톡 — 카카오 승인 조건상 가입 즉시 1회만. 실패해도 가입 흐름에 영향 없음.
      await notifySignupWelcome({ name: nameTrimmed, phone: phoneNormalized, sellerRef }).catch((e) =>
        console.error("[register] 환영 알림톡 오류:", e),
      );
    }

    signupSucceeded(request, "register");
    return NextResponse.json({
      success: true,
      userId: user.id,
      role: userRole,
      message: userRole === "SELLER"
        ? "라이브 셀러 가입이 완료되었습니다. 관리자 승인 후 서비스를 이용할 수 있습니다."
        : "회원가입이 완료되었습니다. 바로 로그인하실 수 있습니다.",
      needsApproval: userRole === "SELLER",
    });
  } catch (error) {
    const dbError = error as { code?: string; meta?: { target?: unknown } };
    if (dbError.code === "P2002" && String(dbError.meta?.target).includes("email"))
      return NextResponse.json({ error: "이미 사용 중인 이메일입니다." }, { status: 400 });
    console.error("Registration error:", error);
    return NextResponse.json({ error: "서버 오류가 발생했습니다" }, { status: 500 });
  }
}
