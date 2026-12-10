"use client";
import { Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import type { SiteConfig, Design } from "@/lib/hq/config";
import type { FooterSettings } from "@/lib/settings";
import HqShell from "./HqShell";
import "./login.css";

type Props = {
  config: SiteConfig;
  business: FooterSettings;
  preview: boolean;
  children: React.ReactNode;
};
function Experience({ config, business, preview, children }: Props) {
  const query = useSearchParams();
  const pathname = usePathname();
  const requested = query?.get("design");
  const design =
    preview && requested && /^[A-E]$/.test(requested)
      ? (requested as Design)
      : config.design;
  return (
    <HqShell config={{ ...config, design }} business={business}>
      <main
        className={
          pathname === "/auth/login"
            ? "hq-login-main"
            : "sub-main hq-legacy hq-auth"
        }
      >
        {children}
      </main>
    </HqShell>
  );
}
export default function HqAuthLayout(props: Props) {
  return (
    <Suspense>
      <Experience {...props} />
    </Suspense>
  );
}
