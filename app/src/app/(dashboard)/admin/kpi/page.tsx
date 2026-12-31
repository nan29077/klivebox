// 최고관리자 > 핵심 지표 (2026-12-06, K 라이브 박스)
import Link from "next/link";
import { requireSuperAdminPage } from "@/lib/adminPageGuard";
import { getAdminKpi } from "@/lib/adminKpi/compute";
import { CHANNEL_LABEL, type ChannelKey } from "@/lib/adminKpi/shared";
import AdminKpiSection from "@/components/admin/kpi/AdminKpiSection";
import KpiRefreshButton from "@/components/admin/kpi/KpiRefreshButton";
import KpiSettingsForm from "@/components/admin/kpi/KpiSettingsForm";
import { cnt, kstDate, kstDateTime, rate, won } from "@/components/admin/kpi/format";

export const dynamic = "force-dynamic";

function Box({ id, title, desc, children }: { id: string; title: string; desc?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20 rounded-xl border border-gray-100 bg-white p-4 sm:p-5">
      <h2 className="text-sm font-bold text-gray-900">{title}</h2>
      {desc && <p className="mt-0.5 text-[11px] text-gray-400">{desc}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

const th = "whitespace-nowrap px-2 py-1.5 text-left text-[11px] font-semibold text-gray-500";
const td = "px-2 py-1.5 text-[12px] text-gray-800";

export default async function AdminKpiPage() {
  await requireSuperAdminPage();
  const k = await getAdminKpi();
  const chans: (ChannelKey | "total")[] = ["card", "bank", "mall", "total"];
  return (
    <div className="animate-fade-in space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-gray-900 sm:text-xl">핵심 지표</h1>
          <p className="mt-0.5 text-xs text-gray-400">{kstDateTime(k.computedAt)} 계산 · 1시간마다 다시 계산 · 테스트 계정 제외</p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/admin/kpi/margin" className="rounded-lg border border-pink-200 bg-pink-50 px-3 py-1.5 text-[12px] font-semibold text-pink-700 hover:bg-pink-100">본사 마진·원가 입력</Link>
          <KpiRefreshButton />
        </div>
      </div>

      {k.errors.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[12px] text-amber-800">
          <b>계산하지 못한 항목</b>
          <ul className="mt-1 list-disc pl-4">
            {k.errors.map((e) => (
              <li key={e.section}>{e.section}: {e.message}</li>
            ))}
          </ul>
          <p className="mt-1 text-[11px]">DB 반영(SQL) 전이면 새 칸이 없어 생길 수 있어요. 반영 후 &lsquo;지금 다시 계산&rsquo;을 눌러 주세요.</p>
        </div>
      )}

      <AdminKpiSection />

      <Box id="active" title="01 활동 셀러" desc="최근 30일 방송 시작 4회 이상 · 승인 셀러 · 예약만 하고 켜지 않은 방송은 세지 않음">
        {k.activeSellers?.list.length ? (
          <table className="w-full"><thead><tr><th className={th}>셀러</th><th className={`${th} text-right`}>30일 방송</th></tr></thead>
            <tbody>{k.activeSellers.list.map((s) => (<tr key={s.sellerId} className="border-t border-gray-50"><td className={td}>{s.name}</td><td className={`${td} text-right`}>{cnt(s.lives, "회")}</td></tr>))}</tbody></table>
        ) : <p className="text-[12px] text-gray-400">활동 셀러가 없어요.</p>}
      </Box>

      <Box id="new" title="02 신규 셀러 유입" desc={`이번 주(${kstDate(k.newSellers?.weekStart)}부터) 승인된 셀러 · 지난주 ${cnt(k.newSellers?.lastWeek, "명")}`}>
        {k.newSellers?.list.length ? (
          <table className="w-full"><thead><tr><th className={th}>셀러</th><th className={`${th} text-right`}>승인</th></tr></thead>
            <tbody>{k.newSellers.list.map((s) => (<tr key={s.sellerId} className="border-t border-gray-50"><td className={td}>{s.name}</td><td className={`${td} text-right`}>{kstDateTime(s.approvedAt)}{s.estimated ? " (가입일)" : ""}</td></tr>))}</tbody></table>
        ) : <p className="text-[12px] text-gray-400">이번 주 승인된 셀러가 없어요.</p>}
      </Box>

      <Box id="revenue" title="03·04 매출 · 셀러당 월 매출 · 객단가" desc="최근 30일 · 계좌입금 주문서 제외 · 부분취소 차감 · 구매자 배송비 제외">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[460px]">
            <thead><tr><th className={th}>구분</th><th className={`${th} text-right`}>매출</th><th className={`${th} text-right`}>주문</th><th className={`${th} text-right`}>셀러당 월 매출</th><th className={`${th} text-right`}>객단가</th></tr></thead>
            <tbody>
              {chans.map((c) => (
                <tr key={c} className={`border-t border-gray-50 ${c === "total" ? "font-bold" : ""}`}>
                  <td className={td}>{CHANNEL_LABEL[c]}</td>
                  <td className={`${td} text-right`}>{won(k.revenue?.[c].amount)}</td>
                  <td className={`${td} text-right`}>{cnt(k.revenue?.[c].count, "건")}</td>
                  <td className={`${td} text-right`}>{k.activeSellers?.value === 0 ? <span className="text-gray-400">활동 셀러 없음</span> : won(k.revenuePerSeller?.[c])}</td>
                  <td className={`${td} text-right`}>{won(k.aov?.[c])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[10px] text-gray-400">카드 = 일반 주문 카드 결제(네이버페이 포함) + 카드 결제 주문서 · 간편계좌 = 간편계좌 결제 · K 브랜드몰 = 몰 주문. 셀러당 월 매출은 활동 셀러 수({cnt(k.activeSellers?.value, "명")})로 나눔.</p>
      </Box>

      <Box id="conversion" title="05 라방 구매 전환율" desc={`최근 30일 방송 · 30초 이상 본 시청자(로그인 회원은 기기가 달라도 1명) 중 방송 중~종료 후 ${k.conversion?.windowMin ?? 60}분 안에 그 셀러에게 결제한 사람 + 방송 화면에서 담아 결제한 구매자·방송 중 주문서 구매자`}>
        {k.conversion ? (
          <>
            <p className="text-[12px] text-gray-700">
              전체 <b>{rate(k.conversion.rate)}</b> (구매 {cnt(k.conversion.buyers, "명")} / 시청 {cnt(k.conversion.viewers, "명")}) · 정확 기록 방송 {cnt(k.conversion.exactLives, "개")}
              {k.conversion.exactLives > 0 ? ` (${rate(k.conversion.exactRate)})` : ""} · 추정 방송 {cnt(k.conversion.estimatedLives, "개")}
            </p>
            <p className="mt-1 text-[12px] text-blue-700">
              자체 송출 방송(유튜브 동시 송출 없음) <b>{rate(k.conversion.selfRate)}</b> — 구매 {cnt(k.conversion.selfBuyers, "명")} / 시청 {cnt(k.conversion.selfViewers, "명")} · {cnt(k.conversion.selfLives, "개")} 방송 · 시청자가 모두 K 라이브 박스 화면에서 보므로 정확 기준
            </p>
            <p className="mt-1 text-[10px] text-gray-400">추정 = 시청 기록을 시작하기 전 방송. 방문 통계(라이브 화면을 연 브라우저)로 계산해 실제와 다를 수 있어요. 유튜브·페이스북 앱에서 직접 본 시청자는 셀 수 없어요.</p>
            {k.conversion.list.length > 0 && (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full min-w-[520px]">
                  <thead><tr><th className={th}>방송</th><th className={th}>셀러</th><th className={th}>시작</th><th className={`${th} text-right`}>시청</th><th className={`${th} text-right`}>구매</th><th className={`${th} text-right`}>전환율</th></tr></thead>
                  <tbody>{k.conversion.list.slice(0, 50).map((l) => (
                    <tr key={l.liveId} className="border-t border-gray-50">
                      <td className={`${td} max-w-[180px] truncate`}>{l.title}{l.estimated ? <span className="ml-1 rounded bg-gray-100 px-1 text-[10px] text-gray-500">추정</span> : null}{l.self ? <span className="ml-1 rounded bg-blue-50 px-1 text-[10px] text-blue-600">자체 송출</span> : null}</td>
                      <td className={td}>{l.seller}</td><td className={td}>{kstDateTime(l.startedAt)}</td>
                      <td className={`${td} text-right`}>{cnt(l.viewers)}</td><td className={`${td} text-right`}>{cnt(l.buyers)}</td><td className={`${td} text-right`}>{rate(l.rate)}</td>
                    </tr>))}</tbody>
                </table>
              </div>
            )}
          </>
        ) : <p className="text-[12px] text-gray-400">계산하지 못했어요.</p>}
      </Box>

      <Box id="repeat" title="06 재구매율" desc="최근 90일 · 같은 고객은 전화번호(회원 전화번호 우선), 없으면 회원 기준으로 묶음 · K 브랜드몰 크루 포함">
        <p className="text-[12px] text-gray-700">
          <b>{rate(k.repeat?.rate)}</b> — 2회 이상 구매 {cnt(k.repeat?.repeaters, "명")} / 전체 구매 고객 {cnt(k.repeat?.customers, "명")} (그중 몰 구매 고객 {cnt(k.repeat?.mallCustomers, "명")})
        </p>
      </Box>

      <Box id="products" title="07 판매 상품 수" desc="상품 단위 · 판매 중인 상품만 · 상품관리와 연결된 몰 상품은 한 번만 셈">
        {k.products ? (
          <table className="w-full max-w-md"><tbody>
            {[
              ["상품관리 — 본사·브랜드 상품", k.products.catalogHq],
              ["상품관리 — 파트너 상품", k.products.catalogPartner],
              ["상품관리 — 셀러 등록 상품", k.products.catalogSeller],
              ["셀러 일반상품", k.products.direct],
              ["셀러 간편상품(주문서)", k.products.quick],
              ["K 브랜드몰 전용 상품", k.products.mallOnly],
            ].map(([l, v]) => (<tr key={String(l)} className="border-t border-gray-50"><td className={td}>{l}</td><td className={`${td} text-right`}>{cnt(Number(v), "개")}</td></tr>))}
            <tr className="border-t border-gray-200 font-bold"><td className={td}>합계</td><td className={`${td} text-right`}>{cnt(k.products.total, "개")}</td></tr>
          </tbody></table>
        ) : <p className="text-[12px] text-gray-400">계산하지 못했어요.</p>}
      </Box>

      <Box id="settings" title="지표 설정" desc="바꾸면 바로 다시 계산해요">
        <KpiSettingsForm initial={k.settings} />
      </Box>
    </div>
  );
}
