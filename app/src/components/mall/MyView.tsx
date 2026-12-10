"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { won } from "@/lib/mall/format";
import type { MallOrderView } from "@/lib/mall/orderView";
import { MALL_CS_STATUS_LABEL, MALL_CS_TYPE_LABEL } from "@/lib/mall/orderView";
import { CrewCaptainPanel, CrewHomePanel, CrewInfoPanel, CrewRecentPanel } from "./CrewMyPanels";

type Me = {
  member: {
    entryType: string;
    captainShopName: string | null;
    inviteCode: string;
    pointBalance: number;
    discountRate: number;
  } | null;
  invited: number;
  pendingPoints: number;
  cs: {
    id: string;
    type: string;
    title: string;
    content: string;
    status: string;
    adminMemo: string | null;
    orderNumber: string | null;
    createdAt: string;
  }[];
  ledger: {
    id: string;
    delta: number;
    balanceAfter: number;
    reason: string;
    memo: string | null;
    createdAt: string;
  }[];
};
const REASON: Record<string, string> = {
  EARN: "적립",
  USE: "주문 사용",
  REFUND: "취소 환급",
  REVOKE: "반품 회수",
  ADJUST: "조정",
  EXPIRE: "유효기간 만료",
};
// 2026-11-24 크루 마이페이지 고도화: 홈 · 주문 · 포인트 · 내 캡틴·알림 · 최근 본 상품 · 문의 · 내 정보
const TABS = [
  { key: "home", label: "홈" },
  { key: "orders", label: "주문·배송" },
  { key: "points", label: "포인트" },
  { key: "captain", label: "내 셀러·알림" },
  { key: "recent", label: "최근 본 상품" },
  { key: "cs", label: "문의·요청" },
  { key: "info", label: "내 정보" },
];

