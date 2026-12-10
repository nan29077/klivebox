"use client";

import { useEffect, useState } from "react";
import { api, Badge, Btn, Card, dt, ErrorNote, Field, inputCls, Modal, Pager, useResource, won } from "./shared";
import { MALL_ENTRY_LABEL } from "@/lib/mall/orderView";
import { AGENCY_MODE, BRAND_LABEL, DISTRIBUTOR_LABEL, MALL_NAME, PARTNER_LABEL } from "@/lib/accountLabels";

type M = { userId: string; user: { name: string; email: string } | null; entryType: string; captainShopName: string | null; inviter: { name: string; email: string } | null; inviteCode: string; discountRate: number; pointBalance: number; invitedCount: number; joinedAt: string; phone: string | null; phoneSource: string | null; benefitRevokedAt: string | null; benefitRevokeReason: string | null };
type L = { id: string; userId: string; userName: string; delta: number; balanceAfter: number; reason: string; memo: string | null; createdAt: string };
const PHONE_SRC: Record<string, string> = { KAKAO: "카카오", NAVER: "네이버", SMS: "문자 인증" };
const REASON: Record<string, string> = { EARN: "적립", USE: "주문 사용", REFUND: "취소 환급", REVOKE: "반품 회수", ADJUST: "관리자 조정", EXPIRE: "유효기간 만료" };

