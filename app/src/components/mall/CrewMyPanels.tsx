"use client";
// 크루 마이페이지 추가 화면 (2026-11-24)
//  홈(한눈에) · 내 캡틴·라이브 알림 · 최근 본 상품 · 내 정보(알림 설정·로그아웃)
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { won } from "@/lib/mall/format";
import { clearRecent, readRecent, type RecentItem } from "@/lib/mall/recentViewed";
import { CREW_LABEL, MALL_NAME } from "@/lib/accountLabels";
import MallLogoutButton from "./MallLogoutButton";

const ACCENT = "#0050c8";
const ACCENT_SOFT = "#eff5ff";

export type Overview = {
  demo?: boolean;
  captain: { sellerId: string; shopName: string; slug: string; logo: string | null; since: string; canChangeAt: string } | null;
  alerts: { sellerId: string; shopName: string; slug: string; logo: string | null }[];
  orderCounts: { pending: number; paid: number; shipping: number; delivered: number; confirmed: number; cancelled: number };
  savings: { discount: number; point: number; paid: number; orders: number };
  profile: { name: string; email: string | null; phone: string | null; joinedAt: string | null };
  settings: { liveAlimtalkOptIn: boolean; notifyOrder: boolean } | null;
};

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric" }) : "-");
const box = "mt-4 rounded-2xl border border-gray-100 bg-white p-5";

export function useOverview() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/mall/me/overview", { cache: "no-store" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "불러오지 못했어요.");
      setData(d);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  return { data, error, reload: load };
}

function Logo({ src, name }: { src: string | null; name: string }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className="h-10 w-10 shrink-0 rounded-full border border-gray-100 object-cover" />
  ) : (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold" style={{ background: ACCENT_SOFT, color: ACCENT }}>
      {name.slice(0, 1)}
    </span>
  );
}
function Empty({ text }: { text: string }) {
  return <p className="rounded-xl bg-gray-50 p-6 text-center text-sm text-gray-500">{text}</p>;
}
function Loading({ error }: { error: string }) {
  return <p className="py-10 text-center text-sm text-gray-400">{error || "불러오는 중…"}</p>;
}

/** 홈: 주문 상태 · 아낀 금액 · 내 캡틴 · 최근 본 상품 */
export function CrewHomePanel({ onTab }: { onTab: (t: string) => void }) {
  const { data, error } = useOverview();
  const [recent, setRecent] = useState<RecentItem[]>([]);
  useEffect(() => setRecent(readRecent().slice(0, 4)), []);
  if (!data) return <Loading error={error} />;
  const c = data.orderCounts;
  const steps = [
    { t: "결제 대기", v: c.pending },
    { t: "상품 준비", v: c.paid },
    { t: "배송 중", v: c.shipping },
    { t: "배송 완료", v: c.delivered },
    { t: "구매 확정", v: c.confirmed },
  ];
  return (
    <div>
      <section className={box}>
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-gray-900">내 주문</h2>
          <button type="button" onClick={() => onTab("orders")} className="text-xs font-semibold" style={{ color: ACCENT }}>전체 보기</button>
        </div>
        <ol className="mt-3 grid grid-cols-5 gap-1 text-center">
          {steps.map((s, i) => (
            <li key={s.t}>
              <button type="button" onClick={() => onTab("orders")} className="w-full rounded-xl py-2" style={s.v ? { background: ACCENT_SOFT } : undefined}>
                <p className="text-lg font-bold" style={{ color: s.v ? ACCENT : "#d1d5db" }}>{s.v}</p>
                <p className="text-[11px] text-gray-500">{s.t}</p>
              </button>
              {i < steps.length - 1 && <span className="sr-only">다음 단계</span>}
            </li>
          ))}
        </ol>
        {c.cancelled > 0 && <p className="mt-2 text-right text-[11px] text-gray-400">취소·반품 {c.cancelled}건</p>}
        <p className="mt-2 text-[11px] text-gray-400">배송 완료 7일 뒤에는 자동으로 구매 확정돼요.</p>
      </section>

      <section className={box}>
        <h2 className="text-base font-bold text-gray-900">{CREW_LABEL} 회원가로 아낀 금액</h2>
        <p className="mt-2 text-2xl font-extrabold" style={{ color: ACCENT }}>{won(data.savings.discount + data.savings.point)}</p>
        <p className="mt-1 text-xs text-gray-500">
          주문 {data.savings.orders}건 · 회원가 할인 {won(data.savings.discount)}{data.savings.point ? ` · 포인트 ${won(data.savings.point)}` : ""} · 결제 {won(data.savings.paid)}
        </p>
      </section>

      <section className={box}>
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-gray-900">내 셀러</h2>
          <button type="button" onClick={() => onTab("captain")} className="text-xs font-semibold" style={{ color: ACCENT }}>자세히</button>
        </div>
        {data.captain ? (
          <div className="mt-3 flex items-center gap-3">
            <Logo src={data.captain.logo} name={data.captain.shopName} />
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-gray-900">{data.captain.shopName}</p>
              <p className="text-[11px] text-gray-500">{day(data.captain.since)}부터 · 내 구매는 이 셀러에게 적립돼요</p>
            </div>
          </div>
        ) : (
          <p className="mt-2 text-sm text-gray-500">아직 내 셀러가 없어요.</p>
        )}
      </section>

      <section className={box}>
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-gray-900">최근 본 상품</h2>
          <button type="button" onClick={() => onTab("recent")} className="text-xs font-semibold" style={{ color: ACCENT }}>전체 보기</button>
        </div>
        {recent.length ? <RecentGrid items={recent} /> : <p className="mt-2 text-sm text-gray-500">아직 본 상품이 없어요.</p>}
      </section>
    </div>
  );
}

