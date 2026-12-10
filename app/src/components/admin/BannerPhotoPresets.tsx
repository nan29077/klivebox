"use client";
import { BANNER_IMAGE_PRESETS } from "@/lib/izbeau/banner-presets";
import type { SiteConfig } from "@/lib/izbeau/config";

export default function BannerPhotoPresets({
  banner,
  index,
  busy,
  change,
}: {
  banner: SiteConfig["landing"]["banners"][number];
  index: number;
  busy: boolean;
  change: (path: (string | number)[], value: unknown) => void;
}) {
  function select(kind: "desktop" | "wide", id: string) {
    change(["landing", "banners", index, `${kind}Preset`], id);
    change(["landing", "banners", index, `${kind}Image`], "");
  }
  return (
    <div className="space-y-5">
      {(["desktop", "wide"] as const).map((kind) => (
        <details key={kind} className="rounded-xl border border-blue-100 px-4">
          <summary className="cursor-pointer py-3 text-sm font-semibold text-slate-800">
            {kind === "wide"
              ? "와이드 화면용 사진 10종 · 3:1"
              : "일반 PC 배너 사진 10종 · 16:9"}
          </summary>
          <div className="border-t border-blue-100 pb-4 pt-3">
            <p className="text-xs leading-relaxed text-slate-500">
              사진을 선택하면 이 배너의 해당 직접 등록 사진을 시안으로
              교체합니다. 아래 업로드 칸에서 나중에 다른 사진으로 바꿀 수
              있습니다.
            </p>
            <div className="my-3 flex flex-wrap gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => select(kind, "auto")}
                aria-pressed={
                  !banner[`${kind}Image`] &&
                  (banner[`${kind}Preset`] ?? "auto") === "auto"
                }
                className="rounded-lg border px-3 py-2 text-sm"
              >
                {kind === "wide"
                  ? "일반 사진과 같은 콘셉트로 자동 선택"
                  : "배너 내용에 맞춰 기본 추천"}
              </button>
              {kind === "wide" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => select("wide", "desktop")}
                  aria-pressed={
                    !banner.wideImage && banner.widePreset === "desktop"
                  }
                  className="rounded-lg border px-3 py-2 text-sm"
                >
                  와이드 전용 사진 없이 PC 사진 사용
                </button>
              )}
            </div>
            <div
              className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5"
              role="group"
              aria-label={`배너 ${index + 1} ${kind === "wide" ? "와이드" : "일반 PC"} 사진 선택`}
            >
              {BANNER_IMAGE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  disabled={busy}
                  onClick={() => select(kind, preset.id)}
                  aria-pressed={
                    !banner[`${kind}Image`] &&
                    banner[`${kind}Preset`] === preset.id
                  }
                  className="overflow-hidden rounded-lg border-2 border-slate-200 bg-white text-left"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={preset[kind]}
                    alt=""
                    loading="lazy"
                    className={`w-full object-contain ${kind === "wide" ? "aspect-[3/1]" : "aspect-video"}`}
                  />
                  <span className="block p-2 text-xs leading-relaxed">
                    {preset.name}
                  </span>
                </button>
              ))}
            </div>
            {banner[`${kind}Image`] && (
              <p className="mt-3 text-xs text-blue-700">
                현재는 직접 등록한 사진이 우선 적용됩니다.
              </p>
            )}
          </div>
        </details>
      ))}
    </div>
  );
}
