import "server-only";

import { getAgencyLinkForUser } from "@/lib/agencyAccount";
import { auth } from "@/lib/auth";
import { roleHome } from "@/lib/roleHome";

export type LandingAccount = { href: string; label: string; signedIn: boolean };

export async function getLandingAccount(): Promise<LandingAccount> {
  const session = await auth();
  if (!session?.user) return { href: "/auth/login", label: "로그인", signedIn: false };
  if (session.user.role === "BUYER") {
    if (await getAgencyLinkForUser(session.user.id)) {
      return { href: "/agency", label: "대시보드", signedIn: true };
    }
    return { href: "/my", label: "마이페이지", signedIn: true };
  }
  return { href: roleHome(session.user.role).href, label: "대시보드", signedIn: true };
}
