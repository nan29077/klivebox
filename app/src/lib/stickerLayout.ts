export type PhotoBox = { x: number; y: number; w: number; h: number };
export type Placement = {
  zoom: number;
  x: number;
  y: number;
  fit?: "face" | "whole" | "cover";
};
// 흰 테두리와 장식이 닿지 않는 안전 영역을 기준으로 계산한다. 사진 원본의 비율은 항상 유지한다.
export function placePhoto(
  width: number,
  height: number,
  safe: PhotoBox,
  cover: number,
  crop: Placement,
  face?: PhotoBox,
) {
  const focus = crop.fit === "face" ? face : undefined;
  const target = focus ?? { x: 0, y: 0, w: 1, h: 1 };
  const fit = Math.min(safe.w / (width * target.w), safe.h / (height * target.h));
  const auto = focus ? Math.min(fit, cover * 2.45) : fit;
  const ratio = (!crop.fit || crop.fit === "cover" ? cover : auto) * crop.zoom;
  const w = width * ratio,
    h = height * ratio;
  const centerX = safe.x + safe.w / 2,
    centerY = safe.y + safe.h / 2;
  const position = (length: number, center: number, start: number, size: number, offset: number, space: number) => {
    let pos = center - (start + size / 2) * length;
    // 여백을 줄일 수 있는 경우에만 얼굴이 안전 영역 안에 남는 범위에서 사진을 이동한다.
    if (focus && crop.zoom <= 1) {
      const half = space / 2;
      const slack = Math.max(0, half - (size * length) / 2);
      const margin = Math.min(1, Math.max(0, (length - space) / 2));
      const near = center - half - margin;
      const far = center + half + margin - length;
      const filled = length >= space ? Math.max(far, Math.min(near, pos)) : center - length / 2;
      pos = Math.max(pos - slack, Math.min(pos + slack, filled));
    }
    return pos + offset;
  };
  return {
    x: position(w, centerX, target.x, target.w, crop.x, safe.w),
    y: position(h, centerY, target.y, target.h, crop.y, safe.h),
    w,
    h,
  };
}
