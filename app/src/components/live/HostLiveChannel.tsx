"use client";
// 파트너·에이전시 › 라이브 커머스 (2026-12-08, K 라이브 박스)
//  - 방송실(동시 방송 수만큼)에 들어가 셀러 라이브 스튜디오와 같은 화면으로 방송을 만들고 진행한다. 방송마다 진행 셀러를 고른다(없어도 됨).
//  - 채널 상품 담기: 모든 방송실에 똑같이 담긴다.
//  - 소속 셀러 설정: 개인 방송 허용(기본값 + 셀러별) · 진행 셀러 출연 수수료(기본값 + 셀러별)
import AppDownload from "@/components/seller/klive/AppDownload";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { hostRoomPath } from "@/lib/live/roomClient";
import { Loader2, Package, Radio, Receipt, Search, Store, Users } from "lucide-react";
import { useAppDialog } from "@/components/shared/AppDialog";
import PointDebtBanner from "@/components/shared/PointDebtBanner";
import LiveRoomLinks from "./LiveRoomLinks";
import LiveRoomTitle from "./LiveRoomTitle";
import LiveSellerAvatar from "./LiveSellerAvatar";

type HostType = "PARTNER" | "AGENCY";
type Slot = {
  slotNo: number;
  roomTitle: string;
  sellerId: string;
  locked: boolean;
  live: { id: string; title: string; status: string; shareCode: string; platform: string | null; startedAt: string | null; scheduledAt: string | null } | null;
  appearSeller: { sellerId: string; shopName: string; slug: string; image: string } | null;
};
type SellerRow = { sellerId: string; shopName: string; slug: string; shopLogo: string | null; personalLive: boolean; personalLiveOwn: boolean | null; appearRate: number; appearRateOwn: number | null; liveNow: boolean };
type Settings = { maxConcurrent: number; personalLiveDefault: boolean; appearRateDefault: number };
type Overview = { ready: boolean; host: { hostType: HostType; hostId: string; name: string }; settings?: Settings; slots?: Slot[]; sellers?: SellerRow[] };
type Product = { id: string; name: string; image: string | null; basePrice: number; source: "HQ" | "PARTNER"; partnerName: string | null; added: boolean; pending: boolean };

const card = "rounded-2xl border border-gray-200 bg-white p-4 sm:p-5";
const btn = "inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold disabled:opacity-50";
const PRIMARY = "bg-[#0050c8] text-white hover:bg-[#0046b0]";
const SOFT = "bg-[#e8f1ff] text-[#0050c8] ring-1 ring-inset ring-[#c9dcfb] hover:bg-[#d9e8ff]";
const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;

async function call(method: string, query = "", body?: unknown) {
  const r = await fetch(`/api/live-channel/host${query}`, body ? { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "처리하지 못했어요.");
  return j;
}

/** 출연 수수료 계산 안내 — 파트너·에이전시 화면에서 같은 문장을 쓴다 */
export function AppearanceFeeGuide({ hostType }: { hostType: HostType }) {
  return (
    <div className="rounded-xl bg-[#f5f8ff] p-3.5 text-[13px] leading-relaxed text-gray-700" data-testid="appear-fee-guide">
      <p className="font-bold text-gray-900">진행 셀러 출연 수수료는 이렇게 계산해요</p>
      <ul className="mt-1.5 list-disc space-y-1 pl-4">
        <li>
          <b>출연 수수료 = 채널 순이익 × 출연 수수료 %</b> (주문할 때의 %로 고정돼요. 나중에 %를 바꿔도 지난 주문은 그대로예요)
        </li>
        <li>
          <b>채널 순이익 = 셀러가 이 상품을 팔았다면 받았을 몫 − 플랫폼 수수료(판매가의 5.5%)</b>
          {hostType === "PARTNER"
            ? " (셀러 몫은 '소속 파트너 정산 몫'으로 나누기 전 금액 기준, 본사 추가 수수료 3%는 빼고 계산)"
            : " (파트너가 공급한 상품이면 '상품 공급 파트너 몫(상품 값)'을 뺀 셀러 몫 기준)"}
        </li>
        <li>예) 30,000원 상품, 셀러 몫 9,000원 → 플랫폼 수수료 30,000 × 5.5% = 1,650원 → 순이익 7,350원 → 출연 수수료 10%면 735원</li>
        <li>플랫폼 수수료(판매가의 5.5%)는 셀러 개인 방송이면 셀러가, 채널 방송이면 {hostType === "PARTNER" ? "파트너" : "에이전시"}가 내요. 채널 방송 매출은 {hostType === "PARTNER" ? "파트너" : "에이전시"} 것이고 진행 셀러는 출연 수수료만 받아요.</li>
        <li className="text-gray-600">
          &lsquo;파트너 몫&rsquo;은 두 가지예요. <b>소속 파트너 정산 몫</b>은 소속 셀러 매출에서 파트너가 나눠 받는 몫이고, <b>상품 공급 파트너 몫(상품 값)</b>은 파트너가 공급한 상품을 팔았을 때 파트너에게 가는 상품 값이에요.
        </li>
        <li>출연 수수료는 셀러 화면 대시보드·정산·출금에 &lsquo;파트너·에이전시 채널 출연 수수료&rsquo;로 따로 보이고, 셀러의 다른 수입과 같은 정산 확정일에 함께 지급돼요. 주문이 취소되면 빠지고, 부분취소는 그만큼 줄어요.</li>
      </ul>
    </div>
  );
}

