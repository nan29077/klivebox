import {validMotion,defaultMotion,alertShape} from "@/lib/stickerMotion";
import {allowedPhoto} from "@/lib/purchaseOverlay";
import PurchaseOverlayClient from "@/components/shared/PurchaseOverlayClient";

export const dynamic = "force-dynamic";

/**
 * OBS 브라우저 소스용 구매 감사 알림 오버레이 (투명 배경).
 * 셀러가 라이브 커머스 > 오버레이 관리에서 복사한 주소(?k=셀러전용열쇠)를 그대로 붙여 넣는다.
 * ?demo=1 이면 실제 구매 대신 예시를 띄운다 — OBS 에서 위치·크기를 잡을 때 쓴다.
 */
export default async function PurchaseAlertOverlayPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = (await Promise.resolve(searchParams)) ?? {};
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const m={motion:first(sp.motion),speed:Number(first(sp.speed))};
  const id=first(sp.sticker);
  return (
    <PurchaseOverlayClient
      mode="alert"
      overlayKey={first(sp.k)}
      demo={first(sp.demo) === "1"}
      previewShape={alertShape(first(sp.shape))}
      previewMotion={validMotion(m)?m:defaultMotion}
      previewStickerId={id.startsWith("photo:")&&!allowedPhoto(id)?"":id}
    />
  );
}
