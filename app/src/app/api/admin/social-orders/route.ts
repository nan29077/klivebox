import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ORDER_TYPE, SHIPPING_STATUS_AWAITING, normalizeOrderType } from "@/lib/shopOrderForm";
import { accountDepositToday, summarizeAccountDeposits } from "@/lib/shopOrderSettlement";
import { formatPhone } from "@/lib/moTemplate";
import { backfillSocialOrderQuotaMon, socialOrderInstallmentMonths } from "@/lib/socialOrderInstallment";
import { parseQuickProductItems } from "@/lib/quickProduct";

export const dynamic = "force-dynamic";

/** 카드 목록용 상품 한 줄 요약 — 간편 상품(옵션 포함) 또는 구매자가 적은 상품명 */
function itemLines(r: { quickProductItems?: string | null; productNameText?: string | null; quantity?: number | null }) {
  const quick = parseQuickProductItems(r.quickProductItems);
  if (quick.length > 0) {
    return quick.map((it) => ({
      name: it.name,
      quantity: it.quantity,
      option: (it.selectedOptions ?? []).map((o) => o.label).filter(Boolean).join(" / ") || null,
    }));
  }
  const text = (r.productNameText || "").trim();
  return text ? [{ name: text, quantity: r.quantity ?? null, option: null }] : [];
}