export default function MyView({
  userName,
  demo,
}: {
  userName: string;
  crewPointRate?: number;
  crewDiscountRate?: number;
  demo: boolean;
}) {
  const sp = useSearchParams();
  const router = useRouter();
  const tab = TABS.some((t) => t.key === sp?.get("tab"))
    ? sp?.get("tab")!
    : "home";
  const [me, setMe] = useState<Me | null>(null);
  const [orders, setOrders] = useState<MallOrderView[] | null>(null);
  const [error, setError] = useState("");
  const payFail = sp?.get("payFail");

  useEffect(() => {
    fetch("/api/mall/me").then(async (r) => {
      const d = await r.json();
      r.ok ? setMe(d) : setError(d.error);
    });
    fetch("/api/mall/orders").then(async (r) => {
      const d = await r.json();
      r.ok ? setOrders(d.orders) : setOrders([]);
    });
  }, []);

  if (error)
    return (
      <p className="py-20 text-center text-sm text-gray-500">
        {demo
          ? "미리보기에서는 마이페이지 데이터가 없어요. 개발 DB 연결 후 확인할 수 있어요."
          : error}
      </p>
    );
  if (!me)
    return (
      <p className="py-20 text-center text-sm text-gray-400">불러오는 중…</p>
    );
  if (!me.member)
    return (
      <div className="py-20 text-center">
        <p className="text-lg font-bold">아직 K 브랜드몰 회원이 아니에요</p>
        <Link
          href="/mall/join"
          className="mt-5 inline-block rounded-xl bg-[#0050c8] px-5 py-3 text-sm font-bold text-white"
        >
          코드 입력하고 등록하기
        </Link>
      </div>
    );
  const m = me.member;
  const hasPoints = m.pointBalance !== 0 || me.ledger.length > 0;


  return (
    <div>
      <div className="rounded-3xl bg-gradient-to-br from-[#0050c8] to-[#1f66d6] p-5 text-white md:p-7">
        <p className="text-sm text-white/80">{userName}님</p>
        <p className="mt-0.5 text-lg font-bold">
          {m.entryType === "SELLER"
            ? `${m.captainShopName ?? "셀러"} 크루`
            : m.entryType === "CREW"
              ? "초대 크루"
              : m.entryType === "SELF"
                ? "셀러 본인 구매"
                : "일반 회원"}
          {m.discountRate > 0 && (
            <span className="ml-2 rounded-full bg-[#ffd2d7] px-2 py-0.5 align-middle text-xs font-bold text-[#c2185b]">
              회원가 {m.discountRate}%
            </span>
          )}
        </p>
        {m.entryType === "SELLER" && m.captainShopName && (
          <p className="mt-2 text-xs leading-relaxed text-white/85" data-testid="my-captain">
            내 셀러 · <b className="text-white">{m.captainShopName}</b> — 구매하면 셀러에게 적립돼요. 내 셀러는 다른 셀러를 구독하면 30일에 한 번 바꿀 수 있어요(다음 주문부터).
          </p>
        )}
        <div className="mt-5 grid grid-cols-2 gap-2 text-center">
          {hasPoints ? (
            <Stat
              label="보유 포인트"
              value={`${m.pointBalance.toLocaleString()}P`}
            />
          ) : (
            <Stat label="회원 등급" value={m.entryType === "SELF" ? "셀러" : "크루"} />
          )}
          <Stat label="회원 할인" value={`${m.discountRate}%`} />
        </div>
      </div>
      {(me as { demo?: boolean }).demo && (
        <p className="mt-4 rounded-xl bg-[#eff5ff] px-4 py-3 text-xs font-medium text-[#0050c8]">
          미리보기 예시 데이터예요. 개발 DB가 연결되면 실제 주문·포인트·문의가 보여요.
        </p>
      )}
      {payFail && (
        <p className="mt-4 rounded-xl bg-[#fff0f2] px-4 py-3 text-sm font-semibold text-[#c2185b]">
          결제가 완료되지 않았어요: {payFail}
        </p>
      )}

      {/* 2026-11-24 모바일: 가로 스크롤 대신 2줄(4칸) 버튼 / PC: 밑줄 탭 */}
      <div className="mt-6 grid grid-cols-4 gap-1.5 md:flex md:gap-1 md:border-b md:border-gray-100" role="tablist" aria-label="마이페이지 메뉴">
        {/* 셀러 본인은 '내 셀러' 탭 없음. 크루는 할인만 받고 포인트·출금이 없으므로 받은 포인트(관리자 지급 등)가 있을 때만 '포인트' 탭 (2026-11-25) */}
        {TABS.filter((t) => !(t.key === "captain" && m.entryType === "SELF") && !(t.key === "points" && !hasPoints)).map((t) => (
          <button
            key={t.key}
            onClick={() => router.replace(`/mall/my?tab=${t.key}`)}
            role="tab"
            aria-selected={tab === t.key}
            className={`flex min-h-[44px] items-center justify-center rounded-xl border px-1 py-2 text-center text-[13px] font-semibold leading-tight break-keep md:min-h-0 md:whitespace-nowrap md:rounded-none md:border-0 md:border-b-2 md:px-4 md:py-3 md:text-sm ${tab === t.key ? "border-[#0050c8] bg-[#0050c8] text-white md:bg-transparent md:text-[#0050c8]" : "border-gray-200 bg-white text-gray-600 md:border-transparent md:bg-transparent md:text-gray-500"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "home" && <CrewHomePanel onTab={(t) => router.replace(`/mall/my?tab=${t}`)} />}
      {tab === "captain" && <CrewCaptainPanel />}
      {tab === "recent" && <CrewRecentPanel />}
      {tab === "info" && <CrewInfoPanel />}

      {tab === "orders" && (
        <ul className="divide-y divide-gray-100">
          {orders === null && (
            <li className="py-10 text-center text-sm text-gray-400">
              불러오는 중…
            </li>
          )}
          {orders?.length === 0 && (
            <li className="py-16 text-center text-sm text-gray-500">
              주문 내역이 없어요.
            </li>
          )}
          {orders?.map((o) => (
            <li key={o.id}>
              <Link
                href={`/mall/my/orders/${o.id}`}
                className="flex items-center justify-between gap-3 py-4"
              >
                <div className="min-w-0">
                  <p className="text-xs text-gray-500">
                    {new Date(o.createdAt).toLocaleDateString("ko-KR")} ·{" "}
                    {o.orderNumber}
                  </p>
                  <p className="mt-0.5 truncate text-sm font-medium text-gray-900">
                    {o.items[0]?.productName}
                    {o.items.length > 1 ? ` 외 ${o.items.length - 1}건` : ""}
                  </p>
                  <p className="mt-0.5 text-sm font-bold">
                    {won(o.finalAmount)}
                    {o.pointUsed > 0 && (
                      <span className="ml-1 text-xs font-normal text-gray-500">
                        + {o.pointUsed.toLocaleString()}P
                      </span>
                    )}
                  </p>
                </div>
                <StatusChip status={o.status} label={o.statusLabel} />
              </Link>
            </li>
          ))}
        </ul>
      )}

      {tab === "points" && (
        <div>
          <p className="mt-4 text-xs leading-relaxed text-gray-500">
            포인트는 이벤트 등으로 지급돼요. 1P = 1원, K 브랜드몰에서만 쓸
            수 있고 현금으로 바꿀 수 없어요.
          </p>
          <ul className="mt-3 divide-y divide-gray-100">
            {me.ledger.length === 0 && (
              <li className="py-12 text-center text-sm text-gray-500">
                포인트 내역이 없어요.
              </li>
            )}
            {me.ledger.map((l) => (
              <li
                key={l.id}
                className="flex items-center justify-between py-3.5 text-sm"
              >
                <div>
                  <p className="font-medium text-gray-900">
                    {REASON[l.reason] ?? l.reason}
                  </p>
                  <p className="text-xs text-gray-500">
                    {new Date(l.createdAt).toLocaleString("ko-KR")}
                    {l.memo ? ` · ${l.memo}` : ""}
                  </p>
                </div>
                <div className="text-right">
                  <p
                    className={`font-bold ${l.delta > 0 ? "text-[#0050c8]" : "text-gray-900"}`}
                  >
                    {l.delta > 0 ? "+" : ""}
                    {l.delta.toLocaleString()}P
                  </p>
                  <p className="text-xs text-gray-400">
                    잔액 {l.balanceAfter.toLocaleString()}P
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {tab === "cs" && (
        <div className="mt-4">
          <p className="text-xs text-gray-500">
            주문 관련 취소·반품·교환은 주문 상세에서 요청해 주세요. K 라이브 박스가
            접수해 본사에 전달하고 결과를 알려 드려요.
          </p>
          <ul className="mt-3 divide-y divide-gray-100">
            {me.cs.length === 0 && (
              <li className="py-12 text-center text-sm text-gray-500">
                요청 내역이 없어요.
              </li>
            )}
            {me.cs.map((c) => (
              <li key={c.id} className="py-4 text-sm">
                <div className="flex items-center justify-between">
                  <p className="font-medium">
                    [{MALL_CS_TYPE_LABEL[c.type] ?? c.type}] {c.title}
                  </p>
                  <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700">
                    {MALL_CS_STATUS_LABEL[c.status] ?? c.status}
                  </span>
                </div>
                <p className="mt-1 whitespace-pre-line text-gray-600">
                  {c.content}
                </p>
                {c.adminMemo && (
                  <p className="mt-2 rounded-lg bg-[#eff5ff] px-3 py-2 text-gray-800">
                    답변: {c.adminMemo}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-white/10 px-2 py-3">
      <p className="text-[11px] text-white/75">{label}</p>
      <p className="mt-0.5 text-base font-bold">{value}</p>
    </div>
  );
}

export function StatusChip({
  status,
  label,
}: {
  status: string;
  label: string;
}) {
  const cls =
    status === "CANCELLED" || status === "RETURNED"
      ? "bg-gray-100 text-gray-600"
      : status === "PENDING"
        ? "bg-[#fff0f2] text-[#c2185b]"
        : status === "CONFIRMED"
          ? "bg-[#0050c8] text-white"
          : "bg-[#eff5ff] text-[#0050c8]";
  return (
    <span
      className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${cls}`}
    >
      {label}
    </span>
  );
}
