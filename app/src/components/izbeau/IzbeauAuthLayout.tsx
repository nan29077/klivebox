"use client";
import { Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import type { SiteConfig, Design } from "@/lib/izbeau/config";
import type { FooterSettings } from "@/lib/settings";
import IzbeauShell from "./IzbeauShell";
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
    <IzbeauShell config={{ ...config, design }} business={business}>
      <main
        className={
          pathname === "/auth/login"
            ? "iz-login-main"
            : "sub-main iz-legacy iz-auth"
        }
      >
        {children}
      </main>
    </IzbeauShell>
  );
}
export default function IzbeauAuthLayout(props: Props) {
  return (
    <Suspense>
      <Experience {...props} />
    </Suspense>
  );
}