// GET: 관리자용 주문서 목록
//   ?type=CARD    카드 결제 주문서 (취소 승인·반려 관리 대상)
//   ?type=ACCOUNT 계좌 입금 주문서 (조회 전용 — 실제 결제 연동이 없음)
export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }
  if ((session.user as any).role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "관리자만 접근할 수 있습니다." }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const type = normalizeOrderType(searchParams.get("type"));
  const q = (searchParams.get("q") || "").trim();
  const onlyPending = searchParams.get("pending") === "1";
  // 관리자가 처리해야 할 취소 건 — 전체취소 요청 또는 부분취소 요청(처리 중 포함)
  const PENDING_CANCEL_WHERE = {
    OR: [
      { cancelStatus: "REQUESTED" },
      { partialCancelRequests: { some: { status: { in: ["REQUESTED", "PROCESSING"] } } } },
    ],
  };
  const paymentStatusFilter = searchParams.get("paymentStatus") || "";
  const shippingStatusFilter = searchParams.get("shippingStatus") || "";
  const partialCancelFilter = searchParams.get("partialCancel") || "";
  const cancelFilter = searchParams.get("cancelFilter") || "";
  // 셀러별 보기 — sellerId: 특정 셀러만 / sort=seller: 셀러(샵 이름 가나다순)별로 묶어서 정렬
  const sellerIdFilter = (searchParams.get("sellerId") || "").trim();
  // 대시보드 '최근 주문'에서 고른 주문서 1건만 (id 지정)
  const idFilter = (searchParams.get("id") || "").trim().slice(0, 64);
  const sortBySeller = searchParams.get("sort") === "seller";

  // 페이지네이션 — 예전에는 take: 500 으로 잘라 501번째부터는 조회할 방법이 아예 없었다.
  const pageParam = parseInt(searchParams.get("page") || "1", 10);
  const limitParam = parseInt(searchParams.get("limit") || "50", 10);
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 200) : 50;
  const page = Number.isFinite(pageParam) ? Math.max(pageParam, 1) : 1;

  const typeFilter =
    type === ORDER_TYPE.CARD
      ? { orderType: ORDER_TYPE.CARD }
      : { OR: [{ orderType: ORDER_TYPE.ACCOUNT }, { orderType: null }] };

  // ★ 조건은 반드시 AND 배열로 합친다.
  //   typeFilter(계좌 탭)와 검색(q)이 둘 다 OR 키를 쓰므로, 스프레드로 합치면
  //   나중 OR 가 앞의 OR 를 덮어써 타입 필터가 조용히 사라진다(검색 시 카드/계좌 섞임).
  const listWhere: any = {
    AND: [
      typeFilter,
      // 취소 요청만 — 전체취소 요청 + 부분취소 요청(처리 중 포함)을 함께 보여준다.
      ...(onlyPending ? [PENDING_CANCEL_WHERE] : []),
      // ★ '결제 대기' 는 { paymentStatus: "PENDING" } 한 줄로 거르면 안 된다.
      //   화면 배지는 "PAID·REFUNDED·CANCELLED 가 아니면 결제 대기" 로 그리고,
      //   입금확인을 status="CONFIRMED" 로만 남긴 옛 주문서는 PAID 로 바꿔 보여준다.
      //   또 paymentStatus 가 비어 있는(NULL) 행은 NOT/notIn 으로 거르면 통째로 빠진다
      //   (SQL 에서 NULL 비교는 참도 거짓도 아니다). 그래서 NULL 을 따로 넣어 준다.
      //   여기를 단순하게 두면 목록 건수와 화면 배지가 어긋난다.
      ...(paymentStatusFilter === "PENDING"
        ? [
            {
              AND: [
                { OR: [{ status: null }, { NOT: { status: "CONFIRMED" } }] },
                {
                  OR: [
                    { paymentStatus: null },
                    { paymentStatus: { notIn: ["PAID", "REFUNDED", "CANCELLED"] } },
                  ],
                },
              ],
            },
          ]
        : paymentStatusFilter
          ? [{ paymentStatus: paymentStatusFilter }]
          : []),
      ...(shippingStatusFilter ? [{ shippingStatus: shippingStatusFilter }] : []),
      ...(partialCancelFilter === "requesting"
        ? [{ partialCancelRequests: { some: { status: "REQUESTED" } } }]
        : partialCancelFilter === "completed"
        ? [
            { partialCancelRequests: { some: { status: "APPROVED" } } },
            // ★ NULL 함정 — 여기 때문에 '부분취소완료' 가 늘 0건이었다.
            //   주문서는 전체취소를 한 적이 없으면 cancelStatus 가 비어 있다(거의 전부).
            //   { not: "COMPLETED" } 로 쓰면 SQL 이 NULL 을 참도 거짓도 아니라고 봐서
            //   비어 있는 행을 통째로 걸러 낸다 → 결과가 항상 0건.
            //   "전체취소된 건만 빼겠다" 는 뜻이므로 NULL 은 남겨야 한다.
            { OR: [{ cancelStatus: null }, { NOT: { cancelStatus: "COMPLETED" } }] },
          ]
        : []),
      ...(cancelFilter === "requesting"
        ? [{ cancelStatus: "REQUESTED" }]
        : cancelFilter === "completed"
        ? [{ cancelStatus: "COMPLETED" }]
        : []),
      ...(sellerIdFilter ? [{ sellerId: sellerIdFilter }] : []),
      ...(idFilter ? [{ id: idFilter }] : []),
      ...(q
        ? [
            {
              OR: [
                { name: { contains: q } },
                { phone: { contains: q } },
                { title: { contains: q } },
              ],
            },
          ]
        : []),
    ],
  };

  const total = await prisma.socialOrder.count({ where: listWhere });
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);

  // ── 셀러 드롭다운 목록 (이 탭에 주문서가 있는 셀러 전부, 가나다순) ──────────
  //   다른 필터와 무관하게 탭 기준으로만 뽑아, 필터를 바꿔도 목록이 흔들리지 않게 한다.
  const typeGroups = await prisma.socialOrder.groupBy({
    by: ["sellerId"],
    where: typeFilter as any,
    _count: { _all: true },
  });
  const optionSellers = typeGroups.length
    ? await prisma.sellerProfile.findMany({
        where: { id: { in: typeGroups.map((g) => g.sellerId) } },
        select: { id: true, shopName: true, user: { select: { name: true } } },
      })
    : [];
  const optionSellerMap = Object.fromEntries(
    optionSellers.map((s) => [s.id, { shopName: s.shopName || "", sellerName: s.user?.name || "" }]),
  );
  const sellerLabelOf = (id: string) =>
    optionSellerMap[id]?.shopName || optionSellerMap[id]?.sellerName || "(알 수 없음)";
  const byName = (a: string, b: string) => sellerLabelOf(a).localeCompare(sellerLabelOf(b), "ko");
  const sellerOptions = typeGroups
    .map((g) => ({
      sellerId: g.sellerId,
      shopName: optionSellerMap[g.sellerId]?.shopName || "(알 수 없음)",
      sellerName: optionSellerMap[g.sellerId]?.sellerName || "",
      count: g._count._all,
    }))
    .sort((a, b) => byName(a.sellerId, b.sellerId));

  const rowInclude = {
    partialCancelRequests: {
      where: { status: { in: ["REQUESTED", "PROCESSING"] } }, // PROCESSING: 관리자 승인 처리 중(선점)
      take: 1,
      orderBy: { createdAt: "desc" as const },
      select: { id: true, amount: true, reason: true },
    },
  };
  const rowOrderBy: any[] = [
    { cancelStatus: "asc" },
    // paidAt 있는 건(결제완료)을 취소상태 그룹 내 상위에 올린다. nulls last = 미결제 후순위
    { paidAt: { sort: "desc", nulls: "last" } },
    { createdAt: "desc" },
  ];

  // 셀러별 정렬일 때 화면에 그룹 머리글(셀러명 · 전체 N건)을 그리기 위한 현재 필터 기준 건수
  let sellerGroups: { sellerId: string; shopName: string; sellerName: string; count: number }[] = [];
  let rows: any[] = [];

  if (sortBySeller) {
    // ★ SocialOrder 에는 셀러 관계(relation)가 없어 DB 에서 샵 이름으로 바로 정렬할 수 없다.
    //   그래서 ① 현재 필터로 셀러별 건수를 세고 ② 샵 이름 가나다순으로 줄 세운 뒤
    //   ③ 이번 페이지 구간(skip ~ skip+limit)에 걸치는 셀러만 골라 그 셀러 안에서 잘라 온다.
    //   이렇게 해야 페이지를 넘겨도 셀러 묶음 순서가 이어진다.
    const groups = await prisma.socialOrder.groupBy({
      by: ["sellerId"],
      where: listWhere,
      _count: { _all: true },
    });
    const ordered = groups
      .map((g) => ({ sellerId: g.sellerId, count: g._count._all }))
      .sort((a, b) => byName(a.sellerId, b.sellerId));
    sellerGroups = ordered.map((g) => ({
      sellerId: g.sellerId,
      shopName: optionSellerMap[g.sellerId]?.shopName || "(알 수 없음)",
      sellerName: optionSellerMap[g.sellerId]?.sellerName || "",
      count: g.count,
    }));

    const start = (safePage - 1) * limit;
    const end = start + limit;
    let cursor = 0;
    for (const g of ordered) {
      const gStart = cursor;
      const gEnd = cursor + g.count;
      cursor = gEnd;
      if (gEnd <= start) continue;
      if (gStart >= end) break;
      const skipIn = Math.max(0, start - gStart);
      const takeIn = Math.min(gEnd, end) - (gStart + skipIn);
      if (takeIn <= 0) continue;
      const part = await prisma.socialOrder.findMany({
        include: rowInclude,
        where: { AND: [listWhere, { sellerId: g.sellerId }] },
        orderBy: rowOrderBy,
        skip: skipIn,
        take: takeIn,
      });
      rows.push(...part);
    }
  } else {
    rows = await prisma.socialOrder.findMany({
      include: rowInclude,
      where: listWhere,
      orderBy: rowOrderBy,
      skip: (safePage - 1) * limit,
      take: limit,
    });
  }

  // 옛 카드결제 주문서의 할부개월을 결제 로그에서 한 번 채운다 (부분취소 승인 전 안내용)
  await backfillSocialOrderQuotaMon(rows);

  // 셀러 이름을 함께 보여준다
  const sellerIds = [...new Set(rows.map((r) => r.sellerId))];
  const sellers = sellerIds.length
    ? await prisma.sellerProfile.findMany({
        where: { id: { in: sellerIds } },
        select: { id: true, shopName: true, user: { select: { name: true } } },
      })
    : [];
  const sellerMap = Object.fromEntries(
    sellers.map((s) => [s.id, { shopName: s.shopName, sellerName: s.user?.name || "" }]),
  );

  const orders = rows.map((r) => ({
    id: r.id,
    sellerId: r.sellerId,
    title: r.title || "주문건",
    // 무엇을 주문했는지 카드에서 바로 보이도록 상품 요약 (자세한 내역은 상세 API)
    items: itemLines(r),
    orderType: normalizeOrderType(r.orderType),
    sellerName: sellerMap[r.sellerId]?.sellerName || "",
    shopName: sellerMap[r.sellerId]?.shopName || "",
    buyerName: r.name,
    phone: formatPhone(r.phone),
    address: r.address,
    amount: r.amount != null ? Number(r.amount) : null,
    // 청구 총액 안의 내역 — 옛 주문서는 값이 없다(null).
    productAmount: r.productAmount != null ? Number(r.productAmount) : null,
    shippingFee: r.shippingFee != null ? Number(r.shippingFee) : null,
    shippingAdjust: r.shippingAdjust != null ? Number(r.shippingAdjust) : null,
    pgProvider: r.pgProvider || null,
    // 이미 승인된 부분취소 누적액 — 목록에 '결제 얼마 중 얼마 취소' 를 보여 주는 근거.
    // 예전에는 내려주지 않아서, 부분취소가 끝나면 원래 결제금액만 보였다.
    partialCancelledAmount:
      r.partialCancelledAmount != null ? Number(r.partialCancelledAmount) : 0,
    // 과거 주문서 호환 — status="CONFIRMED" 도 입금완료로 본다
    paymentStatus:
      r.paymentStatus === "PAID" || r.status === "CONFIRMED"
        ? "PAID"
        : r.paymentStatus || "PENDING",
    shippingStatus: r.shippingStatus || SHIPPING_STATUS_AWAITING,
    deliveryCourier: r.deliveryCourier ?? null,
    deliveryTracking: r.deliveryTracking ?? null,
    shippedAt: r.shippedAt ? r.shippedAt.toISOString() : null,
    pgTid: r.pgTid,
    // 할부개월 (일시불 0, 모르면 null) — 할부 건은 카드사가 부분취소를 거절할 수 있다고 승인 전에 알린다
    installmentMonths: socialOrderInstallmentMonths(r.pgQuotaMon),
    paidAt: r.paidAt ? r.paidAt.toISOString() : null,
    cancelStatus: r.cancelStatus,
    cancelReason: r.cancelReason,
    cancelRejectReason: r.cancelRejectReason,
    cancelRequestedAt: r.cancelRequestedAt ? r.cancelRequestedAt.toISOString() : null,
    cancelledAt: r.cancelledAt ? r.cancelledAt.toISOString() : null,
    // 품절주문대기 — 재고 마감 상태로 접수만 된 건(재고를 잡고 있지 않다).
    // 예전에는 이 값을 화면에 내려주지 않아, 관리자 화면에서는 일반 미입금 건과
    // 똑같이 '대기' 로만 보여 구분할 수 없었다.
    isWaiting: r.isWaiting === true,
    waitingAt: r.waitingAt ? r.waitingAt.toISOString() : null,
    createdAt: r.createdAt ? r.createdAt.toISOString() : null,
    pendingPartialCancel: r.partialCancelRequests?.[0]
      ? {
          id: r.partialCancelRequests[0].id,
          amount: Number(r.partialCancelRequests[0].amount),
          reason: r.partialCancelRequests[0].reason,
        }
      : null,
  }));

  // ★ 카드 탭 빨간 숫자 — 예전에는 cancelStatus=REQUESTED(전체취소)만 세서
  //   셀러가 부분취소를 요청해도 숫자가 뜨지 않았다. 부분취소 요청도 함께 센다.
  const pendingCount = await prisma.socialOrder.count({
    where: { AND: [{ orderType: ORDER_TYPE.CARD }, PENDING_CANCEL_WHERE] },
  });

  // ── 전체 셀러의 계좌이체 입금 확인 금액 (조회 전용) ──────────────────────
  // ★ 셀러가 자기 계좌로 직접 받은 돈이다. K 라이브 박스를 거치지 않으므로
  //   플랫폼 매출도, 정산 대상도 아니다. 관리자가 규모만 볼 수 있게 집계한다.
  const depositRaw = await prisma.socialOrder.findMany({
    where: {
      OR: [{ orderType: ORDER_TYPE.ACCOUNT }, { orderType: null }],
      paymentStatus: "PAID",
    },
    select: {
      id: true, sellerId: true, orderType: true, amount: true,
      paymentStatus: true, cancelStatus: true, paidAt: true, createdAt: true,
    },
  });
  // Prisma Decimal → 숫자로 맞춘다 (집계 함수는 순수 값만 받는다)
  const depositRows = depositRaw.map((r) => ({
    ...r,
    amount: r.amount != null ? Number(r.amount) : null,
  }));

  const overall = summarizeAccountDeposits(depositRows);
  const overallToday = accountDepositToday(depositRows);

  // 셀러별로 나눠 큰 순서대로
  const bySeller = new Map<string, typeof depositRows>();
  for (const r of depositRows) {
    const list = bySeller.get(r.sellerId) ?? [];
    list.push(r);
    bySeller.set(r.sellerId, list);
  }
  const depositSellerIds = [...bySeller.keys()];
  const depositSellers = depositSellerIds.length
    ? await prisma.sellerProfile.findMany({
        where: { id: { in: depositSellerIds } },
        select: { id: true, shopName: true, user: { select: { name: true } } },
      })
    : [];
  const depositSellerMap = Object.fromEntries(
    depositSellers.map((s) => [s.id, { shopName: s.shopName, sellerName: s.user?.name || "" }]),
  );

  const accountDeposits = {
    total: overall.total,
    count: overall.count,
    today: overallToday,
    sellers: depositSellerIds
      .map((id) => {
        const list = bySeller.get(id) ?? [];
        const sum = summarizeAccountDeposits(list);
        return {
          sellerId: id,
          shopName: depositSellerMap[id]?.shopName || "(알 수 없음)",
          sellerName: depositSellerMap[id]?.sellerName || "",
          total: sum.total,
          count: sum.count,
          today: accountDepositToday(list),
        };
      })
      .filter((s) => s.count > 0)
      .sort((a, b) => b.total - a.total),
  };

  return NextResponse.json({
    orders,
    pendingCount,
    accountDeposits,
    sellerOptions,
    sellerGroups,
    page: safePage,
    limit,
    total,
    totalPages,
  });
}
