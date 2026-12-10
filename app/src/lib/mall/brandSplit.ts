// K 브랜드몰 배분(2026-11-30): 주문 당시 카드 결제 수수료율·본사 수수료율·소속 파트너 수수료율을 주문에 남긴다.
// 배분 기준 = 판매금액 − 카드 결제 수수료. 이후 설정이 바뀌어도 이미 받은 주문은 남긴 값으로 계산한다.
import { DEFAULT_CARD_RATE, DEFAULT_PARTNER_MALL_RATE, IZBEAU_MALL_DEFAULT_RATE, SPLIT_KEYS, mallCardAmounts, pct, type RewardPayer } from "@/lib/cardFee";
import { MALL_SALES, testOrderIds } from "@/lib/agency";

type AnyDb = any;

export async function readSplitSettings(db: AnyDb) {
  const rows: { key: string; value: string }[] = await db.setting.findMany({ where: { key: { in: Object.values(SPLIT_KEYS) } } }).catch(() => []);
  const m = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    cardRate: pct(m[SPLIT_KEYS.cardRate]) ?? DEFAULT_CARD_RATE,
    izbeauRate: pct(m[SPLIT_KEYS.izbeauMallRate]) ?? IZBEAU_MALL_DEFAULT_RATE,
    partnerMallRate: pct(m[SPLIT_KEYS.partnerMallRate]) ?? DEFAULT_PARTNER_MALL_RATE,
    rewardPayer: (m[SPLIT_KEYS.rewardPayer] === "SELLERDA" ? "SELLERDA" : "IZBEAU") as RewardPayer,
  };
}

/** 셀러의 소속 파트너(승인·사용 중) — 테스트 계정이면 없음 */
export async function sellerPartnerOf(db: AnyDb, sellerId: string, defaultRate: number) {
  const seller = await db.sellerProfile.findUnique({ where: { id: sellerId }, select: { userId: true, middleAdminId: true } });
  if (!seller?.middleAdminId) return null;
  if (await db.testAccount.findUnique({ where: { userId: seller.userId }, select: { userId: true } }).catch(() => null)) return null;
  const mp = await db.middleAdminProfile.findUnique({ where: { id: seller.middleAdminId }, select: { userId: true, isActive: true, isApproved: true } });
  if (!mp || !mp.isActive || !mp.isApproved) return null;
  if (await db.testAccount.findUnique({ where: { userId: mp.userId }, select: { userId: true } }).catch(() => null)) return null;
  const info = await db.sellerdaPartnerInfo.findUnique({ where: { middleAdminId: seller.middleAdminId }, select: { mallRate: true } }).catch(() => null);
  const rate = info?.mallRate == null ? defaultRate : Number(info.mallRate);
  return rate > 0 ? { userId: mp.userId as string, rate } : null;
}

/** placeOrder 에서 주문에 남길 값 */
export async function brandSplitSnapshot(db: AnyDb, opts: { sellerId: string | null; sellerEntry: boolean }) {
  const s = await readSplitSettings(db);
  const partner = opts.sellerEntry && opts.sellerId ? await sellerPartnerOf(db, opts.sellerId, s.partnerMallRate) : null;
  return {
    cardRateSnap: s.cardRate,
    izbeauRateSnap: s.izbeauRate,
    partnerUserIdSnap: partner?.userId ?? null,
    partnerRateSnap: partner ? partner.rate : null,
    rewardPayerSnap: s.rewardPayer,
  };
}

// ── K 브랜드몰 돈 나누기 합계(관리자 수익·수수료 화면 공용) ──
export type BrandMallSplit = {
  orderCount: number;
  sales: number; // 판매금액(상품) 합계
  shipping: number; // 배송비 합계
  cardFee: number; // 카드 결제 수수료(상품 + 배송비)
  cardFeeItem: number; // 그중 상품분
  netBase: number; // 배분 기준 = 판매금액 − 상품분 카드 수수료
  izbeauFee: number; // 본사 → K 라이브 박스 수수료(배분 기준 × %)
  reward: number; // 셀러 적립금·크루 포인트(취소분 제외)
  rewardBySellerda: number; // 그중 K 라이브 박스가 내는 몫(설정이 K 라이브 박스일 때)
  agencyFee: number; // 에이전시 수수료(본사 부담)
  partnerFee: number; // 파트너 K 브랜드몰 수수료(본사 부담)
  partnerAgencyFee: number; // 2026-12-04 그중 파트너 소속 에이전시에 떼어 준 몫(파트너 수수료에서 뺀 금액 — partnerFee 에는 빠져 있다)
  sellerdaRevenue: number; // K 라이브 박스 수익 = 본사 수수료 − K 라이브 박스가 낸 적립금
  izbeauSettle: number; // 본사 정산 = 배분 기준 − 본사 수수료 − 본사가 낸 적립금 − 에이전시 − 파트너 − 파트너 소속 에이전시 + (배송비 − 배송비 카드 수수료)
  rateNow: { card: number; izbeau: number; partner: number; rewardPayer: RewardPayer };
};

