import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

// GET: 셀러 설정 통합 조회 (브랜드 설정 구조와 동일한 형태로 반환)
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "로그인 필요" }, { status: 401 });
    if (session.user.role !== "SELLER") {
      return NextResponse.json({ error: "권한 없음" }, { status: 403 });
    }

    const seller = await prisma.sellerProfile.findUnique({
      where: { userId: session.user!.id },
      select: {
        shopName: true,
        shopLogo: true,
        shopBanner: true,
        shopDescription: true,
        businessType: true,
        representativeName: true,
        businessRegistrationNo: true,
        telecomSalesLicenseNo: true,
        businessAddress: true,
        businessCategory: true,
        csHours: true,
        instagramUrl: true,
        youtubeUrl: true,
        tiktokUrl: true,
        facebookUrl: true,
        twitterUrl: true,
        isApproved: true,
        // 셀러샵 주문서 — 송장 입력 시 구매자 배송 시작 알림톡 발송 여부
        shippingAlimtalkEnabled: true,
        // 구매자 결제 완료 시 셀러 본인에게 주문 접수 알림톡 발송 여부
        orderPlacedAlimtalkEnabled: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            avatar: true,
            image: true,
            phone: true,
            bankName: true,
            bankAccount: true,
            bankHolder: true,
          },
        },
      },
    });
    if (!seller) return NextResponse.json({ error: "셀러 프로필이 없습니다" }, { status: 404 });

    return NextResponse.json({ seller });
  } catch (error) {
    console.error("Seller settings GET error:", error);
    return NextResponse.json({ error: "조회 실패" }, { status: 500 });
  }
}

// PUT: 셀러 설정 통합 수정
export async function PUT(req: NextRequest) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "로그인 필요" }, { status: 401 });
    if (session.user.role !== "SELLER") {
      return NextResponse.json({ error: "권한 없음" }, { status: 403 });
    }

    const seller = await prisma.sellerProfile.findUnique({
      where: { userId: session.user!.id },
    });
    if (!seller) return NextResponse.json({ error: "셀러 프로필이 없습니다" }, { status: 404 });

    const body = await req.json();
    const {
      shopName, shopDescription, shopLogo, shopBanner,
      businessRegistrationNo, representativeName, businessAddress,
      businessType, businessCategory, telecomSalesLicenseNo,
      csHours,
      instagramUrl, youtubeUrl, tiktokUrl, facebookUrl, twitterUrl,
      userName, userPhone, bankName, bankAccount, bankHolder,
      shippingAlimtalkEnabled, orderPlacedAlimtalkEnabled,
    } = body;
    const normalizedBusinessType = businessType || "non_business";

    // 주문관리 화면의 알림톡 스위치(배송 시작·주문 접수)는 그 값 하나만 보낸다.
    // 셀러명 등 다른 항목을 건드리지 않도록 여기서 바로 저장하고 끝낸다.
    const alimtalkSwitches = {
      ...(typeof shippingAlimtalkEnabled === "boolean" && { shippingAlimtalkEnabled }),
      ...(typeof orderPlacedAlimtalkEnabled === "boolean" && { orderPlacedAlimtalkEnabled }),
    };
    if (shopName === undefined && Object.keys(alimtalkSwitches).length > 0) {
      await prisma.sellerProfile.update({
        where: { id: seller.id },
        data: alimtalkSwitches,
      });
      return NextResponse.json({ success: true, ...alimtalkSwitches });
    }

    if (!shopName) {
      return NextResponse.json({ error: "셀러명은 필수입니다" }, { status: 400 });
    }

    await prisma.sellerProfile.update({
      where: { id: seller.id },
      data: {
        shopName,
        shopDescription: shopDescription || null,
        shopLogo: shopLogo || null,
        shopBanner: shopBanner || null,
        ...(businessRegistrationNo !== undefined && { businessRegistrationNo: businessRegistrationNo || null }),
        ...(representativeName !== undefined && { representativeName: representativeName || null }),
        ...(businessAddress !== undefined && { businessAddress: businessAddress || null }),
        ...(businessType !== undefined && {
          businessType: normalizedBusinessType,
          isBusinessOperator: normalizedBusinessType === "business",
        }),
        ...(businessCategory !== undefined && { businessCategory: businessCategory || null }),
        ...(telecomSalesLicenseNo !== undefined && { telecomSalesLicenseNo: telecomSalesLicenseNo || null }),
        // 고객센터 운영시간 — 구매자 화면 전화 버튼 아래에 그대로 표시
        ...(csHours !== undefined && { csHours: String(csHours).trim() || null }),
        ...(instagramUrl !== undefined && { instagramUrl: instagramUrl || null }),
        ...(youtubeUrl !== undefined && { youtubeUrl: youtubeUrl || null }),
        ...(tiktokUrl !== undefined && { tiktokUrl: tiktokUrl || null }),
        ...(facebookUrl !== undefined && { facebookUrl: facebookUrl || null }),
        ...(twitterUrl !== undefined && { twitterUrl: twitterUrl || null }),
        ...alimtalkSwitches,
      },
    });

    // 계정 정보(이름/전화/정산계좌)는 User 모델에 저장
    await prisma.user.update({
      where: { id: session.user!.id },
      data: {
        ...(userName !== undefined && userName && { name: userName }),
        ...(userPhone !== undefined && { phone: userPhone || null }),
        ...(bankName !== undefined && { bankName: bankName || null }),
        ...(bankAccount !== undefined && { bankAccount: bankAccount || null }),
        ...(bankHolder !== undefined && { bankHolder: bankHolder || null }),
      },
    });

    return NextResponse.json({ success: true });
  } catch (e) {
    console.error("Seller settings PUT error:", e);
    return NextResponse.json({ error: "수정 실패" }, { status: 500 });
  }
}