export default function HostLiveChannel({ hostType }: { hostType: HostType }) {
  const { appAlert } = useAppDialog();
  const [d, setD] = useState<Overview | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [products, setProducts] = useState<Product[] | null>(null);
  const [q, setQ] = useState("");
  const [defRate, setDefRate] = useState("");
  const load = useCallback(async () => {
    try {
      const j: Overview = await call("GET");
      setD(j);
      if (j.settings) setDefRate(String(j.settings.appearRateDefault));
      setErr("");
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);
  const loadProducts = useCallback(async (query = "") => {
    try {
      const j = await call("GET", `?products=1&q=${encodeURIComponent(query)}`);
      setProducts(j.products ?? []);
    } catch (e) {
      appAlert((e as Error).message);
    }
  }, [appAlert]);
  useEffect(() => {
    load();
  }, [load]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      appAlert((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [entering, setEntering] = useState("");
  const enter = (slot: Slot, studio = false) => {
    if (pending || slot.locked) return;
    setEntering(studio ? "studio" : slot.sellerId);
    startTransition(() => router.push(hostRoomPath(hostType, slot.sellerId, studio ? "shop" : "live")));
  };

  if (err) return <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{err}</p>;
  if (!d) return <p className="text-sm text-gray-500">불러오는 중…</p>;
  const who = hostType === "PARTNER" ? "파트너" : "에이전시";
  if (!d.ready)
    return (
      <div className={card}>
        <h2 className="text-lg font-bold text-gray-900">라이브 커머스</h2>
        <p className="mt-2 text-sm text-amber-700">라이브 채널 기능을 준비하고 있어요. 최고관리자가 DB 준비를 마치면 바로 쓸 수 있어요.</p>
      </div>
    );
  const s = d.settings!;
  // 최고관리자가 정한 수만큼만 보인다(그보다 번호가 큰 방송실은 방송 중일 때만 끝날 때까지 보인다 — 서버에서 거른다)
  const slots = d.slots ?? [];
  const sellers = d.sellers ?? [];

  return (
    <div className="space-y-4" data-testid="host-live-channel">
      {/* 채널 지갑 미납·방송 중 남은 시간(2026-12-19) */}
      <PointDebtBanner showRemaining />
      <div className={card}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <Radio className="h-5 w-5 shrink-0 text-[#0050c8]" />
            <h2 className="text-lg font-bold text-gray-900">라이브 커머스 · {d.host.name} 채널</h2>
          </div>
          <AppDownload />
        </div>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-gray-600">
          <li>
            방송실 <b>{s.maxConcurrent}개</b>에서 동시에 따로 방송할 수 있어요(방송마다 진행 셀러·상품·송출이 따로예요). 동시 방송 수는 최고관리자가 정해요.
          </li>
          <li>[방송실 들어가기]를 누르면 현재 대시보드에서 선택한 방송실이 열려요. 방송을 만들 때 소속 셀러 중 진행 셀러를 고르고(없어도 돼요), 끝나면 위쪽 [채널로 돌아가기]를 눌러요.</li>
          <li>
            채널 방송 매출은 {who} 것이고 플랫폼 수수료(판매가의 5.5%)도 {who}가 내요.{" "}
            {hostType === "PARTNER" ? "본사 공급 상품을 팔면 본사 추가 수수료 3%가 붙고, 에이전시 수수료 2%는 붙지 않아요." : "에이전시 채널 매출에는 파트너 몫과 에이전시 수수료 2%가 붙지 않아요."}
          </li>
          <li>자체 송출(IVS) 포인트는 방송실 모두가 채널 포인트 하나를 함께 써요.</li>
          <li>한 셀러는 동시에 방송 하나에만 나올 수 있어요(개인 방송·다른 채널 출연 포함).</li>
        </ul>
      </div>

      <div className={card} data-testid="host-live-studio">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Store className="h-5 w-5 text-[#0050c8]" />
            <h3 className="text-base font-bold text-gray-900">채널 스튜디오</h3>
          </div>
          <button className={`${btn} ${PRIMARY}`} disabled={!slots[0] || (pending && entering === "studio")} onClick={() => enter(slots[0], true)} data-testid="host-live-studio-open">
            {pending && entering === "studio" ? "여는 중…" : "채널 스튜디오 열기"}
          </button>
        </div>
        <p className="mt-1.5 text-[13px] leading-relaxed text-gray-600">
          채널 공식 샵(채널당 하나)·알림톡·숏폼, 그리고 채널 연동·AI 챗봇·구매 알림 스티커·라이브 사이트 설정을 여기서 한 번만 정하면 모든 방송실에 똑같이 적용돼요. 방송실 1이 채널 스튜디오예요.
          다른 방송실의 샵 주소로 들어오면 공식 샵으로 넘어가고, 알림톡 비용은 채널 알림톡 잔액 하나에서 나가요.
        </p>
      </div>

      <div className={card}>
        <h3 className="flex items-center gap-2 text-base font-bold text-slate-900"><Radio size={18} className="text-[#0050c8]" />방송실 <span className="rounded-md bg-blue-50 px-2 py-1 text-xs text-blue-700">{slots.length}개</span></h3>
        <p className="mt-1 text-xs leading-5 text-gray-600">방송실마다 대문과 시청 주소가 따로 있어요. 새 라이브를 시작하면 같은 주소에서 방송만 바뀝니다.</p>
        <div className="mt-3 grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {slots.map((sl) => (
            <div key={sl.slotNo} className={`flex min-w-0 flex-col rounded-xl border p-3.5 ${sl.live?.status === "LIVE" ? "border-rose-300 bg-rose-50/40" : "border-gray-200"}`} data-testid="host-live-slot">
              <div className="flex items-center justify-between">
                <p className="text-sm font-bold text-gray-900">방송실 {sl.slotNo}{sl.slotNo > s.maxConcurrent ? " (방송 끝나면 숨겨져요)" : ""}</p>
                {sl.locked ? (
                  <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[11px] text-gray-500">사용 안 함</span>
                ) : sl.live?.status === "LIVE" ? (
                  <span className="rounded bg-rose-500 px-1.5 py-0.5 text-[11px] font-bold text-white">방송 중</span>
                ) : sl.live ? (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] text-amber-800">예정</span>
                ) : (
                  <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[11px] text-gray-500">비어 있음</span>
                )}
              </div>
              {!sl.locked && <LiveRoomTitle roomId={sl.sellerId} title={sl.roomTitle} onSaved={roomTitle =>
                setD(prev => prev && ({ ...prev, slots: prev.slots?.map(item => item.sellerId === sl.sellerId ? { ...item, roomTitle } : item) }))} />}
              <div className="mb-2 mt-2 flex flex-1 items-center gap-2 border-t border-gray-100 pt-2">
                {sl.appearSeller && <LiveSellerAvatar appear={sl.appearSeller} className="h-9 w-9 shrink-0 ring-1 ring-slate-200" />}
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-gray-800" title={sl.live?.title}>{sl.live ? sl.live.title : "만든 방송이 없어요"}</p>
                  {sl.live && <p className="truncate text-xs text-gray-500">진행 셀러 {sl.appearSeller?.shopName || "없음"}</p>}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button className={`${btn} ${SOFT} min-h-9 !px-2 !text-[13px]`}
                  disabled={sl.locked || (pending && entering === sl.sellerId)}
                  aria-busy={pending && entering === sl.sellerId} onClick={() => enter(sl)} data-testid="host-live-enter">
                  {pending && entering === sl.sellerId ? <><Loader2 size={14} className="animate-spin" />입장 중…</> : "방송실 들어가기"}
                </button>
                {!sl.locked && <LiveRoomLinks roomId={sl.sellerId} roomNo={sl.slotNo} card compact />}
              </div>
            </div>
          ))}
        </div>
      </div>

      <ChannelOrders slotNos={slots.map((x) => x.slotNo)} />

      <div className={card}>
        <div className="flex items-center gap-2">
          <Package className="h-5 w-5 text-[#0050c8]" />
          <h3 className="text-base font-bold text-gray-900">채널 상품 담기</h3>
        </div>
        <p className="mt-1 text-[13px] text-gray-600">
          {hostType === "PARTNER" ? "우리 파트너 상품 + 본사 공급 상품" : "본사 공급 상품 + 소속 승인된 파트너의 상품"}을 담을 수 있어요. 담은 상품은 모든 방송실에서 방송에 올릴 수 있어요(셀러 개인 상품 담기와는 따로예요).
        </p>
        <div className="mt-3 flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input className="h-10 w-full rounded-xl border border-gray-300 pl-9 pr-3 text-sm outline-none focus:border-[#0050c8]" placeholder="상품 이름" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && loadProducts(q)} />
          </div>
          <button className={`${btn} ${SOFT}`} onClick={() => loadProducts(q)} data-testid="host-live-products-load">
            {products ? "검색" : "상품 불러오기"}
          </button>
        </div>
        {products && (
          <ul className="mt-3 max-h-[420px] divide-y divide-gray-100 overflow-y-auto rounded-xl border border-gray-100">
            {products.length === 0 && <li className="p-3 text-sm text-gray-500">담을 수 있는 상품이 없어요.</li>}
            {products.map((p) => (
              <li key={p.id} className="flex items-center gap-3 p-2.5" data-testid="host-live-product">
                {p.image ? <img src={p.image} alt="" className="h-10 w-10 rounded-lg object-cover" /> : <div className="h-10 w-10 rounded-lg bg-gray-100" />}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-gray-900">{p.name}</p>
                  <p className="text-[12px] text-gray-500">
                    {won(p.basePrice)} · {p.source === "HQ" ? "본사 공급" : `${p.partnerName} 상품`}
                    {p.pending && <span className="ml-1 text-amber-700">(상품 주인 승인 대기)</span>}
                  </p>
                </div>
                <button
                  className={`${btn} ${p.added ? "border border-gray-300 text-gray-700" : PRIMARY}`}
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await call("PATCH", "", { action: "products", ...(p.added ? { remove: [p.id] } : { add: [p.id] }) });
                      await loadProducts(q);
                    })
                  }
                >
                  {p.added ? "빼기" : "담기"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className={card}>
        <div className="flex items-center gap-2">
          <Users className="h-5 w-5 text-[#0050c8]" />
          <h3 className="text-base font-bold text-gray-900">소속 셀러 · 개인 방송 허용 · 출연 수수료</h3>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-gray-200 p-3">
            <p className="text-sm font-semibold text-gray-900">개인 방송 허용 (기본값)</p>
            <p className="mt-0.5 text-[12px] text-gray-500">셀러별로 따로 정하면 셀러별 값이 우선이에요. 파트너·에이전시 중 한 곳이라도 끄면 그 셀러는 자기 채널에서 방송할 수 없어요.</p>
            <div className="mt-2 flex gap-1.5">
              {[true, false].map((v) => (
                <button
                  key={String(v)}
                  className={`${btn} ${s.personalLiveDefault === v ? PRIMARY : "border border-gray-300 text-gray-700"}`}
                  disabled={busy}
                  onClick={() => run(async () => { await call("PATCH", "", { action: "defaults", personalLiveDefault: v }); await load(); })}
                  data-testid={`host-live-personal-default-${v ? "on" : "off"}`}
                >
                  {v ? "허용" : "막기"}
                </button>
              ))}
            </div>
          </div>
          <div className="rounded-xl border border-gray-200 p-3">
            <p className="text-sm font-semibold text-gray-900">출연 수수료 (기본값)</p>
            <p className="mt-0.5 text-[12px] text-gray-500">채널 순이익의 몇 %를 진행 셀러에게 줄지 정해요. 셀러별 값이 우선이에요.</p>
            <div className="mt-2 flex items-center gap-1.5">
              <input className="h-10 w-24 rounded-xl border border-gray-300 px-3 text-sm" inputMode="decimal" value={defRate} onChange={(e) => setDefRate(e.target.value)} data-testid="host-live-rate-default" />
              <span className="text-sm text-gray-600">%</span>
              <button className={`${btn} ${SOFT}`} disabled={busy} onClick={() => run(async () => { await call("PATCH", "", { action: "defaults", appearRateDefault: defRate }); await load(); })}>
                저장
              </button>
            </div>
          </div>
        </div>
        <div className="mt-3">
          <AppearanceFeeGuide hostType={hostType} />
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b border-gray-200 text-left text-[12px] text-gray-500">
                <th className="py-2">셀러</th>
                <th className="py-2">개인 방송</th>
                <th className="py-2">출연 수수료</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {sellers.length === 0 && (
                <tr>
                  <td colSpan={3} className="py-3 text-gray-500">소속 셀러가 아직 없어요.</td>
                </tr>
              )}
              {sellers.map((r) => (
                <SellerSettingRow key={r.sellerId} r={r} busy={busy} def={s} onSave={(body) => run(async () => { await call("PATCH", "", { action: "seller", sellerId: r.sellerId, ...body }); await load(); })} />
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function SellerSettingRow({ r, busy, def, onSave }: { r: SellerRow; busy: boolean; def: Settings; onSave: (b: Record<string, unknown>) => void }) {
  const [rate, setRate] = useState(r.appearRateOwn == null ? "" : String(r.appearRateOwn));
  useEffect(() => setRate(r.appearRateOwn == null ? "" : String(r.appearRateOwn)), [r.appearRateOwn]);
  const plValue = r.personalLiveOwn == null ? "" : r.personalLiveOwn ? "on" : "off";
  return (
    <tr data-testid="host-live-seller">
      <td className="py-2">
        <p className="font-semibold text-gray-900">{r.shopName}</p>
        {r.liveNow && <p className="text-[11px] text-rose-600">지금 방송 중</p>}
      </td>
      <td className="py-2">
        <select
          className="h-9 rounded-lg border border-gray-300 px-2 text-sm"
          value={plValue}
          disabled={busy}
          onChange={(e) => onSave({ personalLive: e.target.value === "" ? null : e.target.value === "on" })}
        >
          <option value="">기본값 따름({def.personalLiveDefault ? "허용" : "막기"})</option>
          <option value="on">허용</option>
          <option value="off">막기</option>
        </select>
        <p className="mt-0.5 text-[11px] text-gray-500">지금: {r.personalLive ? "허용" : "막힘"}</p>
      </td>
      <td className="py-2">
        <div className="flex items-center gap-1">
          <input className="h-9 w-20 rounded-lg border border-gray-300 px-2 text-sm" inputMode="decimal" placeholder={`기본 ${def.appearRateDefault}`} value={rate} onChange={(e) => setRate(e.target.value)} />
          <span className="text-[12px] text-gray-500">%</span>
          <button className="rounded-lg px-2 py-1 text-[12px] font-semibold text-[#0050c8] hover:bg-[#e8f1ff]" disabled={busy} onClick={() => onSave({ appearRate: rate.trim() === "" ? null : rate })}>
            저장
          </button>
        </div>
        <p className="mt-0.5 text-[11px] text-gray-500">적용: {r.appearRate}%{r.appearRateOwn == null ? " (기본값)" : ""}</p>
      </td>
    </tr>
  );
}

// ── 채널 주문(2026-12-08 2차) — 모든 방송실 주문을 한 화면에서, 주문마다 어느 방송실·어느 방송·진행 셀러인지 ──
type OrderRow = {
  orderId: string;
  orderNumber: string;
  createdAt: string;
  slotNo: number;
  liveTitle: string | null;
  liveCode: string | null;
  appearSeller: string | null;
  buyerName: string;
  productNames: string[];
  amount: number;
  status: string;
  paymentStatus: string;
  deliveryStatus: string | null;
};
const ORDER_STATUS: Record<string, string> = {
  PENDING: "결제 대기",
  PAID: "결제 완료",
  CONFIRMED: "주문 확인",
  SHIPPING: "배송 중",
  DELIVERED: "배송 완료",
  CANCELLED: "취소",
  REFUND_REQUESTED: "환불 요청",
  REFUNDED: "환불",
};

function ChannelOrders({ slotNos }: { slotNos: number[] }) {
  const [slot, setSlot] = useState<string>("");
  const [rows, setRows] = useState<OrderRow[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let alive = true;
    setRows(null);
    call("GET", `?orders=1${slot ? `&slot=${slot}` : ""}`)
      .then((j) => alive && (setRows(j.orders ?? []), setErr("")))
      .catch((e) => alive && setErr((e as Error).message));
    return () => {
      alive = false;
    };
  }, [slot]);
  return (
    <div className={card} data-testid="host-live-orders">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Receipt className="h-5 w-5 text-[#0050c8]" />
          <h3 className="text-base font-bold text-gray-900">채널 주문</h3>
        </div>
        <select className="h-9 rounded-lg border border-gray-300 px-2 text-sm" value={slot} onChange={(e) => setSlot(e.target.value)} data-testid="host-live-orders-slot">
          <option value="">모든 방송실</option>
          {slotNos.map((n) => (
            <option key={n} value={String(n)}>
              방송실 {n}
            </option>
          ))}
        </select>
      </div>
      <p className="mt-1 text-[12px] text-gray-500">모든 방송실 주문을 한 화면에서 봐요. 주문마다 어느 방송실·어느 방송에서, 누가 진행할 때 들어왔는지 함께 보여요. 배송·취소 처리는 각 방송실의 주문 관리에서 해요.</p>
      {err ? (
        <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{err}</p>
      ) : !rows ? (
        <p className="mt-3 text-sm text-gray-500">불러오는 중…</p>
      ) : rows.length === 0 ? (
        <p className="mt-3 text-sm text-gray-500">아직 채널 주문이 없어요.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-gray-200 text-left text-[12px] text-gray-500">
                <th className="py-2">주문일</th>
                <th className="py-2">방송실</th>
                <th className="py-2">방송</th>
                <th className="py-2">진행 셀러</th>
                <th className="py-2">상품</th>
                <th className="py-2 text-right">금액</th>
                <th className="py-2">상태</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map((o) => (
                <tr key={o.orderId} data-testid="host-live-order">
                  <td className="py-2 text-[12px] text-gray-600">
                    {new Date(o.createdAt).toLocaleString("ko-KR", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}
                    <p className="text-[11px] text-gray-400">{o.orderNumber}</p>
                  </td>
                  <td className="py-2">방송실 {o.slotNo}</td>
                  <td className="max-w-[180px] truncate py-2">
                    {o.liveCode ? (
                      <a className="text-[#0050c8] hover:underline" href={`/live/${o.liveCode}`} target="_blank" rel="noreferrer">
                        {o.liveTitle || "방송"}
                      </a>
                    ) : (
                      <span className="text-gray-400">방송 밖 주문</span>
                    )}
                  </td>
                  <td className="py-2">{o.appearSeller ?? <span className="text-gray-400">없음</span>}</td>
                  <td className="max-w-[200px] truncate py-2">{o.productNames.join(", ")}</td>
                  <td className="py-2 text-right font-semibold">{won(o.amount)}</td>
                  <td className="py-2 text-[12px]">{ORDER_STATUS[o.status] ?? o.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
