// 편집 화면의 프레임은 한 번에 갱신한다. 백그라운드 탭에서는 브라우저가 일시 정지한다.
import { createContext } from "react";
export const PausedAt = createContext(0);
const callbacks = new Set<() => void>();
let handle = 0;
let last = 0;
function render(now: number) {
  if (now - last >= 39) {
    last = now;
    callbacks.forEach((paint) => paint());
  }
  if (callbacks.size) handle = requestAnimationFrame(render);
}
export function onFrame(paint: () => void) {
  if (!callbacks.size) handle = requestAnimationFrame(render);
  callbacks.add(paint);
  return () => {
    callbacks.delete(paint);
    if (!callbacks.size) cancelAnimationFrame(handle);
  };
}
export const reduceMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;
