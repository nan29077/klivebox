import { redirect } from "next/navigation";

// 총판(구 노드) 첫 화면 = 총판 관리 (2026-11-23)
export default function NodeHome() {
  redirect("/node/mall");
}
