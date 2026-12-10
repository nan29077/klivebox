"use client";
import type { ReactNode } from "react";
import { DESIGNS, type SiteConfig } from "@/lib/izbeau/config";
import { bannerImages } from "@/lib/izbeau/banner";
import { HOME_VIDEO_SLIDES } from "@/lib/izbeau/home-video";
import BannerPhotoPresets from "./BannerPhotoPresets";
import { BANNER_TABS, type BannerTab } from "./landingEditScope";
import {
  LANDING_AUTO_OPTIONS,
  METRIC_FORMAT_OPTIONS,
  formatMetricNumber,
  type LandingAutoKey,
  type LandingAutoValues,
  type MetricAutoFields,
  type MetricFormat,
} from "@/lib/izbeau/metricAuto";
type AutoPreview = {
  values: LandingAutoValues;
  computedAt: Record<string, string | null>;
};
type Props = {
  config: SiteConfig;
  busy: boolean;
  change: (path: (string | number)[], value: unknown) => void;
  field: (
    label: string,
    path: (string | number)[],
    value: string,
    options?: { area?: boolean; media?: boolean; accept?: string },
  ) => ReactNode;
  autoPreview?: AutoPreview;
};
// 배너 아래 숫자 한 줄의 수동/자동 선택 (2026-12-04)
// 수동: "표시 수치" 글자를 그대로 메인에 표시 / 자동: 고른 항목을 DB 에서 세어 표시(1시간마다 갱신), "표시 수치"는 예비 숫자
function MetricAutoControl({
  metric,
  busy,
  onChange,
  preview,
}: {
  metric: { label: string } & MetricAutoFields;
  busy: boolean;
  onChange: (patch: MetricAutoFields) => void;
  preview?: AutoPreview;
}) {
  const auto = metric.mode === "auto";
  const opt = LANDING_AUTO_OPTIONS.find((o) => o.key === metric.autoKey);
  const format: MetricFormat = metric.format ?? opt?.defaultFormat ?? "plain";
  const v =
    auto && metric.autoKey ? preview?.values?.[metric.autoKey] : undefined;
  const at =
    auto && metric.autoKey ? preview?.computedAt?.[metric.autoKey] : null;
  const turnAuto = () => {
    // 항목 이름과 비슷한 자동 항목을 먼저 고른다 (브랜드는 상품 연결 기준이 기본)
    const name = metric.label.replace(/\s/g, "");
    const guess =
      LANDING_AUTO_OPTIONS.find((o) =>
        name.includes(o.label.split(" (")[0].replace(/\s/g, "")),
      ) ?? LANDING_AUTO_OPTIONS[0];
    const key = metric.autoKey ?? guess.key;
    onChange({
      mode: "auto",
      autoKey: key,
      format:
        metric.format ??
        LANDING_AUTO_OPTIONS.find((o) => o.key === key)!.defaultFormat,
    });
  };
  const seg = (on: boolean) =>
    `min-h-9 px-3 py-1.5 text-xs font-semibold ${on ? "bg-slate-900 text-white" : "bg-white text-slate-500 hover:bg-slate-50"}`;
  return (
    <div className="flex flex-wrap items-center gap-2 md:col-span-2">
      <div
        className="inline-flex overflow-hidden rounded border"
        role="group"
        aria-label="표시 방식"
      >
        <button
          type="button"
          disabled={busy}
          className={seg(!auto)}
          aria-pressed={!auto}
          onClick={() => onChange({ mode: "manual" })}
        >
          수동
        </button>
        <button
          type="button"
          disabled={busy}
          className={seg(auto)}
          aria-pressed={auto}
          onClick={turnAuto}
        >
          자동
        </button>
      </div>
      {auto ? (
        <>
          <select
            className="min-h-9 min-w-0 max-w-full rounded border p-1.5 text-xs"
            value={metric.autoKey}
            disabled={busy}
            aria-label="자동 항목"
            onChange={(e) => {
              const key = e.target.value as LandingAutoKey;
              onChange({
                mode: "auto",
                autoKey: key,
                format: LANDING_AUTO_OPTIONS.find((o) => o.key === key)!
                  .defaultFormat,
              });
            }}
          >
            {LANDING_AUTO_OPTIONS.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
          <select
            className="min-h-9 min-w-0 max-w-full rounded border p-1.5 text-xs"
            value={format}
            disabled={busy}
            aria-label="숫자 표시 방식"
            onChange={(e) =>
              onChange({
                mode: "auto",
                autoKey: metric.autoKey,
                format: e.target.value as MetricFormat,
              })
            }
          >
            {METRIC_FORMAT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label} ({o.example})
              </option>
            ))}
          </select>
          <span className="text-xs text-slate-500">
            {typeof v === "number" ? (
              <>
                지금 자동 값:{" "}
                <b className="text-slate-900">
                  {formatMetricNumber(v, format)}
                </b>{" "}
                (실제 {v.toLocaleString("ko-KR")}
                {at
                  ? ` · ${new Date(at).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })} 기준`
                  : ""}
                )
              </>
            ) : v === null ? (
              <span className="text-amber-600">
                자동 계산 실패 — 메인에는 &quot;표시 수치&quot;(예비 숫자)가
                보여요
              </span>
            ) : (
              "저장 후 메인에 반영돼요"
            )}
          </span>
          {opt && (
            <span className="w-full text-[11px] text-slate-400">
              {opt.desc} · 1시간마다 새로 세요
            </span>
          )}
        </>
      ) : (
        <span className="text-xs text-slate-400">
          &quot;표시 수치&quot; 글자를 그대로 보여 줘요
        </span>
      )}
    </div>
  );
}
type Banner = SiteConfig["landing"]["banners"][number];

