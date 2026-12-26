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

/** 구매 알림 모양 4가지(2026-12-26) — 저장한 적이 없으면 지금까지 쓰던 "기본 카드" */
export const alertShapes = [
  ["card", "기본 카드", "스티커 옆에 이름과 감사 인사"],
  ["ribbon", "한 줄 띠", "얇고 긴 띠라 화면을 적게 가려요"],
  ["center", "가운데 축하", "스티커를 위에 크게, 글자는 가운데"],
  ["ticket", "밝은 영수증", "흰 바탕에 진한 글씨"],
] as const;
export type AlertShape = (typeof alertShapes)[number][0];
export const DEFAULT_SHAPE: AlertShape = "card";
export function alertShape(v: unknown): AlertShape {
  return alertShapes.find(([id]) => id === v)?.[0] ?? DEFAULT_SHAPE;
}
export const shapeKey = (id: string) => "purchaseOverlay.shape." + id;
export type PurchaseDesign = Motion & { photo: string; stickerId: string; viewer: boolean; shape: AlertShape };
