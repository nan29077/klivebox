import { z } from "zod";
import {
  DEFAULT_VIDEO_BANNERS,
  upgradeLegacyLanding,
  HOME_VIDEO_SLIDES,
  MAX_HOME_BANNERS,
} from "./home-video";
import { BANNER_PRESET_IDS } from "./banner-presets";
import { LANDING_AUTO_KEYS, METRIC_FORMATS } from "./metricAuto";

export const DESIGNS = [
  {
    id: "A",
    name: "시네마 스튜디오",
    description: "어두운 사진 위의 흰 문구와 연핑크 버튼",
  },
  {
    id: "B",
    name: "아이보리 카탈로그",
    description: "아이보리 반투명 카드와 명조체",
  },
  {
    id: "C",
    name: "로즈 에디토리얼",
    description: "연핑크 반투명 카드와 중앙 정렬",
  },
  {
    id: "D",
    name: "네이비 룩북",
    description: "네이비 그라데이션과 선명한 제목",
  },
  {
    id: "E",
    name: "올리브 매거진",
    description: "올리브 그라데이션과 부드러운 곡선",
  },
] as const;
export type Design = (typeof DESIGNS)[number]["id"];
const text = z.string().trim().max(2000);
const short = z.string().trim().max(160);
export function safeUrl(value: string): boolean {
  if (value === "") return true;
  if (/[\\\u0000-\u0020\u007f]/.test(value) || /%0[ad]/i.test(value))
    return false;
  if (value.startsWith("/") && !value.startsWith("//")) return true;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}
const url = z
  .string()
  .trim()
  .max(2000)
  .refine(safeUrl, "사이트 내부 경로 또는 https 주소를 입력하세요.");
const requiredUrl = url.refine(Boolean, "주소를 입력하세요.");
const button = z.object({ label: short.min(1), href: requiredUrl }).strict();
const slide = z
  .object({
    id: z.enum(["beauty", "fashion", "food"]),
    enabled: z.boolean(),
    eyebrow: short,
    title: short.min(1),
    description: text,
    desktopVideo: url,
    mobileVideo: url,
    desktopImage: url,
    mobileImage: url,
    buttons: z.array(button).length(2),
  })
  .strict();
