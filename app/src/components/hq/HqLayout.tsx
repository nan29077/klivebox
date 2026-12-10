"use client";
import { Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import HqShell from "./HqShell";
import type { SiteConfig, Design } from "@/lib/hq/config";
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
    <HqShell config={{ ...config, design }} business={business}>
      {children}
    </HqShell>
  );
}
export default function HqLayout(props: Props) {
  return (
    <Suspense>
      <PageLayout {...props} />
    </Suspense>
  );
}