/** 내 캡틴(구독) · 라이브 알림 받는 셀러 */
export function CrewCaptainPanel() {
  const { data, error, reload } = useOverview();
  const [busy, setBusy] = useState<string | null>(null);
  if (!data) return <Loading error={error} />;
  const canChange = data.captain ? new Date(data.captain.canChangeAt).getTime() <= Date.now() : true;
  const off = async (sellerId: string, name: string) => {
    if (data.demo) return alert("미리보기에서는 바꿀 수 없어요.");
    if (!window.confirm(`${name} 라이브 알림을 끌까요? 다시 켜려면 셀러 페이지에서 '알림 받기'를 눌러 주세요.`)) return;
    setBusy(sellerId);
    try {
      const r = await fetch("/api/sellers/pick", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sellerId }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "바꾸지 못했어요.");
      await reload();
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div>
      <section className={box}>
        <h2 className="text-base font-bold text-gray-900">내 셀러(구독 중인 셀러)</h2>
        {data.captain ? (
          <>
            <div className="mt-3 flex items-center gap-3">
              <Logo src={data.captain.logo} name={data.captain.shopName} />
              <div className="min-w-0">
                <p className="truncate text-base font-bold text-gray-900">{data.captain.shopName}</p>
                <p className="text-xs text-gray-500">{day(data.captain.since)}부터 구독 중</p>
              </div>
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-2 text-center text-xs">
              <div className="rounded-xl bg-gray-50 p-3">
                <dt className="text-gray-500">셀러 바꾸기</dt>
                <dd className="mt-0.5 font-bold" style={{ color: canChange ? ACCENT : "#111827" }}>{canChange ? "지금 바꿀 수 있어요" : `${day(data.captain.canChangeAt)}부터`}</dd>
              </div>
              <div className="rounded-xl bg-gray-50 p-3">
                <dt className="text-gray-500">내 구매 적립</dt>
                <dd className="mt-0.5 font-bold text-gray-900">이 셀러에게</dd>
              </div>
            </dl>
            <p className="mt-3 text-[11px] leading-relaxed text-gray-500">
              구독은 한 명만 할 수 있어요. 다른 셀러를 구독하면 내 셀러가 바뀌고(30일에 한 번), 다음 주문부터 새 셀러에게 적립돼요. 이미 한 주문은 그대로예요.
            </p>
          </>
        ) : (
          <p className="mt-2 text-sm text-gray-500">아직 내 셀러가 없어요. 셀러의 쿠폰·코드로 등록하면 그 셀러가 내 셀러가 돼요.</p>
        )}
      </section>

      <section className={box}>
        <h2 className="text-base font-bold text-gray-900">라이브 알림 받는 셀러 {data.alerts.length ? `${data.alerts.length}명` : ""}</h2>
        <p className="mt-1 text-[11px] text-gray-500">방송을 시작하면 알려 드려요. 알림은 구독과 별개라서 여러 셀러를 켜도 내 셀러는 바뀌지 않아요.</p>
        {data.settings && !data.settings.liveAlimtalkOptIn && (
          <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-[11px] text-amber-800">카카오 알림톡 수신이 꺼져 있어요. ‘내 정보’에서 켤 수 있어요.</p>
        )}
        {data.alerts.length === 0 ? (
          <div className="mt-3"><Empty text="알림을 켠 셀러가 없어요." /></div>
        ) : (
          <ul className="mt-3 divide-y divide-gray-100">
            {data.alerts.map((s) => (
              <li key={s.sellerId} className="flex items-center gap-3 py-2.5">
                <Logo src={s.logo} name={s.shopName} />
                <p className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-900">
                  {s.shopName}
                  {data.captain?.sellerId === s.sellerId && <span className="ml-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold" style={{ background: ACCENT_SOFT, color: ACCENT }}>내 셀러</span>}
                </p>
                <button type="button" disabled={busy === s.sellerId} onClick={() => off(s.sellerId, s.shopName)} className="shrink-0 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-semibold text-gray-600 disabled:opacity-50">
                  알림 끄기
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function RecentGrid({ items }: { items: RecentItem[] }) {
  return (
    <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
      {items.map((p) => (
        <li key={p.id}>
          <Link href={`/mall/products/${p.id}`} className="block">
            <div className="aspect-square overflow-hidden rounded-xl bg-gray-50">
              {p.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.image} alt="" className="h-full w-full object-cover" />
              ) : (
                <span className="flex h-full items-center justify-center text-xs text-gray-400">이미지 없음</span>
              )}
            </div>
            <p className="mt-1.5 line-clamp-2 text-xs font-medium text-gray-900">{p.name}</p>
            <p className="text-xs text-gray-500">정상가 {won(p.price)}</p>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** 최근 본 상품(이 기기) */
export function CrewRecentPanel() {
  const [items, setItems] = useState<RecentItem[] | null>(null);
  useEffect(() => setItems(readRecent()), []);
  if (!items) return null;
  return (
    <section className={box}>
      <div className="flex items-center justify-between">
        <h2 className="text-base font-bold text-gray-900">최근 본 상품 {items.length ? `${items.length}개` : ""}</h2>
        {items.length > 0 && (
          <button type="button" onClick={() => { clearRecent(); setItems([]); }} className="text-xs text-gray-500 underline">모두 지우기</button>
        )}
      </div>
      <p className="mt-1 text-[11px] text-gray-400">이 기기에서 본 상품만 보여요. 회원가는 상품을 열면 확인할 수 있어요.</p>
      {items.length ? <RecentGrid items={items} /> : <div className="mt-3"><Empty text="아직 본 상품이 없어요." /></div>}
    </section>
  );
}

/** 내 정보 · 알림 설정 · 로그아웃 */
export function CrewInfoPanel() {
  const { data, error, reload } = useOverview();
  const [busy, setBusy] = useState(false);
  if (!data) return <Loading error={error} />;
  const set = async (key: "liveAlimtalkOptIn" | "notifyOrder", value: boolean) => {
    if (data.demo) return alert("미리보기에서는 바꿀 수 없어요.");
    setBusy(true);
    try {
      const r = await fetch("/api/buyer/notification-settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ [key]: value }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "바꾸지 못했어요.");
      await reload();
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const rows: [string, string][] = [
    ["이름", data.profile.name || "-"],
    ["휴대폰", data.profile.phone ?? "-"],
    ["이메일", data.profile.email ?? "간편로그인 계정"],
    [`${MALL_NAME} 등록일`, day(data.profile.joinedAt)],
  ];
  return (
    <div>
      <section className={box}>
        <h2 className="text-base font-bold text-gray-900">내 정보</h2>
        <dl className="mt-3 divide-y divide-gray-50 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3 py-2">
              <dt className="text-gray-500">{k}</dt>
              <dd className="text-right font-medium text-gray-900">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-[11px] text-gray-400">개인정보 보호를 위해 일부만 보여 드려요. 배송지는 주문할 때 입력해요.</p>
      </section>

      {data.settings && (
        <section className={box}>
          <h2 className="text-base font-bold text-gray-900">알림 설정</h2>
          {([
            ["liveAlimtalkOptIn", "라이브 시작 알림(카카오 알림톡)", "알림을 켠 셀러가 방송을 시작하면 알려 드려요."],
            ["notifyOrder", "주문·배송 알림", "결제·발송·배송 완료를 알려 드려요."],
          ] as const).map(([k, t, d]) => {
            const on = data.settings![k];
            return (
              <div key={k} className="mt-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-gray-900">{t}</p>
                  <p className="text-[11px] text-gray-500">{d}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-label={t}
                  disabled={busy}
                  onClick={() => set(k, !on)}
                  className="relative h-7 w-12 shrink-0 rounded-full transition disabled:opacity-50"
                  style={{ background: on ? ACCENT : "#d1d5db" }}
                >
                  <span className="absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all" style={{ left: on ? 22 : 2 }} />
                </button>
              </div>
            );
          })}
        </section>
      )}

      <section className={box}>
        <div className="flex flex-wrap gap-2">
          <Link href="/mall/my?tab=cs" className="rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-700">문의·요청</Link>
          <MallLogoutButton className="rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-700">로그아웃</MallLogoutButton>
        </div>
      </section>
    </div>
  );
}
