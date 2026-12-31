import { firstParams } from "@/lib/firstParams";
import { redirect } from "next/navigation";
import MallSignupView from "@/components/account/MallSignupView";
import { getSessionUser } from "@/lib/mall/server";
import { INVITE_ONLY_MESSAGE, MALL_NAME, MIDDLE_LABEL } from "@/lib/accountLabels";

export const dynamic = "force-dynamic";

// 몰 이메일 회원가입 (2026-11-22): ?mode=buyer&code=XXX (구매자) / ?mode=account (인플루언서·바이어, &code=소속코드)
export default async function MallSignup({ searchParams }: { searchParams: { mode?: string; code?: string } }) {
  searchParams = firstParams(searchParams);
  const code = (searchParams.code ?? "").toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 40);
  const mode = searchParams.mode === "account" ? "account" : "buyer";
  const user = await getSessionUser();
  // 이미 로그인한 사람: 구매자는 코드 등록 화면, 계정은 가입 신청 화면으로
  if (user) redirect(mode === "account" ? (code ? `/mall/apply?code=${code}` : "/mall/apply") : code ? `/mall/join?code=${code}` : "/mall/join");
  return (
    <div className="mall-container py-8 md:py-12">
      <MallSignupView initialMode={mode} initialCode={code} mallName={MALL_NAME} middleLabel={MIDDLE_LABEL} inviteOnlyMessage={INVITE_ONLY_MESSAGE} />
    </div>
  );
}
