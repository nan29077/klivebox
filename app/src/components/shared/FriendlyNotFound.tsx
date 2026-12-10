// '찾는 페이지가 없어요' 안내 (2026-11-27) — 영어 404 대신 K 라이브 박스·관리 화면 톤으로
import Link from "next/link";
import { SearchX } from "lucide-react";
import { SELLER_SERVICE_NAME } from "@/lib/accountLabels";

export default function FriendlyNotFound({ variant = "main" }: { variant?: "main" | "dashboard" }) {
  const dash = variant === "dashboard";
  return (
    <div className={`${dash ? "min-h-[60vh]" : "min-h-screen"} flex items-center justify-center px-6 py-16`} data-testid="friendly-not-found">
      <div className="w-full max-w-sm text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
          <SearchX size={26} />
        </div>
        <h1 className="text-lg font-bold text-gray-900">찾는 페이지가 없어요</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-gray-500">
          주소가 바뀌었거나 없어진 페이지예요.
          <br />
          주소를 다시 확인하거나 아래 버튼으로 이동해 주세요.
        </p>
        <div className="mt-6 flex justify-center gap-2">
          <Link
            href={dash ? "/" : "/"}
            className="inline-flex items-center justify-center rounded-xl bg-brand-600 px-5 py-3 text-sm font-semibold text-white hover:bg-brand-700"
          >
            {SELLER_SERVICE_NAME} 홈으로
          </Link>
        </div>
      </div>
    </div>
  );
}
