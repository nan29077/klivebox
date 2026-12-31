import { firstParams } from "@/lib/firstParams";
import { redirect } from "next/navigation";
import JoinView from "@/components/mall/JoinView";
import { getMallRates, getViewer } from "@/lib/mall/server";
import { prisma } from "@/lib/prisma";
import { subscriptionMismatchForCode } from "@/lib/mall/subscriptionMatch";
import SubscriptionMismatchView from "@/components/buyer/SubscriptionMismatchView";

export const dynamic = "force-dynamic";
export default async function MallJoin({
  searchParams,
}: {
  searchParams: { code?: string; next?: string };
}) {
  searchParams = firstParams(searchParams);
  const [viewer, rates] = await Promise.all([getViewer(), getMallRates()]);
  const m = viewer.member;
  // 이메일 가입 때 적은 휴대폰 번호를 문자 인증 칸에 미리 채운다(다시 입력하지 않게)
  const myPhone = viewer.user && !m
    ? ((await prisma.user.findUnique({ where: { id: viewer.user.id }, select: { phone: true } }).catch(() => null))?.phone ?? "")
    : "";
  const next = searchParams.next?.startsWith("/mall")
    ? searchParams.next
    : "/mall";
  // 코드·쿠폰 링크(/mall/j/코드, /mall/join?code=)로 들어왔는데 이미 등록된 계정(셀러 본인 구매·셀러 크루·초대 크루)이면
  // 등록할 것이 없으므로 크루 혜택 화면에 머물지 않고 바로 몰 홈으로 보낸다 (2026-11-25)
  // ?crew= 표시로 홈에서 "이미 등록되어 있어요" 안내를 한 번 띄운다
  // 2026-11-28 구독한 셀러(A)가 아닌 셀러(B)의 쿠폰·코드면 바로 쓰지 않고 안내 → 회원이 B로 구독을 바꾸면 이 화면으로 돌아와 적용
  const code = (searchParams.code ?? "").slice(0, 32);
  const mismatch = code && viewer.user && m?.entryType !== "SELF" ? await subscriptionMismatchForCode(prisma, viewer.user.id, code) : null;
  if (mismatch) {
    const here = `/mall/join?${new URLSearchParams({ code, ...(searchParams.next ? { next } : {}) })}`;
    return <SubscriptionMismatchView info={mismatch} returnTo={here} switchBase="/mall/subscribe/switch" browseHref="/mall" />;
  }
  if (searchParams.code && m && m.entryType !== "NONE")
    redirect(next + (next.includes("?") ? "&" : "?") + "crew=" + (m.entryType === "SELF" ? "seller" : "member"));
  return (
    <div className="mall-container mall-join-page">
      <section className="mall-join-intro">
        <p className="mall-eyebrow">WELCOME TO THE CREW</p>
        <h1>
          좋은 취향이 모이는 곳,
          <br />
          K 브랜드몰 크루.
        </h1>
        <p>
          셀러에게 받은 초대 코드로 시작하는 나만의 쇼핑.
          <br />
          일상의 좋은 선택을 특별한 혜택으로 만나보세요.
        </p>
      </section>
      <div className="mall-join-form">
        <JoinView
          initialCode={(searchParams.code ?? "").slice(0, 32)}
          loggedIn={!!viewer.user}
          initialPhone={myPhone}
          next={next}
          rates={rates}
          member={
            m
              ? {
                  entryType: m.entryType,
                  discountRate: m.discountRate,
                  label:
                    m.entryType === "SELLER"
                      ? (m.captainShopName ?? "셀러") + " 크루"
                      : m.entryType === "CREW"
                        ? "초대 크루"
                        : m.entryType === "SELF"
                          ? "셀러 본인 구매"
                          : "일반 회원",
                }
              : null
          }
        />
      </div>
    </div>
  );
}
