"use client";

import { useEffect, useState, useCallback } from "react";
import QuickProductManager from "@/components/shared/QuickProductManager";
import QuickProductGuide from "@/components/shared/QuickProductGuide";
import type { QuickFan } from "@/components/shared/QuickProductFanSelector";
import { normalizeProductInputMode, type ProductInputMode } from "@/lib/quickProduct";
import { Modal } from "@/components/ui/Modal";
import { ErrorState, LoadingState } from "@/components/ui/States";

/**
 * 간편 상품 설정(내부 이름: 주문서 상품) — PC 는 가운데 팝업, 모바일은 아래에서 올라오는 시트(공용 Modal).
 *
 * 왜 페이지가 아니라 여기로 옮겼나.
 *   이 화면은 '주문 관리' 의 버튼 하나에서만 들어간다. 그런데 페이지로 이동해 버리니
 *   돌아올 버튼이 없어 브라우저 뒤로가기를 써야 했고, PC 에서는 폭이 768px 로 묶여
 *   넓은 화면 왼쪽에 치우쳐 보였다. 주문 관리 위에 띄우면 닫는 순간 제자리로 돌아오고
 *   폭도 여기서 정할 수 있다.
 *
 * 상단이 잘리지 않게 하는 장치 (모바일에서 실제로 겪었던 문제다)
 *   · 모바일 브라우저의 100vh 는 주소창·툴바에 가려지는 영역까지 포함한다.
 *     실제로 보이는 높이(dvh)를 우선 쓰고, 지원하지 않는 브라우저를 위해 vh 를 남긴다.
 *   · 제목 줄은 flex-none 으로 고정하고 내용만 스크롤시킨다 —
 *     내용이 길어도 제목과 닫기 버튼이 화면 밖으로 밀려나지 않는다.
 *   · 아이폰 하단 홈바에 가리지 않도록 안전영역 여백을 준다.
 */
export default function QuickProductModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [fans, setFans] = useState<QuickFan[] | null>(null);
  const [initialMode, setInitialMode] = useState<ProductInputMode | null>(null);
  const [error, setError] = useState<string | null>(null);

  // 팝업을 열 때만 구매자 명단과 현재 상품등록방식을 가져온다 — 주문 관리 화면을 무겁게 하지 않는다
  const loadFans = useCallback(async () => {
    setError(null);
    try {
      // 팬 목록과 현재 상품등록방식을 동시에 요청한다
      const [fansRes, modeRes] = await Promise.all([
        fetch("/api/seller/quick-products/fans", { cache: "no-store" }),
        fetch("/api/seller/quick-products", { cache: "no-store" }),
      ]);
      const [fansData, modeData] = await Promise.all([
        fansRes.json(),
        modeRes.ok ? modeRes.json() : Promise.resolve(null),
      ]);
      if (!fansRes.ok) throw new Error(fansData.error || "구매자 목록을 불러오지 못했습니다.");
      setFans(fansData.fans || []);
      // 현재 저장된 상품등록방식을 초기값으로 세팅 — 로드 전에 기본값이 잠깐 표시되는 버그 방지
      if (modeData && typeof modeData.mode === "string") {
        setInitialMode(normalizeProductInputMode(modeData.mode));
      }
    } catch (e: any) {
      setError(e.message || "구매자 목록을 불러오지 못했습니다.");
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    if (fans === null) void loadFans();
  }, [open, fans, loadFans]);

  // 스크롤 잠금·ESC·높이(dvh) 처리는 공용 Modal 이 맡는다.
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="주문서 설정"
      description="구매자 주문서에 상품을 어떻게 남길지 고르고, 필요하면 간편 상품을 미리 등록해 둡니다."
      size="2xl"
      bodyClassName="px-5 py-4 space-y-4"
    >
      <div style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }} className="space-y-4">
        <QuickProductGuide />

        {error ? (
          <ErrorState message={error} onRetry={() => void loadFans()} />
        ) : fans === null ? (
          <LoadingState label="불러오는 중…" />
        ) : (
          <QuickProductManager fans={fans} initialMode={initialMode ?? undefined} />
        )}
      </div>
    </Modal>
  );
}