export const DEFAULT_HOME_METRICS = [
  { value: "200+", label: "함께하는 브랜드" },
  { value: "2,000+", label: "판매 가능한 상품" },
  { value: "100+", label: "이용 셀러" },
];
export const DEFAULT_HOME_FEATURES = [
  {
    title: "고유번호 문자주문",
    description: "셀러별 고유번호를 홍보하고 고객 문자로 주문 접수",
  },
  { title: "동시 송출", description: "한 번의 방송을 여러 채널로" },
  {
    title: "맞춤 플랫폼 무료",
    description: "셀러에게 맞는 라이브 커머스 플랫폼",
  },
];
export const schemas = {
  design: z.enum(["A", "B", "C", "D", "E"]),
  landing: z.preprocess(
    upgradeLegacyLanding,
    z
      .object({
        autoPlay: z.boolean(),
        interval: z.number().int().min(3).max(15),
        banners: z
          .array(
            z
              .object({
                id: z.enum(HOME_VIDEO_SLIDES.map((s) => s.id)),
                enabled: z.boolean(),
                preset: z.enum(["A", "B", "C", "D", "E"]),
                title: z.string().trim().min(1).max(65),
                description: z.string().trim().max(120),
                eyebrow: short.default("LIVE COMMERCE, ALL TOGETHER"),
                videoEnabled: z.boolean().default(false),
                desktopVideo: url.default(""),
                mobileVideo: url.default(""),
                videoPoster: url.default(""),
                mobileVideoPoster: url.default(""),
                desktopImage: url,
                mobileImage: url,
                // 아주 넓은 PC 화면(가로:세로 약 2.1:1 이상)용 사진. 예전 저장값에는 없으므로 기본값 "".
                wideImage: url.default(""),
                desktopPreset: z
                  .enum(["auto", "legacy", ...BANNER_PRESET_IDS])
                  .default("auto"),
                widePreset: z
                  .enum(["auto", "desktop", ...BANNER_PRESET_IDS])
                  .default("auto"),
                buttons: z.array(button).min(1).max(2),
              })
              .strict(),
          )
          .min(3)
          .max(MAX_HOME_BANNERS)
          .refine(
            (items) =>
              new Set(items.map((item) => item.id)).size === items.length,
            "배너 종류가 중복됩니다.",
          )
          .refine(
            (items) => items.some((item) => item.enabled),
            "최소 한 개의 배너를 노출하세요.",
          ),
        // 2026-12-04 수동/자동 선택: mode·autoKey·format 은 선택 칸(없으면 수동) — 예전 저장값도 그대로 통과
        metrics: z
          .array(
            z
              .object({
                value: short.min(1),
                label: short.min(1),
                mode: z.enum(["manual", "auto"]).optional(),
                autoKey: z.enum(LANDING_AUTO_KEYS).optional(),
                format: z.enum(METRIC_FORMATS).optional(),
              })
              .strict(),
          )
          .length(3),
        metricsNote: short,
      })
      .strict(),
  ),
  navigation: z
    .object({
      items: z
        .array(
          z
            .object({
              label: short.min(1),
              href: requiredUrl,
              enabled: z.boolean(),
            })
            .strict(),
        )
        .min(1)
        .max(6)
        .refine(
          (items) => items.some((item) => item.enabled),
          "최소 한 개의 메뉴를 노출하세요.",
        ),
    })
    .strict(),
  home: z
    .object({
      metrics: z
        .array(z.object({ value: short.min(1), label: short.min(1) }).strict())
        .length(3)
        .default(DEFAULT_HOME_METRICS),
      metricsNote: short.default(""),
      features: z
        .array(z.object({ title: short.min(1), description: short }).strict())
        .length(3)
        .default(DEFAULT_HOME_FEATURES),
      slides: z
        .array(slide)
        .length(3)
        .refine(
          (items) => items.map((s) => s.id).join(",") === "beauty,fashion,food",
          "메인 순서를 확인하세요.",
        )
        .refine(
          (items) => items.some((s) => s.enabled),
          "최소 한 장을 노출하세요.",
        ),
    })
    .strict(),
  logo: z
    .object({
      izbeauUrl: requiredUrl,
      sellerLightUrl: requiredUrl,
      sellerDarkUrl: requiredUrl,
    })
    .strict(),
  showroom: z
    .object({
      title: short.min(1),
      intro: text,
      spaces: z
        .array(
          z
            .object({
              id: z
                .string()
                .regex(/^[a-z0-9-]+$/)
                .max(60),
              title: short.min(1),
              region: short,
              description: text,
              image: requiredUrl,
              video: url,
              photos: z
                .array(url)
                .max(12)
                .transform((items) => items.filter(Boolean)),
              enabled: z.boolean(),
            })
            .strict(),
        )
        .max(30)
        .refine(
          (spaces) => new Set(spaces.map((s) => s.id)).size === spaces.length,
          "공간 ID가 중복됩니다.",
        ),
    })
    .strict(),
  company: z
    .object({
      title: short.min(1),
      intro: text,
      image: requiredUrl,
      pdf: url,
      sections: z
        .array(z.object({ title: short.min(1), description: text }).strict())
        .max(8),
    })
    .strict(),
  partner: z
    .object({
      sellerTitle: short.min(1),
      sellerDescription: text,
      sellerLink: requiredUrl,
      brandTitle: short.min(1),
      brandDescription: text,
      brandLink: requiredUrl,
    })
    .strict(),
  footer: z
    .object({
      notice: text,
      links: z.array(button).length(4),
    })
    .strict(),
  // 브랜드 상품(샵) 페이지: 노출 방식·가격 표시 방식·추천(메인 노출) 상품
  catalog: z
    .object({
      title: short.min(1),
      lead: short,
      mode: z.enum(["all", "featured"]),
      priceMode: z.enum(["product", "supply", "commission"]),
      guestNotice: short,
      featuredIds: z
        .array(z.string().regex(/^[A-Za-z0-9_-]{6,40}$/))
        .max(200)
        .refine(
          (ids) => new Set(ids).size === ids.length,
          "같은 상품이 중복되었습니다.",
        ),
    })
    .strict(),
};
export type Section = keyof typeof schemas;
export type SiteConfig = { [K in Section]: z.infer<(typeof schemas)[K]> };
export const SETTING_KEYS: Record<Section, string> = {
  landing: "izbeau.home.banners.v2",
  navigation: "izbeau.navigation.v2",
  design: "izbeau.design.active",
  home: "izbeau.home.slides",
  logo: "izbeau.logo",
  showroom: "izbeau.showroom",
  company: "izbeau.company",
  partner: "izbeau.partner",
  footer: "izbeau.footer",
  catalog: "izbeau.catalog",
};
export const SECTIONS = Object.keys(SETTING_KEYS) as Section[];
export const DEFAULTS: SiteConfig = {
  design: "E",
  landing: {
    autoPlay: true,
    interval: 12,
    banners: DEFAULT_VIDEO_BANNERS,
    metrics: DEFAULT_HOME_METRICS,
    metricsNote: "",
  },
  navigation: {
    items: [
      { label: "브랜드 상품", href: "/products", enabled: true },
      { label: "쇼룸", href: "/showroom", enabled: true },
      { label: "이용안내", href: "/about#features", enabled: true },
      { label: "회사소개", href: "/about", enabled: true },
    ],
  },
  home: {
    metrics: DEFAULT_HOME_METRICS,
    metricsNote: "",
    features: DEFAULT_HOME_FEATURES,
    slides: [
      {
        id: "beauty",
        enabled: true,
        eyebrow: "LIVE COMMERCE PARTNER PLATFORM",
        title: "라이브 커머스의 시작,\nK 라이브 박스에서",
        description:
          "상품 소싱부터 방송, 주문과 정산까지.\n셀러의 라이브 비즈니스를 한 곳에서 연결합니다.",
        desktopVideo: "",
        mobileVideo: "",
        desktopImage: "",
        mobileImage: "",
        buttons: [
          { label: "셀러로 가입", href: "/partners/seller" },
          { label: "브랜드 상품 보기", href: "/products" },
        ],
      },
      {
        id: "fashion",
        enabled: true,
        eyebrow: "CURATED PRODUCTS · READY-TO-LIVE SPACES",
        title: "상품도, 방송할 공간도.\n한 번에 준비하세요.",
        description:
          "브랜드 상품 큐레이션\n쇼룸·방송 공간\n방송 준비를 한 곳에서",
        desktopVideo: "",
        mobileVideo: "",
        desktopImage: "",
        mobileImage: "",
        buttons: [
          { label: "브랜드 상품 보기", href: "/products" },
          { label: "쇼룸 둘러보기", href: "/showroom" },
        ],
      },
      {
        id: "food",
        enabled: true,
        eyebrow: "BUILT FOR SELLERS",
        title: "방송에만 집중하세요.\n운영은 더 간편하게.",
        description:
          "문자 주문서와 동시 송출까지.\n셀러 맞춤 라이브 커머스 플랫폼을 무료로 제공합니다.",
        desktopVideo: "",
        mobileVideo: "",
        desktopImage: "",
        mobileImage: "",
        buttons: [
          { label: "무료로 시작하기", href: "/partners/seller" },
          { label: "플랫폼 알아보기", href: "/about" },
        ],
      },
    ],
  },
  logo: {
    izbeauUrl: "/klivebox/mark.svg",
    sellerLightUrl: "/klivebox/logo-light.svg",
    sellerDarkUrl: "/klivebox/logo-dark.svg",
  },
  showroom: {
    title: "쇼룸",
    intro:
      "브랜드 상품을 직접 살펴보고 라이브 방송을 준비하는 공간을 소개합니다.",
    spaces: [],
  },
  company: {
    title: "브랜드와 셀러가 만나는 곳",
    intro:
      "K 라이브 박스는 브랜드 상품을 셀러의 라이브 방송과 연결하는 파트너 플랫폼입니다.",
    image: "/klivebox/brand.webp",
    pdf: "",
    sections: [
      {
        title: "우리의 비전",
        description:
          "좋은 상품과 신뢰할 수 있는 셀러가 만나 함께 성장하는 커머스를 만듭니다.",
      },
      {
        title: "브랜드에서 방송까지",
        description:
          "브랜드가 상품을 등록하면 셀러는 채널에 맞는 상품을 고르고 방송을 준비합니다.",
      },
      {
        title: "방송 이후에도",
        description:
          "주문과 결제, 판매 실적과 정산까지 이어지는 업무를 한 곳에서 관리합니다.",
      },
    ],
  },
  partner: {
    sellerTitle: "셀러",
    sellerDescription: "방송할 상품을 고르고\n라이브를 시작하세요.",
    sellerLink: "/seller-apply",
    brandTitle: "브랜드",
    brandDescription: "셀러와 함께 새로운 고객에게\n상품을 소개하세요.",
    brandLink: "/support/contact",
  },
  footer: {
    notice:
      "K 라이브 박스는 통신판매중개자로서 상품 정보 및 거래에 대한 책임은 판매자에게 있습니다.",
    links: [
      { label: "서비스 이용약관", href: "/support/terms" },
      { label: "개인정보처리방침", href: "/support/privacy" },
      { label: "배송 안내", href: "/support/shipping" },
      { label: "교환·반품 안내", href: "/support/shipping#returns" },
    ],
  },
  catalog: {
    title: "브랜드 상품",
    lead: "내 채널에 맞는 브랜드 상품을 골라보세요.",
    mode: "all",
    priceMode: "product",
    guestNotice: "셀러로 로그인하면 라이브 판매가와 공급가를 볼 수 있어요.",
    featuredIds: [],
  },
};
export function decodeSettings(
  values: Record<string, string | undefined>,
): SiteConfig {
  const result = { ...DEFAULTS } as SiteConfig;
  for (const section of SECTIONS) {
    const raw = values[SETTING_KEYS[section]];
    if (!raw) continue;
    try {
      const parsed = schemas[section].safeParse(JSON.parse(raw));
      if (parsed.success) Object.assign(result, { [section]: parsed.data });
    } catch {
      /* 이전 또는 손상된 설정은 섹션 기본값을 사용한다. */
    }
  }
  return result;
}
export function designImage(design: Design, index: number, mobile = false) {
  return `/izbeau/${design}/${mobile ? "phone" : "wide"}-${index}.webp`;
}