export function MembersTab() {
  const [query, setQuery] = useState({ page: 1, q: "", type: "" });
  const [q, setQ] = useState("");
  const { data, error, reload } = useResource<{ total: number; page: number; take: number; members: M[] }>("members", query);
  const [adj, setAdj] = useState<M | null>(null);
  const [revoke, setRevoke] = useState<M | null>(null);
  const [sub, setSub] = useState<M | null>(null);
  const restore = async (m: M) => {
    if (!confirm(`${m.user?.name ?? "회원"}님의 회원가를 다시 적용할까요?`)) return;
    try {
      await api("members", { method: "PATCH", body: { id: m.userId, action: "restore" } });
      reload();
    } catch (e) {
      alert((e as Error).message);
    }
  };
  return (
    <div className="space-y-4">
      <ErrorNote error={error} />
      <Card title={`폐쇄몰 회원 ${data?.total ?? 0}명`}>
        <form onSubmit={(e) => { e.preventDefault(); setQuery({ ...query, page: 1, q }); }} className="mb-3 flex flex-wrap gap-2">
          <input className={`${inputCls} max-w-xs`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름·이메일·연락처" />
          <select className={`${inputCls} max-w-[160px]`} value={query.type} onChange={(e) => setQuery({ ...query, page: 1, type: e.target.value })}>
            <option value="">전체 소속</option>
            <option value="SELLER">셀러 크루</option>
            <option value="SELF">셀러 본인</option>
          </select>
          <Btn variant="ghost" type="submit">검색</Btn>
        </form>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead><tr className="border-b border-gray-200 text-left text-xs text-gray-600"><th className="py-2 pr-2">회원</th><th className="pr-2">소속</th><th className="pr-2">확인된 번호</th><th className="pr-2 text-right">할인</th><th className="pr-2 text-right">포인트</th><th /></tr></thead>
            <tbody>
              {data?.members.map((m) => (
                <tr key={m.userId} className="border-b border-gray-100">
                  <td className="py-2.5 pr-2"><p className="font-medium text-gray-900">{m.user?.name ?? "-"}</p><p className="text-xs text-gray-500">{m.user?.email} · {dt(m.joinedAt)}</p></td>
                  <td className="pr-2"><Badge tone={m.entryType === "SELLER" ? "blue" : m.entryType === "CREW" ? "pink" : "gray"}>{MALL_ENTRY_LABEL[m.entryType]}</Badge><p className="mt-0.5 text-xs text-gray-600">{m.captainShopName ?? (m.inviter ? `${m.inviter.name} 초대` : "")}</p></td>
                  <td className="pr-2 text-xs text-gray-800">{m.phone ? <>{m.phone}<span className="ml-1 text-gray-500">({PHONE_SRC[m.phoneSource ?? ""] ?? "-"})</span></> : "-"}</td>
                  <td className="pr-2 text-right text-gray-800">
                    {m.benefitRevokedAt ? <Badge tone="pink">회원가 해제</Badge> : `${m.discountRate}%`}
                    {m.benefitRevokedAt && m.benefitRevokeReason && <p className="mt-0.5 text-[11px] text-gray-500">{m.benefitRevokeReason}</p>}
                  </td>
                  <td className={`pr-2 text-right font-semibold ${m.pointBalance < 0 ? "text-[#c2185b]" : "text-gray-900"}`}>{m.pointBalance.toLocaleString()}P</td>
                  <td className="text-right whitespace-nowrap">
                    <Btn variant="ghost" onClick={() => setSub(m)}>구독 셀러</Btn>
                    <Btn variant="ghost" onClick={() => setAdj(m)}>포인트 조정</Btn>
                    {m.entryType !== "SELF" && (m.benefitRevokedAt
                      ? <Btn variant="ghost" onClick={() => restore(m)}>회원가 복구</Btn>
                      : <Btn variant="ghost" onClick={() => setRevoke(m)}>회원가 해제</Btn>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data && <Pager page={data.page} total={data.total} take={data.take} onPage={(page) => setQuery({ ...query, page })} />}
        <p className="mt-3 text-xs text-gray-500">가입은 셀러 쿠폰·코드(또는 셀러가 보낸 1인 전용 초대)로만 가능하고(셀러 구독만으로는 가입 불가), 전화번호 1개당 1명만 등록돼요. 소속은 회원이 다른 셀러를 구독하면 30일에 한 번 바뀌고(다음 주문부터), 이전 셀러에게는 이동 사실을 보여 주지 않아요. '구독 셀러'에서 이력을 보고 직접 바꿀 수 있어요. 회원가를 해제하면 그 회원은 정상가로 사고 셀러 적립도 생기지 않아요. 할인은 지금 설정 기준(셀러별 지정값 우선)이에요. 포인트가 마이너스면 반품 회수분이 남아 있다는 뜻이고, 다음 적립에서 상계돼요.</p>
      </Card>
      {adj && <AdjustModal m={adj} onClose={() => setAdj(null)} onDone={() => { setAdj(null); reload(); }} />}
      {revoke && <RevokeModal m={revoke} onClose={() => setRevoke(null)} onDone={() => { setRevoke(null); reload(); }} />}
      {sub && <SubscriptionModal m={sub} onClose={() => setSub(null)} onDone={() => { setSub(null); reload(); }} />}
    </div>
  );
}

function AdjustModal({ m, onClose, onDone }: { m: M; onClose: () => void; onDone: () => void }) {
  const [delta, setDelta] = useState("");
  const [memo, setMemo] = useState("");
  const [err, setErr] = useState("");
  const save = async () => {
    try {
      await api("points", { method: "POST", body: { userId: m.userId, delta: Number(delta), memo } });
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <Modal title={`${m.user?.name ?? ""} 포인트 조정`} onClose={onClose}>
      <p className="text-sm text-gray-700">현재 {m.pointBalance.toLocaleString()}P</p>
      <div className="mt-3 space-y-3">
        <Field label="조정 포인트" hint="지급은 양수, 차감은 음수(예: -1000)"><input className={inputCls} inputMode="numeric" value={delta} onChange={(e) => setDelta(e.target.value)} /></Field>
        <Field label="사유 *"><input className={inputCls} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="예: 이벤트 지급" /></Field>
      </div>
      <ErrorNote error={err} />
      <div className="mt-5 flex justify-end gap-2"><Btn variant="ghost" onClick={onClose}>닫기</Btn><Btn onClick={save}>조정하기</Btn></div>
    </Modal>
  );
}

export function PointsTab() {
  const { data, error } = useResource<{ outstanding: number; ledger: L[] }>("points");
  return (
    <div className="space-y-4">
      <ErrorNote error={error} />
      <Card title="포인트 내역 (최근 200건)">
        <p className="mb-3 rounded-xl bg-[#eff5ff] px-4 py-3 text-sm text-gray-800">전체 회원 미사용 포인트 합계 <b className="text-[#0050c8]">{won(data?.outstanding ?? 0)}</b> (본사 부담 예정액)</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead><tr className="border-b border-gray-200 text-left text-xs text-gray-600"><th className="py-2 pr-2">일시</th><th className="pr-2">회원</th><th className="pr-2">구분</th><th className="pr-2 text-right">변동</th><th className="pr-2 text-right">잔액</th><th>메모</th></tr></thead>
            <tbody>
              {data?.ledger.map((l) => (
                <tr key={l.id} className="border-b border-gray-100">
                  <td className="py-2 pr-2 text-xs text-gray-600">{dt(l.createdAt)}</td>
                  <td className="pr-2 text-gray-900">{l.userName}</td>
                  <td className="pr-2"><Badge tone={l.delta > 0 ? "blue" : "gray"}>{REASON[l.reason] ?? l.reason}</Badge></td>
                  <td className={`pr-2 text-right font-semibold ${l.delta > 0 ? "text-[#0050c8]" : "text-gray-900"}`}>{l.delta > 0 ? "+" : ""}{l.delta.toLocaleString()}</td>
                  <td className="pr-2 text-right text-gray-800">{l.balanceAfter.toLocaleString()}</td>
                  <td className="text-xs text-gray-600">{l.memo}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {data?.ledger.length === 0 && <p className="py-10 text-center text-sm text-gray-500">포인트 내역이 없어요.</p>}
        </div>
      </Card>
    </div>
  );
}

export function CodesTab() {
  const { data, error, reload } = useResource<{ codes: { id: string; code: string; name: string; shopName: string; isCoupon: boolean; discountRate: number; maxUses: number | null; usedCount: number; startAt: string | null; endAt: string | null; isActive: boolean; createdAt: string }[] }>("codes");
  const toggle = async (id: string, isActive: boolean) => {
    await api("codes", { method: "PATCH", body: { id, isActive } });
    reload();
  };
  return (
    <div className="space-y-4">
      <ErrorNote error={error} />
      <Card title="셀러 쿠폰·코드">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead><tr className="border-b border-gray-200 text-left text-xs text-gray-600"><th className="py-2 pr-2">코드</th><th className="pr-2">셀러</th><th className="pr-2">종류</th><th className="pr-2 text-right">적용 할인</th><th className="pr-2 text-right">가입</th><th className="pr-2">기간</th><th className="text-center">사용</th></tr></thead>
            <tbody>
              {data?.codes.map((c) => (
                <tr key={c.id} className="border-b border-gray-100">
                  <td className="py-2.5 pr-2"><p className="font-mono font-semibold text-gray-900">{c.code}</p><p className="text-xs text-gray-500">{c.name}</p></td>
                  <td className="pr-2 text-gray-800">{c.shopName}</td>
                  <td className="pr-2"><Badge tone={c.isCoupon ? "pink" : "blue"}>{c.isCoupon ? "쿠폰" : "셀러 코드"}</Badge></td>
                  <td className="pr-2 text-right text-gray-900">{c.discountRate}%</td>
                  <td className="pr-2 text-right text-gray-800">{c.usedCount}{c.maxUses ? ` / ${c.maxUses}` : " / 무제한"}</td>
                  <td className="pr-2 text-xs text-gray-600">{c.startAt || c.endAt ? `${c.startAt ? dt(c.startAt) : ""} ~ ${c.endAt ? dt(c.endAt) : ""}` : "상시"}</td>
                  <td className="text-center"><input type="checkbox" className="h-4 w-4 accent-[#0050c8]" checked={c.isActive} onChange={(e) => toggle(c.id, e.target.checked)} aria-label="사용" /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {data?.codes.length === 0 && <p className="py-10 text-center text-sm text-gray-500">셀러가 만든 코드가 아직 없어요. 셀러는 셀러 관리자 &gt; 폐쇄몰(K 브랜드몰) 쿠폰·코드에서 만들어요.</p>}
        </div>
      </Card>
    </div>
  );
}

export function SettlementsTab() {
  const { data, error, reload } = useResource<{
    payoutMode?: boolean;
    sellers: { sellerId: string; shopName: string; ownerName: string; crewCount: number; pending: number; payable: number; clawback: number; net: number; settledTotal: number; balance?: { withdrawable: number; reserved: number; paid: number; legacyPaid: number; deficit: number }; accountType?: string }[];
    partners?: { partnerUserId: string; name: string; pending: number; payable: number; clawback: number; net: number; settledTotal: number }[];
  }>("settlements");
  const settlePartner = async (partnerUserId: string, net: number, name: string) => {
    if (!confirm(`${name} ${AGENCY_MODE ? "수수료" : "상위 수익"} ${won(Math.max(0, net))}을 정산 처리할까요?${net < 0 ? ` 남은 환불액 ${won(-net)}은 이월됩니다.` : ""}\n실제 송금은 기존 정산·지급 절차로 진행해 주세요.`)) return;
    try {
      await api("settlements", { method: "POST", body: { partnerUserId } });
      reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const [err, setErr] = useState("");
  const settle = async (sellerId: string, net: number, name: string) => {
    if (!confirm(`${name} 셀러 수익 ${won(Math.max(0, net))}을 정산 처리할까요?${net < 0 ? ` 남은 환불액 ${won(-net)}은 이월됩니다.` : ""}\n실제 송금은 기존 정산·지급 절차로 진행해 주세요.`)) return;
    try {
      await api("settlements", { method: "POST", body: { sellerId } });
      reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <div className="space-y-4">
      <ErrorNote error={error || err} />
      <Card title="셀러 수익 정산">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead><tr className="border-b border-gray-200 text-left text-xs text-gray-600"><th className="py-2 pr-2">셀러</th><th className="pr-2 text-right">크루</th><th className="pr-2 text-right">확정 대기</th><th className="pr-2 text-right">정산 가능</th><th className="pr-2 text-right">차감(정산 후 반품)</th><th className="pr-2 text-right">이번 정산</th><th className="pr-2 text-right">누적 정산</th><th /></tr></thead>
            <tbody>
              {data?.sellers.map((s) => (
                <tr key={s.sellerId} className="border-b border-gray-100">
                  <td className="py-2.5 pr-2"><p className="font-medium text-gray-900">{s.shopName}{s.accountType && s.accountType !== "SELLER" && <span className="ml-1.5 rounded-full bg-[#eef4ff] px-1.5 py-0.5 text-[10px] font-semibold text-[#0050c8]">{s.accountType === "INFLUENCER" ? "인플루언서" : s.accountType}</span>}</p><p className="text-xs text-gray-500">{s.ownerName}</p></td>
                  <td className="pr-2 text-right text-gray-800">{s.crewCount}명</td>
                  <td className="pr-2 text-right text-gray-600">{won(s.pending)}</td>
                  <td className="pr-2 text-right text-gray-900">{won(s.payable)}</td>
                  <td className="pr-2 text-right text-[#c2185b]">{s.clawback ? `-${won(s.clawback)}` : "-"}</td>
                  <td className="pr-2 text-right font-bold text-[#0050c8]">{won(Math.max(0, s.net))}{s.net < 0 && <small className="block text-gray-500">다음 정산 차감 {won(-s.net)}</small>}</td>
                  <td className="pr-2 text-right text-gray-600">{won(s.settledTotal)}</td>
                  <td className="text-right">
                    {data?.payoutMode && s.balance ? (
                      // 2026-11-25 셀러 출금 방식: 출금 가능 금액만 보여 주고, 처리는 정산 관리에서
                      <span className="text-xs text-gray-600">출금 가능 <b className="text-gray-900">{won(s.balance.withdrawable)}</b>{s.balance.reserved ? <span className="block text-[11px]">진행 중 {won(s.balance.reserved)}</span> : null}{s.balance.deficit ? <span className="block text-[11px] text-[#c2185b]">차감 예정 {won(s.balance.deficit)}</span> : null}</span>
                    ) : (
                      <Btn onClick={() => settle(s.sellerId, s.net, s.shopName)} disabled={!s.payable}>정산 처리</Btn>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data?.sellers.length === 0 && <p className="py-10 text-center text-sm text-gray-500">정산할 셀러 수익이 없어요.</p>}
        </div>
        {data?.payoutMode && (
          <p className="mt-3 rounded-xl bg-gray-50 px-4 py-3 text-xs text-gray-700">
            셀러 수익은 셀러가 대시보드 &lsquo;적립·정산&rsquo;에서 직접 출금 신청해요. 신청 건은{" "}
            <a href="/admin/settlements#mall-payouts" className="font-semibold underline">정산 관리 &gt; 몰 셀러 출금 신청</a>에서 승인·지급·반려해 주세요.
          </p>
        )}
        <p className="mt-3 text-xs text-gray-500">수익은 결제 때 &lsquo;확정 대기&rsquo;, 구매 확정 때 &lsquo;정산 가능&rsquo;이 돼요. 정산한 뒤 반품된 주문의 수익은 다음 정산에서 자동으로 빠져요. 이번 정산 금액이 마이너스면 다음 수익에서 상계해 주세요.</p>
      </Card>
      <Card title={AGENCY_MODE ? `${PARTNER_LABEL} ${MALL_NAME} 수수료 정산 (카드 결제 수수료를 뺀 판매금액 기준)` : `상위 수익 정산 (${DISTRIBUTOR_LABEL}·${PARTNER_LABEL} — 하위 판매·공급 매출 × 차등 비율)`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-sm">
            <thead><tr className="border-b border-gray-200 text-left text-xs text-gray-600"><th className="py-2 pr-2">{DISTRIBUTOR_LABEL}·{PARTNER_LABEL}</th><th className="pr-2 text-right">확정 대기</th><th className="pr-2 text-right">정산 가능</th><th className="pr-2 text-right">차감(정산 후 반품)</th><th className="pr-2 text-right">이번 정산</th><th className="pr-2 text-right">누적 정산</th><th /></tr></thead>
            <tbody>
              {(data?.partners ?? []).map((p) => (
                <tr key={p.partnerUserId} className="border-b border-gray-100">
                  <td className="py-2.5 pr-2 font-medium text-gray-900">{p.name}</td>
                  <td className="pr-2 text-right text-gray-600">{won(p.pending)}</td>
                  <td className="pr-2 text-right text-gray-900">{won(p.payable)}</td>
                  <td className="pr-2 text-right text-[#c2185b]">{p.clawback ? `-${won(p.clawback)}` : "-"}</td>
                  <td className="pr-2 text-right font-bold text-[#0050c8]">{won(Math.max(0, p.net))}{p.net < 0 && <small className="block text-gray-500">다음 정산 차감 {won(-p.net)}</small>}</td>
                  <td className="pr-2 text-right text-gray-600">{won(p.settledTotal)}</td>
                  <td className="text-right"><Btn onClick={() => settlePartner(p.partnerUserId, p.net, p.name)} disabled={!p.payable}>정산 처리</Btn></td>
                </tr>
              ))}
            </tbody>
          </table>
          {(data?.partners ?? []).length === 0 && <p className="py-8 text-center text-sm text-gray-500">{AGENCY_MODE ? `정산할 ${PARTNER_LABEL} 수수료가 없어요.` : "정산할 상위 수익이 없어요."}</p>}
        </div>
        {AGENCY_MODE ? (
          <p className="mt-3 text-xs text-gray-500">소속 셀러가 판 금액에서 카드 결제 수수료를 뺀 금액 × {PARTNER_LABEL} 수수료(주문 당시 비율)예요. 본사가 내고 K 라이브 박스가 대신 지급한 뒤 본사 정산에서 빼요. 구매 확정되면 정산 가능, 취소·반품은 빠지고 정산 뒤 취소분은 다음 정산에서 차감돼요.</p>
        ) : (
  <p className="mt-3 text-xs text-gray-500">상위 수익은 차등 방식이에요 — 각 단계가 &ldquo;내 수수료 − 바로 아래 수수료&rdquo;를 가져가요(셀러·인플루언서 판매, 하위 {BRAND_LABEL} 공급 상품 매출 기준). 주문할 때의 소속·비율로 계산되고, 플랫폼 마진을 넘지 않게 맞추며, 취소·반품되면 자동으로 회수돼요.</p>
        )}
      </Card>
    </div>
  );
}

function RevokeModal({ m, onClose, onDone }: { m: M; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  const save = async () => {
    try {
      await api("members", { method: "PATCH", body: { id: m.userId, action: "revoke", reason } });
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <Modal title={`${m.user?.name ?? "회원"} 회원가 해제`} onClose={onClose}>
      <p className="text-sm text-gray-600">해제하면 이 회원은 정상가로 구매하고 셀러 적립도 생기지 않아요. 이미 낸 주문은 그대로예요. 언제든 복구할 수 있어요.</p>
      <Field label="사유(선택)"><input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="예) 초대 링크 무단 사용" /></Field>
      {err && <p className="text-sm text-[#c2185b]">{err}</p>}
      <div className="flex justify-end gap-2"><Btn variant="ghost" onClick={onClose}>취소</Btn><Btn onClick={save}>해제하기</Btn></div>
    </Modal>
  );
}

// 구독(캡틴) 이력 · 관리자 변경 (2026-11-23) — 이력은 최고관리자만 본다
type SubInfo = { current: { shopName: string; changedAt: string; canChangeAt: string; derived: boolean } | null; history: { id: string; from: string | null; to: string; source: string; createdAt: string }[] };
const SUB_SOURCE: Record<string, string> = { SUBSCRIBE: "회원 구독", COUPON: "쿠폰 가입", CODE: "코드 가입", MIGRATE: "기존 소속", ADMIN: "관리자 변경" };
function SubscriptionModal({ m, onClose, onDone }: { m: M; onClose: () => void; onDone: () => void }) {
  const [info, setInfo] = useState<SubInfo | null>(null);
  const [err, setErr] = useState("");
  const [seller, setSeller] = useState("");
  const [busy, setBusy] = useState(false);
  const load = async () => {
    try {
      const r = await fetch(`/api/admin/subscriptions?userId=${encodeURIComponent(m.userId)}`, { cache: "no-store" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "불러오지 못했어요.");
      setInfo(d);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const change = async () => {
    if (!seller.trim() || !confirm(`${m.user?.name ?? "회원"}님의 셀러를 바꿀까요? 다음 주문부터 적용돼요.`)) return;
    setBusy(true);
    setErr("");
    try {
      const r = await fetch("/api/admin/subscriptions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId: m.userId, sellerSlug: seller.trim() }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "바꾸지 못했어요.");
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={`${m.user?.name ?? "회원"} · 구독 셀러`} onClose={onClose}>
      <div className="space-y-3 text-sm">
        {err && <p className="font-semibold text-[#c2185b]">{err}</p>}
        <p className="text-gray-800">
          지금 구독 셀러: <b>{info?.current?.shopName ?? (info ? "없음" : "불러오는 중…")}</b>
          {info?.current && <span className="ml-1 text-xs text-gray-500">{dt(info.current.changedAt)}부터{info.current.derived ? " · 가입 때 소속" : ""}</span>}
        </p>
        <div>
          <p className="mb-1 text-xs font-semibold text-gray-600">변경 이력</p>
          {info && info.history.length === 0 ? (
            <p className="text-xs text-gray-500">이력이 없어요.</p>
          ) : (
            <ul className="max-h-48 space-y-1 overflow-y-auto text-xs text-gray-700">
              {info?.history.map((h) => (
                <li key={h.id}>
                  {dt(h.createdAt)} · {h.from ? `${h.from} → ` : ""}<b>{h.to}</b> <span className="text-gray-500">({SUB_SOURCE[h.source] ?? h.source})</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <Field label="셀러 바꾸기" hint="셀러샵 주소(slug) 또는 샵 이름 — 30일 제한 없이 바로 바뀌고 다음 주문부터 적용돼요">
          <input className={inputCls} value={seller} onChange={(e) => setSeller(e.target.value)} placeholder="예) glow-shop" />
        </Field>
        <div className="flex justify-end gap-2">
          <Btn variant="ghost" onClick={onClose}>닫기</Btn>
          <Btn onClick={change} disabled={busy || !seller.trim()}>{busy ? "바꾸는 중…" : "셀러 바꾸기"}</Btn>
        </div>
      </div>
    </Modal>
  );
}
