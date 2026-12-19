export const motions = [
  ["none", "없음"],
  ["bounce", "통통 튀기"],
  ["float", "둥실둥실"],
  ["shake", "흔들흔들"],
  ["tilt", "까딱까딱"],
  ["pulse", "두근두근"],
  ["jelly", "말랑말랑"],
  ["spin", "빙그르르"],
  ["pop", "뿅 등장"],
  ["glitter", "반짝반짝"],
] as const;
export const speeds = ["천천히", "보통", "빠르게"];
export type Motion = { motion: string; speed: number };
export const defaultMotion = { motion: "float", speed: 1 };
export function validMotion(m: unknown): m is Motion {
  const v = m as Motion;
  return !!v && motions.some(([id]) => id === v.motion) && [0, 1, 2].includes(v.speed);
}
export const motionKey = (id: string) => "purchaseOverlay.motion." + id;
export const photoKey = (id: string) => "purchaseOverlay.photo." + id;
export const watchKey = (id: string) => "purchaseOverlay.viewer." + id;
export type PurchaseDesign = Motion & { photo: string; stickerId: string; viewer: boolean };
