import type { SiteConfig } from "@/lib/izbeau/config";

type Landing = SiteConfig["landing"];
type Banner = Landing["banners"][number];

export const BANNER_TABS = {
  rotation: "노출·순서",
  copy: "문구·버튼",
  pictures: "사진",
  video: "영상",
} as const;

export type BannerTab = keyof typeof BANNER_TABS;
export type LandingEditScope =
  | { type: "metrics" }
  | { type: "rotation" }
  | { type: Exclude<BannerTab, "rotation">; bannerId: Banner["id"] };

const bannerFields = {
  copy: ["eyebrow", "title", "description", "buttons"],
  pictures: [
    "preset",
    "desktopPreset",
    "widePreset",
    "desktopImage",
    "mobileImage",
    "wideImage",
  ],
  video: [
    "videoEnabled",
    "desktopVideo",
    "mobileVideo",
    "videoPoster",
    "mobileVideoPoster",
  ],
} as const satisfies Record<string, readonly (keyof Banner)[]>;

export function applyLandingScope(
  base: Landing,
  source: Landing,
  scope: LandingEditScope,
): Landing {
  if (scope.type === "metrics") {
    return {
      ...base,
      metrics: source.metrics,
      metricsNote: source.metricsNote,
    };
  }
  if (scope.type === "rotation") {
    const byId = new Map(base.banners.map((banner) => [banner.id, banner]));
    return {
      ...base,
      autoPlay: source.autoPlay,
      interval: source.interval,
      banners: source.banners.map((banner) => ({
        ...(byId.get(banner.id) ?? banner),
        enabled: banner.enabled,
      })),
    };
  }
  const sourceBanner = source.banners.find(
    (banner) => banner.id === scope.bannerId,
  );
  if (!sourceBanner) return base;
  const patch = Object.fromEntries(
    bannerFields[scope.type].map((field) => [field, sourceBanner[field]]),
  );
  return {
    ...base,
    banners: base.banners.map((banner) =>
      banner.id === scope.bannerId ? { ...banner, ...patch } : banner,
    ),
  };
}