export function LandingEditor({
  config,
  busy,
  change,
  field,
  tab,
  bannerId,
  onTabChange,
  onBannerChange,
}: Omit<Props, "autoPreview"> & {
  tab: BannerTab;
  bannerId: Banner["id"];
  onTabChange: (tab: BannerTab) => void;
  onBannerChange: (id: Banner["id"]) => void;
}) {
  const value = config.landing;
  const selectedIndex = value.banners.findIndex(
    (banner) => banner.id === bannerId,
  );
  const index = selectedIndex < 0 ? 0 : selectedIndex;
  const banner = value.banners[index];
  const bannerLabel = (banner: Banner) =>
    HOME_VIDEO_SLIDES.find((slide) => slide.id === banner.id)?.label ??
    banner.id;

  function move(from: number, offset: number) {
    const banners = [...value.banners];
    [banners[from], banners[from + offset]] = [
      banners[from + offset],
      banners[from],
    ];
    change(["landing", "banners"], banners);
  }

  return (
    <div className="space-y-4">
      <nav
        aria-label="메인 배너 관리 탭"
        className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 sm:flex"
      >
        {Object.entries(BANNER_TABS).map(([id, label]) => (
          <button
            key={id}
            type="button"
            disabled={busy}
            aria-pressed={tab === id}
            onClick={() => onTabChange(id as BannerTab)}
            className="iz-site-tab min-h-10 rounded-lg border border-transparent px-4 text-sm font-medium text-slate-600 hover:bg-white"
          >
            {label}
          </button>
        ))}
      </nav>
      {tab === "rotation" ? (
        <>
          <fieldset className="rounded-xl border bg-white p-5">
            <legend className="px-2 font-bold">배너 전환</legend>
            <div className="flex flex-wrap items-center gap-6">
              <label className="flex gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={value.autoPlay}
                  disabled={busy}
                  onChange={(e) =>
                    change(["landing", "autoPlay"], e.target.checked)
                  }
                />
                자동 전환
              </label>
              <label className="text-sm">
                전환 시간 (초)
                <input
                  className="ml-3 w-20 rounded border p-2"
                  type="number"
                  min={3}
                  max={15}
                  value={value.interval}
                  disabled={busy}
                  onChange={(e) =>
                    change(["landing", "interval"], Number(e.target.value))
                  }
                />
              </label>
            </div>
            <p className="mt-3 text-xs text-gray-500">
              마우스 올림·키보드 조작·메뉴 열림 중에는 정지합니다. 움직임 줄이기
              설정에서는 자동 전환하지 않습니다.
            </p>
          </fieldset>
          <fieldset className="rounded-xl border bg-white p-4 sm:p-5">
            <legend className="px-2 font-bold">배너 노출 순서</legend>
            <ol className="grid gap-2 xl:grid-cols-2">
              {value.banners.map((item, position) => (
                <li
                  key={item.id}
                  className="flex items-center gap-2 rounded-lg border border-slate-200 px-2 py-1.5"
                >
                  <label className="flex min-h-10 min-w-0 flex-1 items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={item.enabled}
                      disabled={busy}
                      aria-label={bannerLabel(item) + " 노출"}
                      onChange={(event) =>
                        change(
                          ["landing", "banners", position, "enabled"],
                          event.target.checked,
                        )
                      }
                      className="h-4 w-4 shrink-0"
                    />
                    <span>
                      {position + 1}. {bannerLabel(item)}
                    </span>
                  </label>
                  <div className="flex shrink-0 gap-1">
                    <button
                      type="button"
                      aria-label={bannerLabel(item) + " 앞으로 이동"}
                      disabled={busy || position === 0}
                      onClick={() => move(position, -1)}
                      className="min-h-10 rounded-md bg-slate-100 px-2 text-xs font-semibold disabled:opacity-35"
                    >
                      앞으로
                    </button>
                    <button
                      type="button"
                      aria-label={bannerLabel(item) + " 뒤로 이동"}
                      disabled={busy || position === value.banners.length - 1}
                      onClick={() => move(position, 1)}
                      className="min-h-10 rounded-md bg-slate-100 px-2 text-xs font-semibold disabled:opacity-35"
                    >
                      뒤로
                    </button>
                  </div>
                </li>
              ))}
            </ol>
          </fieldset>
        </>
      ) : (
        <>
          <label className="block rounded-xl border border-slate-200 bg-white p-4 text-sm font-semibold sm:flex sm:items-center sm:gap-4">
            편집할 배너
            <select
              value={banner.id}
              disabled={busy}
              onChange={(event) =>
                onBannerChange(event.target.value as Banner["id"])
              }
              className="mt-2 block min-h-11 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium sm:mt-0 sm:max-w-md"
            >
              {value.banners.map((item, position) => (
                <option key={item.id} value={item.id}>
                  {position + 1}. {bannerLabel(item)}
                </option>
              ))}
            </select>
          </label>
          <fieldset
            key={tab + ":" + banner.id}
            className="min-w-0 space-y-4 rounded-xl border bg-white p-4 sm:p-5"
          >
            <legend className="px-2 font-bold">{BANNER_TABS[tab]}</legend>
            {tab === "copy" && (
              <>
                {field(
                  "영상에 표시할 상단 문구",
                  ["landing", "banners", index, "eyebrow"],
                  banner.eyebrow,
                )}
                <div className="grid gap-4 md:grid-cols-2">
                  {field(
                    "제목 (최대 65자)",
                    ["landing", "banners", index, "title"],
                    banner.title,
                    { area: true },
                  )}
                  {field(
                    "짧은 보조 문구 (최대 120자)",
                    ["landing", "banners", index, "description"],
                    banner.description,
                  )}
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  {banner.buttons.map((button, i) => (
                    <div key={i} className="space-y-3">
                      {field(
                        `버튼 ${i + 1} 이름`,
                        ["landing", "banners", index, "buttons", i, "label"],
                        button.label,
                      )}
                      {field(
                        "연결 주소",
                        ["landing", "banners", index, "buttons", i, "href"],
                        button.href,
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}
            {tab === "pictures" && (
              <>
                <div className="grid gap-4 md:grid-cols-2">
                  {field(
                    "PC 이미지 — 직접 등록하면 선택한 사진보다 우선 적용",
                    ["landing", "banners", index, "desktopImage"],
                    banner.desktopImage,
                    { media: true, accept: "image/*" },
                  )}
                  {field(
                    "모바일 이미지 — 세로 사진 권장",
                    ["landing", "banners", index, "mobileImage"],
                    banner.mobileImage,
                    { media: true, accept: "image/*" },
                  )}
                  {field(
                    "와이드 화면용 사진 — 3:1 권장, 직접 등록하면 위 선택보다 우선 적용",
                    ["landing", "banners", index, "wideImage"],
                    banner.wideImage ?? "",
                    { media: true, accept: "image/*" },
                  )}
                </div>
                <BannerPhotoPresets
                  banner={banner}
                  index={index}
                  busy={busy}
                  change={change}
                />
                <details className="rounded-lg border p-3">
                  <summary className="cursor-pointer text-sm text-slate-600">
                    이전 사진 시안 A~E 사용
                  </summary>
                  <div
                    className="grid grid-cols-2 gap-2 sm:grid-cols-5"
                    role="group"
                    aria-label={`배너 ${index + 1} 사진 프리셋`}
                  >
                    {DESIGNS.map((preset) => (
                      <button
                        type="button"
                        key={preset.id}
                        disabled={busy}
                        aria-pressed={banner.preset === preset.id}
                        onClick={() => {
                          change(
                            ["landing", "banners", index, "preset"],
                            preset.id,
                          );
                          change(
                            ["landing", "banners", index, "desktopPreset"],
                            "legacy",
                          );
                          change(
                            ["landing", "banners", index, "desktopImage"],
                            "",
                          );
                        }}
                        className={`overflow-hidden rounded-lg border-2 text-left ${banner.preset === preset.id ? "border-blue-700 bg-blue-50" : "border-gray-100"}`}
                      >
                        <img
                          className="aspect-video w-full object-cover"
                          src={
                            bannerImages({
                              ...banner,
                              desktopImage: "",
                              mobileImage: "",
                              wideImage: "",
                              desktopPreset: "legacy",
                              preset: preset.id,
                            }).desktop
                          }
                          alt=""
                        />
                        <span className="block p-2 text-xs">
                          {preset.id} · {preset.name}
                        </span>
                      </button>
                    ))}
                  </div>
                </details>
                <BannerImagePreviews banner={banner} />
              </>
            )}
            {tab === "video" && (
              <div className="space-y-3 rounded-xl border border-blue-100 bg-blue-50/40 p-4">
                <label className="flex items-center gap-2 text-sm font-semibold">
                  <input
                    type="checkbox"
                    checked={banner.videoEnabled}
                    disabled={busy}
                    onChange={(e) =>
                      change(
                        ["landing", "banners", index, "videoEnabled"],
                        e.target.checked,
                      )
                    }
                  />
                  영상 배너 사용
                </label>
                {field(
                  "PC 동영상",
                  ["landing", "banners", index, "desktopVideo"],
                  banner.desktopVideo,
                  { media: true, accept: "video/mp4" },
                )}
                {field(
                  "모바일 동영상",
                  ["landing", "banners", index, "mobileVideo"],
                  banner.mobileVideo,
                  { media: true, accept: "video/mp4" },
                )}
                {field(
                  "PC 영상 대체 이미지",
                  ["landing", "banners", index, "videoPoster"],
                  banner.videoPoster,
                  { media: true, accept: "image/*" },
                )}
                {field(
                  "모바일 영상 대체 이미지",
                  ["landing", "banners", index, "mobileVideoPoster"],
                  banner.mobileVideoPoster,
                  { media: true, accept: "image/*" },
                )}
                <p className="text-xs text-slate-500">
                  영상은 무음으로 자동 재생되며, 비활성 배너와 숨긴 창에서는
                  정지합니다. 재생하지 못하면 대체 이미지를 표시합니다. 영상
                  배너는 한 장당 최소 12초 후 전환됩니다.
                </p>
              </div>
            )}
          </fieldset>
        </>
      )}
    </div>
  );
}

function BannerImagePreviews({ banner }: { banner: Banner }) {
  const images = bannerImages(banner);
  return (
    <div className="flex flex-wrap items-start gap-4 rounded-lg bg-slate-50 p-3">
      <img
        className="max-h-24 w-40 rounded object-contain"
        src={images.desktop}
        alt="PC 배너 선택 이미지"
      />
      <img
        className="h-24 w-12 rounded object-contain"
        src={images.mobile}
        alt="모바일 배너 선택 이미지"
      />
      {images.wide && (
        <img
          className="max-h-24 w-48 rounded object-contain"
          src={images.wide}
          alt="와이드 배너 선택 이미지"
        />
      )}
      <p className="text-xs text-gray-500">
        사진 선택 확인용입니다. 실제 문구 배치는 상단의 PC·모바일 미리보기에서
        확인하세요.
      </p>
    </div>
  );
}

export function LandingMetricsEditor({
  config,
  busy,
  change,
  field,
  autoPreview,
}: Props) {
  const value = config.landing;
  return (
    <fieldset className="space-y-4 rounded-xl border bg-white p-5">
      <legend className="px-2 font-bold">배너 아래 통계</legend>
      {value.metrics.map((metric, i) => (
        <div
          className="grid gap-3 rounded-lg border border-slate-100 p-3 md:grid-cols-2"
          key={i}
        >
          {field(
            metric.mode === "auto"
              ? "표시 수치 (자동 실패 시 예비 숫자)"
              : "표시 수치",
            ["landing", "metrics", i, "value"],
            metric.value,
          )}
          {field("항목 이름", ["landing", "metrics", i, "label"], metric.label)}
          <MetricAutoControl
            metric={metric}
            busy={busy}
            preview={autoPreview}
            onChange={(patch) =>
              change(["landing", "metrics", i], { ...metric, ...patch })
            }
          />
        </div>
      ))}
      {field("통계 안내 문구", ["landing", "metricsNote"], value.metricsNote)}
    </fieldset>
  );
}

export function NavigationEditor({ config, busy, change, field }: Props) {
  const list = config.navigation.items;
  const move = (i: number, delta: number) => {
    const items = [...list];
    [items[i], items[i + delta]] = [items[i + delta], items[i]];
    change(["navigation", "items"], items);
  };
  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-500">
        PC 상단과 모바일 오른쪽 메뉴에 함께 적용됩니다. 로그인·총판 가입·역할별
        대시보드는 계정 상태에 따라 자동 표시됩니다.
      </p>
      {list.map((item, index) => (
        <fieldset
          key={index}
          className="space-y-3 rounded-xl border bg-white p-4"
        >
          <legend className="px-2 text-sm">메뉴 {index + 1}</legend>
          <div className="grid gap-3 md:grid-cols-2">
            {field("이름", ["navigation", "items", index, "label"], item.label)}
            {field(
              "연결 주소",
              ["navigation", "items", index, "href"],
              item.href,
            )}
          </div>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="mr-auto flex gap-2">
              <input
                type="checkbox"
                checked={item.enabled}
                disabled={busy}
                onChange={(e) =>
                  change(
                    ["navigation", "items", index, "enabled"],
                    e.target.checked,
                  )
                }
              />
              노출
            </label>
            <button
              type="button"
              disabled={busy || index === 0}
              onClick={() => move(index, -1)}
            >
              앞으로
            </button>
            <button
              type="button"
              disabled={busy || index === list.length - 1}
              onClick={() => move(index, 1)}
            >
              뒤로
            </button>
            <button
              type="button"
              disabled={busy || list.length === 1}
              onClick={() =>
                change(
                  ["navigation", "items"],
                  list.filter((_, i) => i !== index),
                )
              }
            >
              제거
            </button>
          </div>
        </fieldset>
      ))}
      <button
        type="button"
        className="rounded-lg border px-4 py-2 text-sm"
        disabled={busy || list.length >= 6}
        onClick={() =>
          change(
            ["navigation", "items"],
            [...list, { label: "새 메뉴", href: "/about", enabled: true }],
          )
        }
      >
        메뉴 추가 (최대 6개)
      </button>
    </div>
  );
}
