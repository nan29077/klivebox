import { notFound } from "next/navigation";

// 몰 안의 없는 주소는 몰 화면 안에서 안내한다(2026-11-27) — 다른 몰 주소가 모두 먼저 맞춰진 뒤에만 여기로 온다
export default function MallMissing() {
  notFound();
}
