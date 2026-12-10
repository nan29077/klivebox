import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { accountTablesReady } from "@/lib/mall/accounts";
import { brandMallSummary, payoutMap } from "@/lib/mall/network";
import { BRAND_LABEL, DISTRIBUTOR_LABEL, MALL_NAME, PARTNER_LABEL } from "@/lib/accountLabels";

export const dynamic = "force-dynamic";

// 바이어(브랜드사) — 폐쇄몰 공급 상품·판매·정산 예정 (2026-11-23)
const won = (v: number) => `${Math.round(v).toLocaleString("ko-KR")}원`;
const PERIODS: Record<string, string> = { all: "전체", month: "이번 달", last: "지난 달" };

export default async function BrandMallPage({ searchParams }: { searchParams: { p?: string } }) {
  const session = await auth();
  if (!session) redirect("/auth/login");
  const u = session.user as { id: string; role: string };
  if (u.role !== "BRAND_ADMIN") redirect("/");
  const p = PERIODS[searchParams.p ?? ""] ? searchParams.p! : "all";
  const now = new Date();
  const range =
    p === "month"
      ? { from: new Date(now.getFullYear(), now.getMonth(), 1) }
      : p === "last"
        ? { from: new Date(now.getFullYear(), now.getMonth() - 1, 1), to: new Date(now.getFullYear(), now.getMonth(), 1) }
        : {};
  const ready = await accountTablesReady();
  const s = ready ? await brandMallSummary(prisma, u.id, range).catch(() => null) : null;
  // 소속·정산 계좌 (2026-11-23)
  const parent = s?.parentUserId ? await prisma.user.findUnique({ where: { id: s.parentUserId }, select: { name: true, role: true } }).catch(() => null) : null;
  const payout = s ? ((await payoutMap(prisma, [u.id]).catch(() => new Map())).get(u.id) ?? null) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">{MALL_NAME} 공급 상품·정산</h1>
          <p className="mt-0.5 text-sm text-gray-600">최고관리자가 {BRAND_LABEL} 계정에 연결한 상품의 판매와 정산 예정 금액이에요.</p>
        </div>
        <Link href="/mall" target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center rounded-xl bg-gray-900 px-4 text-sm font-semibold text-white hover:bg-gray-700">
          {MALL_NAME} 바로가기
        </Link>
      </div>
      {!s ? (
        <p className="rounded-xl border border-gray-200 bg-white p-5 text-sm text-gray-600">아직 준비 중이에요. 잠시 후 다시 확인해 주세요.</p>
      ) : (
        <>
          <div className="flex gap-2" data-testid="brand-period">
            {Object.entries(PERIODS).map(([k, l]) => (
              <Link key={k} href={`/brand/mall?p=${k}`} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${p === k ? "bg-gray-900 text-white" : "border border-gray-300 text-gray-700"}`}>
                {l}
              </Link>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="brand-summary">
            <Card label="정산 기준" value={s.basis === "SALES" ? `매출 기준 (수수료 ${s.brandRate}%)` : "공급가 기준"} />
            <Card label="판매 수량" value={`${s.total.qty.toLocaleString("ko-KR")}개`} />
            <Card label="판매 금액" value={won(s.total.sales)} />
            <Card label="정산 예정 (구매확정분)" value={`${won(s.total.payout)} (${won(s.total.confirmed)})`} />
          </div>
          <div className="grid grid-cols-2 gap-3" data-testid="brand-account">
            <Card label="소속" value={parent && (parent.role === "NODE" || parent.role === "MIDDLE_ADMIN") ? `${parent.role === "NODE" ? DISTRIBUTOR_LABEL : PARTNER_LABEL} · ${parent.name ?? ""}` : "본사 직속"} />
            <Card label="정산 계좌" value={payout ? `${payout.bankName} ${payout.accountMasked}` : "관리자 등록 대기"} />
          </div>
          <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-gray-50 text-left text-xs text-gray-500">
                <tr>
                  <th className="px-3 py-2">상품</th>
                  <th className="px-3 py-2 text-right">정상가</th>
                  <th className="px-3 py-2 text-right">공급가</th>
                  <th className="px-3 py-2 text-right">수량</th>
                  <th className="px-3 py-2 text-right">판매 금액</th>
                  <th className="px-3 py-2 text-right">정산 예정</th>
                </tr>
              </thead>
              <tbody>
                {s.products.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-3 py-6 text-center text-gray-500">연결된 상품이 없어요. 최고관리자에게 상품 연결을 요청해 주세요.</td>
                  </tr>
                )}
                {s.products.map((r: any) => (
                  <tr key={r.id} className="border-t border-gray-100" data-testid="brand-product-row">
                    <td className="px-3 py-2 text-gray-900">
                      <Link href={`/mall/products/${r.id}`} target="_blank" rel="noopener noreferrer" className="hover:underline">
                        {r.name}
                      </Link>
                      {!r.isActive && <span className="ml-1 text-xs text-gray-400">(판매 중지)</span>}
                    </td>
                    <td className="px-3 py-2 text-right">{won(r.listPrice)}</td>
                    <td className="px-3 py-2 text-right">{won(r.supplyPrice)}</td>
                    <td className="px-3 py-2 text-right">{r.qty}</td>
                    <td className="px-3 py-2 text-right">{won(r.sales)}</td>
                    <td className="px-3 py-2 text-right font-semibold">{won(r.payout)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-gray-500">정산 예정은 결제 완료~구매확정 주문 기준이며, 취소·환불되면 빠져요. 실제 지급은 최고관리자 정산 처리 후 진행돼요.</p>
        </>
      )}
    </div>
  );
}

function Card({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <p className="text-xs text-gray-500">{label}</p>
      <p className="mt-1 text-base font-bold text-gray-900">{value}</p>
    </div>
  );
}
