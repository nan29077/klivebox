"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Loader2, ShieldCheck } from "lucide-react";
import CouponArtwork from "./CouponArtwork";
import { MALL_NAME } from "@/lib/accountLabels";
import type { CouponDesign } from "@/lib/mall/coupon-design";
import "./coupon-studio.css";
type Coupon = {
  token: string;
  design: CouponDesign;
  issuerName: string;
  discountRate: number;
  expiresAt: string;
  status: string;
};
export default function CouponLanding({ token }: { token: string }) {
  const [data, setData] = useState<Coupon | null>(null),
    [error, setError] = useState(""),
    [origin, setOrigin] = useState("");
  useEffect(() => {
    let alive = true;
    setOrigin(window.location.origin);
    const load = async () => {
      try {
        const r = await fetch("/api/mall/coupon/" + encodeURIComponent(token), {
          cache: "no-store",
        });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        if (alive) setData(d);
      } catch (e) {
        if (alive)
          setError((e as Error).message || "쿠폰을 불러오지 못했어요.");
      }
    };
    load();
    return () => {
      alive = false;
    };
  }, [token]);
  return (
    <section
      className={
        "coupon-studio coupon-landing " +
        (MALL_NAME.includes("바이브릭스") ? "coupon-warm" : "")
      }
    >
      <div className="coupon-eyebrow">A PRIVATE INVITATION</div>
      <h1>당신을 위한 초대가 도착했어요</h1>
      {error ? (
        <p className="coupon-error" role="alert">
          {error}
        </p>
      ) : !data ? (
        <p className="coupon-note">
          <Loader2 className="coupon-spin" aria-hidden /> 쿠폰을 불러오는
          중이에요.
        </p>
      ) : (
        <>
          <CouponArtwork
            url={
              origin
                ? origin + "/mall/coupon/" + encodeURIComponent(data.token)
                : undefined
            }
            value={{
              ...data.design,
              brand: MALL_NAME,
              issuer: data.issuerName,
              discountRate: data.discountRate,
              expiresAt: data.expiresAt,
            }}
          />
          <div className="coupon-privacy">
            <ShieldCheck aria-hidden />
            <p>
              지정된 수신자만 인증한 휴대폰 번호로 한 번 등록할 수 있어요.
              이미지는 전달할 수 있어도 다른 분은 등록할 수 없어요.
            </p>
          </div>
          {data.status === "ACTIVE" ? (
            <Link
              className="coupon-btn coupon-btn-primary"
              href={"/mall/j/" + encodeURIComponent(data.token)}
            >
              내 쿠폰 등록하기 <ArrowRight aria-hidden />
            </Link>
          ) : (
            <>
              <p className="coupon-note" role="status">
                {data.status === "USED"
                  ? "이미 등록한 쿠폰이에요. 등록한 계정으로 로그인해 쇼핑해 주세요."
                  : "등록 기간이 끝났거나 원본 코드가 중지된 쿠폰이에요. 발급자에게 확인해 주세요."}
              </p>
              {/* 다음 할 일 버튼 (2026-11-25) */}
              {data.status === "USED" ? (
                <Link className="coupon-btn coupon-btn-primary" href="/mall/login?callbackUrl=%2Fmall" data-testid="coupon-used-login">
                  로그인하고 쇼핑하기 <ArrowRight aria-hidden />
                </Link>
              ) : null}
              <Link className="coupon-btn" href="/mall" data-testid="coupon-home">
                {MALL_NAME} 둘러보기
              </Link>
            </>
          )}
        </>
      )}
    </section>
  );
}
