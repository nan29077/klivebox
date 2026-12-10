"use client";
import { useEffect, useState } from "react";
import { schemas, type Design, type SiteConfig } from "@/lib/hq/config";
import type { FooterSettings } from "@/lib/settings";
import HqHome from "./HqHome";
export default function HqPreview({
  config,
  business,
  design,
}: {
  config: SiteConfig;
  business: FooterSettings;
  design: Design;
}) {
  const [draft, setDraft] = useState<SiteConfig | null>(null);
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (
        event.origin !== location.origin ||
        event.source !== window.parent ||
        event.data?.type !== "hq-preview-config"
      )
        return;
      const value = event.data.config;
      if (!value || typeof value !== "object") return;
      const result: Record<string, unknown> = {};
      for (const key of Object.keys(schemas) as (keyof typeof schemas)[]) {
        const parsed = schemas[key].safeParse(value[key]);
        if (!parsed.success) return;
        result[key] = parsed.data;
      }
      setDraft(result as SiteConfig);
    };
    window.addEventListener("message", receive);
    if (window.parent !== window)
      window.parent.postMessage(
        { type: "hq-preview-ready" },
        location.origin,
      );
    return () => window.removeEventListener("message", receive);
  }, []);
  return (
    <HqHome
      config={draft ?? config}
      business={business}
      design={draft ? undefined : design}
    />
  );
}
