/**
 * 역할별 이름과 첫 화면 (로그인 화면의 getDashboardPath 와 같은 기준 + 총판).
 * 서버·클라이언트 어디서나 쓸 수 있도록 "use client" 파일이 아닌 여기에 둔다.
 */
export const ROLE_HOME: Record<string, { label: string; href: string; cta: string }> = {
  GROUP_SELLER: { label: "공동구매 셀러", href: "/group-seller", cta: "셀러 대시보드로 가기" },
  BUYER: { label: "구매회원", href: "/", cta: "홈으로 가기" },
  SELLER: { label: "라이브 셀러", href: "/seller", cta: "셀러 스튜디오로 가기" },
  BRAND_ADMIN: { label: "브랜드", href: "/brand", cta: "브랜드 관리로 가기" },
  MIDDLE_ADMIN: { label: "파트너", href: "/middle", cta: "관리 화면으로 가기" },
  NODE: { label: "총판", href: "/node", cta: "총판 관리로 가기" },
  SUPER_ADMIN: { label: "최고관리자", href: "/admin", cta: "관리자 화면으로 가기" },
};

export function roleHome(role: unknown) {
  return ROLE_HOME[String(role ?? "")] ?? ROLE_HOME.BUYER;
}

// 정상 로그인과 임시 비밀번호 변경 직후에 같은 계정의 업무 화면으로 복귀한다.
export async function signedInHome(role: string) {
  if (role === "BUYER") {
    const agency = await fetch("/api/agency/me?scope=login", { cache: "no-store" })
      .then(response => response.ok ? response.json() : null).catch(() => null);
    if (agency?.isAgency) return "/agency";
  }
  return roleHome(role).href;
}
