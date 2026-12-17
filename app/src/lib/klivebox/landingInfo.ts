import type { CSSProperties } from "react";
import type { FooterSettings } from "@/lib/footerDefaults";

export const infoLinks = [
  { slug: "privacy", label: "개인정보처리방침", path: "/support/privacy" },
  { slug: "terms", label: "이용약관", path: "/support/terms" },
  { slug: "business-info", label: "사업자 정보", path: "/business-info" },
] as const;
export type InfoLink = (typeof infoLinks)[number];
export type InfoSlug = InfoLink["slug"];
export type LandingInfo =
  | { slug: "business-info"; business: FooterSettings }
  | { slug: "privacy" | "terms"; content: { slug: string; title: string; content: string } | null };

export function infoTitle(info: LandingInfo) {
  if (info.slug !== "business-info" && info.content?.title) return info.content.title;
  return infoLinks.find((link) => link.slug === info.slug)!.label;
}

export type InfoTheme = {
  query: string;
  paper: string;
  ink: string;
  accent: string;
  radius: number;
  dark?: boolean;
  regular?: string;
};

export const scrollTheme: InfoTheme = {
  query: "layout=scroll",
  paper: "#28251f",
  ink: "#fff9ed",
  accent: "#f3e8af",
  radius: 18,
  dark: true,
};

export function infoStyles(theme: InfoTheme) {
  return {
    "--info-paper": theme.paper,
    "--info-ink": theme.ink,
    "--info-accent": theme.accent,
    "--info-radius": theme.radius + "px",
    colorScheme: theme.dark ? "dark" : "light",
  } as CSSProperties;
}
