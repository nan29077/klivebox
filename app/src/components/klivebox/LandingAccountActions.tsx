import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import NotificationBell from "@/components/shared/NotificationBell";
import LogoutButton from "@/components/shared/LogoutButton";
import type { LandingAccount } from "@/lib/klivebox/landingAccount";
import css from "./landing-account.module.css";

export default function LandingAccountActions({ account, dark = false }: { account: LandingAccount; dark?: boolean }) {
  return <div className={css.actions} data-header-actions data-dark={dark}>
    {account.signedIn && <NotificationBell size={18} buttonClassName={css.notification} inlineBadge/>}
    <Link className={css.access} href={account.href}>{account.label} <ArrowUpRight size={13} aria-hidden="true"/></Link>
    {account.signedIn && <LogoutButton variant="mobile" className={css.logout}/>}
  </div>;
}
