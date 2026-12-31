import { firstParams } from "@/lib/firstParams";
import { redirect } from "next/navigation";
import MallLoginView from "@/components/account/MallLoginView";
import { getSessionUser } from "@/lib/mall/server";
import { listTestAccounts, testLoginAllowed, testLoginStatus, testRoleLabel } from "@/lib/testLogin";
import { ensureTestAccounts } from "@/lib/testAccounts";
import { MALL_NAME, MIDDLE_LABEL } from "@/lib/accountLabels";
import { MALL_LOGIN_LIMITED } from "@/lib/mall/loginScope";

export const dynamic = "force-dynamic";

// 몰 로그인 화면 (2026-11-22): 이메일 로그인 / 코드 가입·계정 가입 신청 안내 / 테스트 계정(개발 환경만)
export default async function MallLogin({ searchParams }: { searchParams: { callbackUrl?: string } }) {
  searchParams = firstParams(searchParams);
  const raw = searchParams.callbackUrl;
  const explicit = Boolean(raw?.startsWith("/") && !raw.startsWith("//"));
  const cb = explicit ? raw! : "/mall";
  const user = await getSessionUser();
  if (user) redirect(cb);
  // 실서버 포함 테스트 계정을 준비한다(MALL_TEST_ACCOUNTS=0 이면 계정도 안 만들고 버튼도 안 나온다)
  if (testLoginAllowed()) await ensureTestAccounts();
  const all = (await listTestAccounts()).map((t) => ({ ...t, roleLabel: t.roleLabel ?? testRoleLabel(t.role) }));
  // K 라이브 박스·K 브랜드몰(2026-11-23): 몰 테스트 버튼은 캡틴·크루(+승인 대기 캡틴 신청자)만(2026-11-24 파트너 제외). 최고관리자는 K 라이브 박스 로그인(OTP) 안내
  const tests = MALL_LOGIN_LIMITED
    ? all
        .filter((t) => t.roleLabel === "인플루언서" || t.roleLabel === "구매자" || t.roleLabel === "승인 대기") // 2026-11-24 몰 셀러 버튼은 1개(몰에서 가입한 셀러). 본 사이트 셀러 테스트는 본 사이트 로그인에서
        .map((t) =>
          // 기본 테스트 계정 이름만 캡틴·크루로 바꿔 보여 준다(관리자가 직접 붙인 이름은 그대로)
          t.roleLabel === "인플루언서"
            ? { ...t, label: t.label === "테스트 인플루언서" ? "테스트 셀러" : t.label, roleLabel: "셀러" }
            : t.roleLabel === "구매자"
              ? { ...t, label: t.label === "테스트 구매자(쿠폰 가입)" ? "테스트 크루" : t.label, roleLabel: "크루(구매자)" }
              : t,
        )
    : all;
  // 개발 환경에서 버튼을 못 쓰면 이유를 보여 준다(운영에서는 status.show=false → 아무것도 안 나옴)
  const status = await testLoginStatus();
  const testNotice = status.show && tests.length === 0 ? status.reason ?? "테스트 계정을 준비하지 못했어요. 서버 로그를 확인해 주세요." : null;
  return (
    <div className="mall-container py-8 md:py-12">
      <MallLoginView callbackUrl={cb} explicitCallback={explicit} mallName={MALL_NAME} middleLabel={MIDDLE_LABEL} tests={tests} testNotice={testNotice} />
    </div>
  );
}
