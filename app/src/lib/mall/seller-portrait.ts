import {
  isDefaultProfileAvatar,
  isNoImageSrc,
  pickSellerAvatar,
} from "@/lib/defaults";
/** 직접 등록한 사진 우선. 기본/미등록 프로필은 셀러 ID 기반으로 30종 캐릭터를 안정적으로 배정한다. */
export function mallSellerPortrait(
  seed: string,
  ...sources: (string | null | undefined)[]
): string {
  for (const source of sources) {
    const src = source?.trim();
    if (!src || isDefaultProfileAvatar(src) || isNoImageSrc(src)) continue;
    if (
      /\/(?:default-avatar|avatar-default|symbol-honeycomb)(?:[-.\/]|$)/i.test(
        src,
      )
    )
      continue;
    if (src.startsWith("/") && !src.startsWith("//")) return src;
    try {
      const url = new URL(src);
      if (url.protocol === "https:" || url.protocol === "http:") return src;
    } catch {}
  }
  return pickSellerAvatar(seed);
}
