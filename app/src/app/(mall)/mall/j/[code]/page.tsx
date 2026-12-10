import { redirect } from "next/navigation";

// 공유용 짧은 주소: /mall/j/코드 → 코드 입력 화면
export default function MallCodeLink({ params }: { params: { code: string } }) {
  redirect(`/mall/join?code=${encodeURIComponent(params.code.slice(0, 32))}`);
}
