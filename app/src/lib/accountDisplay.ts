// 계정 이름 표시 보정 (2026-11-26, K 라이브 박스)
// K 라이브 박스에서 만든 계정 이름에 '중간관리자'가 들어 있어도, K 라이브 박스 관리 화면에서는 '파트너'로 보여 준다.
// 저장된 이름(DB)은 바꾸지 않는다 — 화면에 보일 때만 바꾼다.
import { MIDDLE_LABEL } from "@/lib/accountLabels";

export function displayAccountName<T extends string | null | undefined>(name: T): T {
  if (!name || (MIDDLE_LABEL as string) === "중간관리자") return name;
  return name.replace(/중간\s?관리자/g, MIDDLE_LABEL) as T;
}
