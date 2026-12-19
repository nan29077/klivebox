import { prisma } from "@/lib/prisma";
import { withdrawnSellerApplication } from "@/lib/buyerWithdrawal";
import { formatMoNumber, moRepresentative } from "@/lib/moTemplate";
import { getPlatformFees, getSellerSettlementSummary } from "@/lib/settlement";
import { channelSlotIds } from "@/lib/liveChannel";

/**
 * 관리자 화면(/admin/sellers, /admin/users 셀러 탭)에서 공용으로 쓰는 셀러 목록.
 * 두 화면이 같은 AdminSellersClient 를 렌더하므로 데이터도 한 곳에서 만든다.
 *
 * 정산 숫자는 셀러 본인이 보는 정산·출금 화면과 반드시 같아야 한다. 그래서 따로 계산하지 않고
 * 같은 함수(getSellerSettlementSummary)를 셀러별로 호출한다. 예전에는 여기서 카드 주문서만
 * 따로 집계해 상품 주문(Order, 라이브 주문)이 빠져 있었고(2026-09-13 e5b42f4 에서 "실서비스
 * 미사용"으로 Order 집계를 제거했으나 실제로는 수백 건이 정산 대상), 관리자 수기 조정도
 * 따로 더해 셀러 화면과 숫자가 달랐다. 셀러 수가 적어(수십 명) 셀러별 호출 비용은 문제없다.
 */
export async function getAdminSellers() {
  // 2026-12-08 K 라이브 박스: 파트너·에이전시 채널 방송실(숨은 셀러 프로필)은 셀러 목록에 넣지 않는다
  const slotIds = await channelSlotIds().catch(() => [] as string[]);
  const sellers = await (prisma as any).sellerProfile.findMany({
    where: { isApproved: true, NOT: withdrawnSellerApplication, ...(slotIds.length ? { id: { notIn: slotIds } } : {}) },
    include: {
      groupStore: { select: { sellerId: true } },
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          avatar: true,
          phone: true,
          createdAt: true,
          mentorId: true,
          mentor: { select: { id: true, name: true } },
        },
      },
      _count: { select: { shopProducts: true, fans: true, orders: true, followers: true } },
      middleAdmin: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  // ── 셀러별 정산 요약 — 셀러 정산 화면과 동일 함수 ───────────────────────────
  type Summary = {
    withdrawable: number; // 실제 출금 신청 가능 금액 (지급완료·진행 중 출금, 수기 조정 반영)
    scheduled: number; // 정산일 미도래 금액
    cancelPending: number; // 결제취소 진행 중 금액 (승인되면 사라진다)
    deficit: number; // 이미 출금한 주문의 취소로 생긴 초과 지급분 — 다음 정산 확정액에서 차감
    accountDepositTotal: number;
    accountDepositCount: number;
  };
  const summaryMap = new Map<string, Summary>(); // SellerProfile.id 기준
  const fees = await getPlatformFees();
  await Promise.all(
    (sellers as any[]).map(async (s) => {
      try {
        const sum = await getSellerSettlementSummary(s.id, fees);
        summaryMap.set(s.id, {
          withdrawable: sum.withdrawableAmount,
          scheduled: sum.scheduledTotal,
          cancelPending: sum.cancelPendingTotal,
          deficit: sum.carryOverDeficit,
          accountDepositTotal: sum.accountDepositTotal,
          accountDepositCount: sum.accountDepositCount,
        });
      } catch (e) {
        // 한 셀러의 집계 실패가 목록 전체를 막지 않게 한다. 숫자는 0으로 두되 로그는 남긴다.
        console.error("[adminSellers] 정산 요약 실패:", s.id, (e as Error)?.message ?? String(e));
      }
    }),
  );
  const EMPTY: Summary = {
    withdrawable: 0, scheduled: 0, cancelPending: 0, deficit: 0, accountDepositTotal: 0, accountDepositCount: 0,
  };

  return sellers.map((s: any) => {
    const sum = summaryMap.get(s.id) ?? EMPTY;
    const moCode: string | null = s.moCode ?? null;
    // 1588 대표번호 + 셀러 고유번호 4자리 (예전 050 개별번호는 더 이상 쓰지 않는다)
    const rep = moRepresentative();
    const moNumber = formatMoNumber(rep, moCode) || null;
    return {
      id: s.id,
      // 배정 창에 고정으로 보여줄 앞번호 (1588-1234)
      moRepDisplay: `${rep.slice(0, 4)}-${rep.slice(4)}`,
      userId: s.user.id,
      groupSeller: !!s.groupStore,
      shopName: s.shopName,
      shopLogo: s.shopLogo,
      userName: s.user.name || "",
      userEmail: s.user.email || "",
      userPhone: s.user.phone || null,
      userImage: s.user.avatar,
      userCreatedAt: s.user.createdAt.toISOString(),
      isApproved: s.isApproved,
      isRecommended: s.isRecommended,
      selfStreamEnabled: Boolean(s.selfStreamEnabled),
      totalFans: s.totalFans,
      followersCount: s._count.followers,
      shopProductsCount: s._count.shopProducts,
      fanCount: s._count.fans,
      ordersCount: s._count.orders,
      commissionRate: s.commissionRate != null ? Number(s.commissionRate) : null,
      middleAdminId: s.middleAdmin?.id || null,
      middleAdminName: s.middleAdmin?.name || null,
      middleAdminMarginRate: Number(s.middleAdminMarginRate ?? 0),
      mentorId: s.user.mentorId || null,
      mentorName: s.user.mentor?.name || null,
      createdAt: s.createdAt.toISOString(),
      moCode,
      moNumber,
      moEnabled: s.moEnabled ?? false,
      // 셀러 정산 화면의 "출금 가능 금액"과 같은 값 (수기 조정 포함, 지급완료·진행 중 출금 차감)
      settlementAvailable: sum.withdrawable,
      settlementScheduled: sum.scheduled,
      settlementCancelPending: sum.cancelPending,
      settlementDeficit: sum.deficit,
      // 계좌이체 주문서 — 셀러가 자기 계좌로 직접 받은 돈. 정산 금액과 무관한 참고값이다.
      accountDepositTotal: sum.accountDepositTotal,
      accountDepositCount: sum.accountDepositCount,
    };
  });
}