const nz = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

/** 결제된(취소·반품 아닌) K 브랜드몰 주문의 돈 나누기. 테스트 계정 주문은 뺀다. 옛 주문(카드율 없음)은 판매금액 기준 그대로 */
export async function brandMallSplit(db: AnyDb, paidAt?: object, opts: { fallbackIzbeauRate?: number } = {}): Promise<BrandMallSplit> {
  const s = await readSplitSettings(db);
  const out: BrandMallSplit = { orderCount: 0, sales: 0, shipping: 0, cardFee: 0, cardFeeItem: 0, netBase: 0, izbeauFee: 0, reward: 0, rewardBySellerda: 0, agencyFee: 0, partnerFee: 0, partnerAgencyFee: 0, sellerdaRevenue: 0, izbeauSettle: 0, rateNow: { card: s.cardRate, izbeau: s.izbeauRate, partner: s.partnerMallRate, rewardPayer: s.rewardPayer } };
  const rows: any[] = await db.mallOrder.findMany({
    where: { status: { in: MALL_SALES }, ...(paidAt ? { paidAt } : {}) },
    select: { id: true, entryType: true, itemAmount: true, shippingFee: true, finalAmount: true, agencyRateSnap: true, cardRateSnap: true, izbeauRateSnap: true, rewardPayerSnap: true },
  });
  if (!rows.length) return out;
  const tests = await testOrderIds(db, rows.map((r) => r.id));
  const real = rows.filter((r) => !tests.has(r.id));
  const ids = real.map((r) => r.id);
  const [rw, pr] = ids.length
    ? await Promise.all([
        db.mallReward.groupBy({ by: ["orderId"], where: { orderId: { in: ids }, status: { not: "CANCELLED" } }, _sum: { amount: true } }),
        db.mallPartnerReward ? db.mallPartnerReward.groupBy({ by: ["orderId"], where: { orderId: { in: ids }, status: { not: "CANCELLED" } }, _sum: { amount: true } }).catch(() => []) : [],
      ])
    : [[], []];
  // 2026-12-04 파트너 소속 에이전시 몫(주문 때 파트너 수수료에서 뗀 금액)
  const paRows: any[] = ids.length && db.sellerdaPartnerAgencyOrder
    ? await db.sellerdaPartnerAgencyOrder.findMany({ where: { channel: "MALL", orderId: { in: ids } }, select: { orderId: true, fixedFee: true } }).catch(() => [])
    : [];
  const paBy = new Map<string, number>(paRows.map((x: any) => [x.orderId, nz(x.fixedFee)]));
  const rwBy = new Map<string, number>(rw.map((x: any) => [x.orderId, nz(x._sum?.amount)]));
  const prBy = new Map<string, number>(pr.map((x: any) => [x.orderId, nz(x._sum?.amount)]));
  const izFallback = opts.fallbackIzbeauRate ?? s.izbeauRate;
  for (const r of real) {
    const item = Math.max(0, Math.round(nz(r.itemAmount)));
    const ship = Math.max(0, Math.round(nz(r.shippingFee)));
    const { itemCard, shipCard, base } = mallCardAmounts(r);
    const izRate = r.izbeauRateSnap == null ? izFallback : nz(r.izbeauRateSnap);
    const izFee = Math.round((base * izRate) / 100);
    const reward = Math.round(rwBy.get(r.id) ?? 0);
    const bySellerda = r.rewardPayerSnap === "SELLERDA" ? reward : 0;
    const agency = r.entryType === "SELLER" ? Math.round((base * nz(r.agencyRateSnap)) / 100) : 0;
    const partner = Math.round(prBy.get(r.id) ?? 0);
    const partnerAgency = Math.round(paBy.get(r.id) ?? 0);
    out.orderCount += 1;
    out.sales += item;
    out.shipping += ship;
    out.cardFee += itemCard + shipCard;
    out.cardFeeItem += itemCard;
    out.netBase += base;
    out.izbeauFee += izFee;
    out.reward += reward;
    out.rewardBySellerda += bySellerda;
    out.agencyFee += agency;
    out.partnerFee += partner;
    out.partnerAgencyFee += partnerAgency;
    out.sellerdaRevenue += izFee - bySellerda;
    out.izbeauSettle += base - izFee - (reward - bySellerda) - agency - partner - partnerAgency + (ship - shipCard);
  }
  return out;
}
