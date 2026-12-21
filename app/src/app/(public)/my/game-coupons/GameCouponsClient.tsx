"use client";

import BackLink from "@/components/shared/BackLink";
import { Icon } from "@/components/shared/Icon";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";

interface GameCoupon {
  id: string;
  code: string;
  discountType: string;
  discountValue: number;
  minOrderAmount: number;
  gameTitle: string;
  sellerId: string;
  sellerName: string;
  sellerSlug: string | null;
  usedAt: string | null;
  expiresAt: string;
  status: "available" | "used" | "expired";
}

type Filter = "available" | "used" | "expired";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "available", label: "사용 가능" },
  { key: "used", label: "사용 완료" },
  { key: "expired", label: "만료됨" },
];

export default function GameCouponsClient({
  wins,
  claim,
  page,
  more,
}: {
  page: number;
  more: boolean;
  claim: { id: string; title: string; shop: string } | null;
  wins: { id: string; title: string; prize: string; date: string; done: boolean; coupons: number }[];
}) {
  const [coupons, setCoupons] = useState<GameCoupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>("available");
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/my/game-coupons", { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          setCoupons(data.coupons || []);
        }
      } catch {
        /* ignore */
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const copy = (code: string) => {
    navigator.clipboard?.writeText(code).then(() => {
      setCopied(code);
      setTimeout(() => setCopied(null), 1500);
    });
  };

  const counts = {
    available: coupons.filter((c) => c.status === "available").length,
    used: coupons.filter((c) => c.status === "used").length,
    expired: coupons.filter((c) => c.status === "expired").length,
  };
  const filtered = coupons.filter((c) => c.status === filter);

  const discountLabel = (c: GameCoupon) =>
    c.discountType === "PERCENT" ? `${c.discountValue}%` : `${c.discountValue.toLocaleString()}원`;

  const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("ko-KR");

  return (
    <div className="animate-fade-in pb-8">
      {/* 헤더 */}
      <div className="bg-gradient-to-br from-brand-100 via-white to-pink-100 px-4 pt-5 pb-6">
        <div className="flex items-center gap-2">
          <BackLink fallback="/my" className="p-1 -ml-1 text-gray-800 hover:text-gray-900">
            <Icon name="ArrowRight" size={20} className="rotate-180" />
          </BackLink>
          <h1 className="text-lg font-bold text-gray-900 flex items-center gap-1.5">
            <Icon name="Gift" size={18} /> 게임 당첨 내역
          </h1>
        </div>
        <p className="text-xs text-gray-800/70 mt-1 ml-7">당첨 경품과 발급된 쿠폰을 확인하세요</p>
      </div>

      {claim && <ClaimCard claim={claim} />}
      {(wins.length > 0 || page > 1) && (
        <details
          open={page > 1 || undefined}
          className="mx-4 mt-4 mb-7 rounded-2xl border border-brand-100 bg-white p-4 text-sm text-brand-950"
        >
          <summary className="cursor-pointer font-bold">게임 당첨 내역 · {page}페이지</summary>
          {wins.map((w) => (
            <div key={w.id} className="mt-3 border-t border-blue-50 pt-3">
              <b>{w.title}</b> · {w.date}
              <p>
                {w.prize || "게임 당첨"} {w.done ? " · 지급 완료" : " · 지급 확인 전"}{" "}
                {w.coupons > 0 && " · 쿠폰 " + w.coupons + "장"}
              </p>
            </div>
          ))}
          <nav aria-label="당첨 내역 페이지" className="mt-3 flex justify-between font-bold text-brand-700">
            {page > 1 && <Link href={"/my/game-coupons?page=" + (page - 1)}>이전 페이지</Link>}
            {more && (
              <Link className="ml-auto" href={"/my/game-coupons?page=" + (page + 1)}>
                다음 페이지
              </Link>
            )}
          </nav>
        </details>
      )}
      {/* 필터 탭 */}
      <div className="px-4 -mt-3">
        <div className="bg-white rounded-xl border border-gray-100 p-1 flex">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`flex-1 py-2 rounded-lg text-xs font-bold transition-colors ${
                filter === f.key ? "bg-brand-600 text-white tone-on" : "text-gray-400 hover:text-gray-600"
              }`}
            >
              {f.label}
              <span className="ml-1 text-[10px]">{counts[f.key]}</span>
            </button>
          ))}
        </div>
      </div>

      {/* 목록 */}
      <div className="px-4 mt-4 space-y-3">
        {loading ? (
          <div className="flex items-center justify-center py-16 text-gray-300">
            <Loader2 size={24} className="animate-spin" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <Icon name="Coupon" size={40} strokeWidth={1.5} className="mx-auto mb-2 opacity-30" />
            <p className="text-xs">
              {filter === "available"
                ? "사용 가능한 게임 쿠폰이 없습니다."
                : filter === "used"
                  ? "사용한 쿠폰이 없습니다."
                  : "만료된 쿠폰이 없습니다."}
            </p>
          </div>
        ) : (
          filtered.map((c) => {
            const dim = c.status !== "available";
            return (
              <div
                key={c.id}
                className={`relative bg-white rounded-2xl border overflow-hidden ${
                  dim ? "border-gray-100 opacity-70" : "border-brand-100"
                }`}
              >
                <div className="flex">
                  {/* 좌측 할인 */}
                  <div
                    className={`w-24 shrink-0 flex flex-col items-center justify-center py-4 ${
                      dim ? "bg-gray-100" : "bg-brand-50"
                    }`}
                  >
                    <div className={`flex items-center ${dim ? "text-gray-400" : "text-brand-600"}`}>
                      {c.discountType === "PERCENT" ? (
                        <Icon name="Discount" size={16} />
                      ) : (
                        <Icon name="Wallet" size={16} />
                      )}
                    </div>
                    <p className={`text-lg font-black ${dim ? "text-gray-400" : "text-brand-600"}`}>
                      {discountLabel(c)}
                    </p>
                    <p className="text-[10px] text-gray-400">할인</p>
                  </div>

                  {/* 우측 정보 */}
                  <div className="flex-1 min-w-0 p-3.5">
                    <div className="flex items-center gap-1.5 mb-1">
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full flex items-center gap-0.5 ${
                          c.status === "available"
                            ? "bg-emerald-50 text-emerald-600"
                            : c.status === "used"
                              ? "bg-gray-100 text-gray-500"
                              : "bg-red-50 text-red-500"
                        }`}
                      >
                        {c.status === "available" ? (
                          <>
                            <Icon name="Check" size={10} /> 사용 가능
                          </>
                        ) : c.status === "used" ? (
                          <>
                            <Icon name="Clock" size={10} /> 사용 완료
                          </>
                        ) : (
                          <>
                            <Icon name="Close" size={10} /> 만료됨
                          </>
                        )}
                      </span>
                    </div>
                    <p className="text-[13px] font-bold text-gray-900 truncate">{c.gameTitle}</p>
                    <p className="text-[11px] text-gray-500 flex items-center gap-1 mt-0.5">
                      <Icon name="Store" size={11} /> {c.sellerName} 전용
                    </p>
                    {c.minOrderAmount > 0 && (
                      <p className="text-[11px] text-gray-400 mt-0.5">
                        {c.minOrderAmount.toLocaleString()}원 이상 구매 시
                      </p>
                    )}

                    {/* 코드 + 만료 */}
                    <div className="flex items-center justify-between mt-2 gap-2">
                      <button
                        onClick={() => copy(c.code)}
                        disabled={dim}
                        className={`inline-flex items-center gap-1 text-[11px] font-mono font-bold px-2 py-1 rounded-md border ${
                          dim
                            ? "border-gray-100 text-gray-400 cursor-default"
                            : "border-brand-100 bg-brand-50/50 text-brand-700 hover:bg-brand-50"
                        }`}
                      >
                        {copied === c.code ? <Icon name="Check" size={11} /> : <Icon name="Copy" size={11} />}
                        {c.code}
                      </button>
                      <span className="text-[10px] text-gray-400 shrink-0">~{fmtDate(c.expiresAt)}</span>
                    </div>
                  </div>
                </div>

                {/* 샵으로 이동 */}
                {c.status === "available" && c.sellerSlug && (
                  <Link
                    href={`/shop/${c.sellerSlug}`}
                    className="block text-center py-2.5 bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold transition-colors"
                  >
                    이 셀러 샵에서 사용하기
                  </Link>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

function ClaimCard({ claim }: { claim: { id: string; title: string; shop: string } }) {
  const [code, setCode] = useState(""),
    [message, setMessage] = useState(""),
    [busy, lock] = useState(false);
  async function issue() {
    lock(true);
    setMessage("");
    try {
      const res = await fetch("/api/my/game-claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: claim.id, agreed: true }),
      });
      const data = await res.json();
      if (!res.ok) throw Error(data.error);
      setCode(data.code);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      lock(false);
    }
  }
  return (
    <section className="m-4 rounded-2xl bg-brand-50 p-5 text-sm text-brand-950">
      <h2 className="font-bold">
        {claim.shop} · {claim.title} 당첨 확인
      </h2>
      <p className="my-3">
        판매자가 회원을 확인하면 경품 지급을 위해 이름, 연락처, 수령인과 배송지 정보가 해당 판매자에게
        제공됩니다. 원하지 않으면 번호를 발급하지 않아도 됩니다. 이 경우 지급이 제한될 수 있어요.
      </p>
      {code && (
        <p>
          판매자에게만 전달하세요. 10분 동안 유효합니다.
          <strong className="my-2 block select-all font-mono text-xl">{code}</strong>
        </p>
      )}
      <button disabled={busy} onClick={issue} className="rounded-xl bg-brand-600 p-3 text-white">
        {code ? "새 번호 발급" : "동의하고 회원 확인 번호 받기"}
      </button>
      <p role="status">{message}</p>
    </section>
  );
}
