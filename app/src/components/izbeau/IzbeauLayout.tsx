"use client";
import { Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import IzbeauShell from "./IzbeauShell";
import type { SiteConfig, Design } from "@/lib/izbeau/config";
import type { FooterSettings } from "@/lib/settings";
import "./about.css";

type Props = {
  config: SiteConfig;
  business: FooterSettings;
  children: React.ReactNode;
  preview?: boolean;
};
function PageLayout({ config, business, children, preview = false }: Props) {
  const pathname = usePathname();
  const query = useSearchParams();
  const candidate = query?.get("design");
  const design =
    preview && candidate && /^[A-E]$/.test(candidate)
      ? (candidate as Design)
      : config.design;
  if (pathname === "/") return <>{children}</>;
  return (
    <IzbeauShell config={{ ...config, design }} business={business}>
      {children}
    </IzbeauShell>
  );
}
export default function IzbeauLayout(props: Props) {
  return (
    <Suspense>
      <PageLayout {...props} />
    </Suspense>
  );
}
