"use client";

import { roomFetch } from "@/lib/live/roomClient";
import { useCallback, useEffect, useState } from "react";
import { Bell, Copy, ExternalLink, ListOrdered, RefreshCw, RotateCcw, Volume2 } from "lucide-react";
import StickerStudio from "./StickerStudio";
import type { AlertShape, Motion, PurchaseDesign } from "@/lib/stickerMotion";
import PurchaseOverlayDesignPicker from "@/components/seller/PurchaseOverlayDesignPicker";
import { useAppDialog } from "@/components/shared/AppDialog";
import { copyText } from "@/lib/clipboard";
import { fmtDateTime } from "@/lib/format";
import { Button } from "@/components/ui/Button";
import { Switch } from "@/components/ui/Switch";
import { ErrorState, LoadingState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import type { OverlayPurchase } from "@/lib/purchaseOverlay";

interface OverlaySettings extends PurchaseDesign {
  sellerId: string; shared: boolean;
  token: string | null;
  preview?: boolean;
  sound: boolean;
  stickerId: string;
  resetAt: string | null;
  since: string;
  purchases: OverlayPurchase[];
}

/**
 * 라이브 커머스 > 오버레이 관리.
 * OBS 브라우저 소스에 붙여 넣을 주소 2개(감사 알림 / 구매 리스트)와 리스트 비우기·효과음·주소 재발급.
 */
export default function PurchaseOverlayPanel() {
  const toast = useToast();
  const { appAlert, appConfirm } = useAppDialog();
  const [data, setData] = useState<OverlaySettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draftMotion,setDraftMotion]=useState<Motion|null>(null);
  const [draftShape, setDraftShape] = useState<AlertShape | null>(null);
  const [draftSticker, setDraftSticker] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await roomFetch("/api/seller/purchase-overlay", { cache: "no-store" });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "오버레이 설정을 불러오지 못했습니다.");
      setData(d);
    } catch (e: any) {
      setError(e.message || "오버레이 설정을 불러오지 못했습니다.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (action: string, extra: Record<string, unknown> = {}, done?: string) => {
    if (busy) return false;
    setBusy(action);
    try {
      const res = await roomFetch("/api/seller/purchase-overlay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...extra }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "저장하지 못했습니다.");
      setData(d);
      if (action === "sticker") {setDraftSticker(null);setDraftMotion(null);setDraftShape(null);}
      if (done) toast.success(d.preview && action === "sticker" ? "미리보기 서버에 디자인을 저장했습니다." : done);
      return true;
    } catch (e: any) {
      toast.error(e.message || "저장하지 못했습니다.");
      return false;
    } finally {
      setBusy(null);
    }
  };

  const copy = async (text: string) => {
    const ok = await copyText(text);
    if (ok) toast.success("복사되었습니다");
    else appAlert({ message: "복사하지 못했습니다. 길게 눌러 직접 복사해 주세요.", type: "warning" });
  };

  const reset = async () => {
    const ok = await appConfirm({
      title: "구매 리스트를 비울까요?",
      message: "지금 이후 들어오는 구매만 오버레이에 표시됩니다. 주문 자체는 지워지지 않습니다.",
      confirmText: "비우기",
    });
    if (ok) void act("reset", {}, "구매 리스트를 비웠습니다");
  };

  const regenerate = async () => {
    const ok = await appConfirm({
      title: "오버레이 주소를 새로 만들까요?",
      message: "지금 OBS 에 넣어 둔 주소는 더 이상 동작하지 않습니다. 새 주소 2개를 OBS 에 다시 넣어 주세요.",
      confirmText: "새로 만들기",
      type: "warning",
    });
    if (ok) void act("regenerate", {}, "새 주소를 만들었습니다");
  };

  if (error) return <ErrorState message={error} onRetry={() => void load()} />;
  if (!data) return <LoadingState label="불러오는 중..." />;

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const alertOrigin = `${origin}/overlay/purchase-alert`;
  const alertUrl = data.token ? `${alertOrigin}?k=${encodeURIComponent(data.token)}` : null;
  const selectedSticker = draftSticker ?? data.stickerId ?? "";
  const motion=draftMotion??{motion:data.motion,speed:data.speed};
  const shape = draftShape ?? data.shape;
  const saveDesign=(stickerId:string,m:Motion)=>act("sticker",{stickerId,motion:m.motion,speed:m.speed,shape},"구매 알림 디자인을 저장했습니다");
  const listUrl = data.token ? `${origin}/overlay/purchase-list?k=${encodeURIComponent(data.token)}` : null;

  const urlRow = (icon: React.ReactNode, title: string, desc: string, url: string, size: string, demoQuery = "") => (
    <div className="rounded-2xl border border-gray-200 bg-white p-4">
      <div className="flex items-center gap-1.5">
        {icon}
        <p className="text-[14px] font-bold text-gray-900">{title}</p>
      </div>
      <p className="text-[12px] text-gray-500 mt-1 leading-relaxed">{desc}</p>
      <div className="flex items-center gap-2 mt-3">
        <input
          readOnly
          value={url}
          onFocus={(e) => e.currentTarget.select()}
          className="input-field flex-1 min-w-0 text-[12px] font-mono"
          aria-label={`${title} 주소`}
        />
        <Button size="sm" icon={<Copy size={13} />} onClick={() => void copy(url)} className="flex-none">
          복사
        </Button>
      </div>
      <div className="flex items-center justify-between gap-2 mt-2">
        <p className="text-[11px] text-gray-400">OBS 권장 크기 {size}</p>
        <a
          href={`${url}&demo=1${demoQuery}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-[12px] font-semibold text-brand-700 hover:underline"
        >
          예시로 미리보기 <ExternalLink size={12} />
        </a>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {alertUrl && urlRow(
        <Bell size={15} className="text-brand-500" strokeWidth={1.8} />,
        "구매 감사 알림",
        "새 구매가 들어오면 \"○○님 구매 감사합니다!\" 가 몇 초간 떴다가 사라집니다. 몰리면 한 건씩 차례로 나옵니다.",
        alertUrl,
        "800 × 450",
        `&sticker=${encodeURIComponent(data.stickerId ?? "")}&motion=${data.motion}&speed=${data.speed}&shape=${data.shape}`,
      )}
      {data.preview && (
        <p className="rounded-xl bg-brand-50 px-3 py-2 text-xs leading-relaxed text-gray-700">
          스티커는 이 미리보기 서버에 저장됩니다.
          {!data.token && " 등록된 OBS 주소가 없어 알림 미리보기에서 확인할 수 있어요."}
        </p>
      )}
      {!data.shared && <>
      <div className="flex items-center gap-4 justify-between rounded-2xl border bg-white p-4"><div><h3 className="text-sm font-bold">시청 화면 구매 알림</h3><p className="text-xs text-gray-500 mt-1">방송 중 새 주문의 닉네임 또는 가린 이름을 영상 위에 보여 줘요. OBS에서도 알림을 송출하면 겹칠 수 있어요.</p></div>
      <Switch label="시청 화면 구매 알림" checked={data.viewer} disabled={busy!==null||data.preview} onChange={v=>void act("viewer",{viewer:v})}/></div>
      <PurchaseOverlayDesignPicker
        motion={motion} shape={shape} setShape={setDraftShape} changed={shape!==data.shape||selectedSticker!==data.stickerId||motion.motion!==data.motion||motion.speed!==data.speed} photo={data.photo} setMotion={setDraftMotion}
        value={selectedSticker}
        saved={data.stickerId ?? ""}
        disabled={busy !== null}
        saving={busy === "sticker"}
        previewUrl={`${alertOrigin}?demo=1&sticker=${encodeURIComponent(selectedSticker)}&motion=${motion.motion}&speed=${motion.speed}&shape=${shape}`}
        onChange={setDraftSticker}
        onSave={() => void saveDesign(selectedSticker,motion)}
      >
        {!data.preview&&<StickerStudio key={data.sellerId} sellerId={data.sellerId} motion={motion} shape={shape} busy={!!busy} onSave={saveDesign}/>}
      </PurchaseOverlayDesignPicker>
      </>}
      {listUrl && urlRow(
        <ListOrdered size={15} className="text-brand-500" strokeWidth={1.8} />,
        "구매 리스트",
        "이번 방송에 들어온 구매를 최신순으로 쌓아 보여줍니다 (최근 8건, 전체 건수 함께 표시).",
        listUrl,
        "400 × 600",
      )}

      <div className="rounded-2xl border border-gray-200 bg-white p-4 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-[14px] font-bold text-gray-900">
              <RotateCcw size={15} className="text-gray-400" strokeWidth={1.8} /> 이번 방송 구매 리스트
            </p>
            <p className="text-[12px] text-gray-500 mt-1 leading-relaxed">
              {data.resetAt
                ? `${fmtDateTime(data.resetAt)} 이후 구매 ${data.purchases.length}건이 표시되고 있습니다.`
                : `최근 6시간 구매 ${data.purchases.length}건이 표시되고 있습니다.`}{" "}
              방송을 시작할 때 비워 주세요. 라이브 커머스에서 라이브를 시작하면 자동으로 비워집니다.
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={reset} disabled={data.preview} loading={busy === "reset"} className="flex-none">
            비우기
          </Button>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-gray-100 pt-4">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-[14px] font-bold text-gray-900">
              <Volume2 size={15} className="text-gray-400" strokeWidth={1.8} /> 알림 효과음
            </p>
            <p className="text-[12px] text-gray-500 mt-1">감사 알림이 뜰 때 짧은 축하음이 방송에 나갑니다.</p>
          </div>
          <Switch
            checked={data.sound}
            onChange={(v) => void act("sound", { sound: v })}
            disabled={data.preview || data.shared}
            loading={busy === "sound"}
            label="알림 효과음"
          />
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-gray-100 pt-4">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-[14px] font-bold text-gray-900">
              <RefreshCw size={15} className="text-gray-400" strokeWidth={1.8} /> 주소 새로 만들기
            </p>
            <p className="text-[12px] text-gray-500 mt-1">주소가 다른 사람에게 알려졌을 때만 쓰세요.</p>
          </div>
          <Button variant="secondary" size="sm" onClick={regenerate} disabled={data.preview} loading={busy === "regenerate"} className="flex-none">
            새로 만들기
          </Button>
        </div>
      </div>

      <div className="rounded-2xl border border-brand-200 bg-brand-50 p-4 text-[12px] text-gray-600 leading-relaxed space-y-1">
        <p className="font-bold text-gray-800">OBS 설정 방법</p>
        <p>1. 소스 추가 → <b>브라우저</b> → 위 주소를 URL 에 붙여 넣고 너비·높이를 권장 크기로 맞춥니다.</p>
        <p>2. 효과음을 쓰려면 <b>&ldquo;OBS를 통해 오디오 제어&rdquo;</b> 를 체크합니다.</p>
        <p>3. 배경이 보이면 사용자 정의 CSS 에 <code className="px-1 rounded bg-white">body {"{"} background: transparent !important; {"}"}</code> 를 넣습니다.</p>
        <p className="pt-1 font-bold text-gray-800">프리즘(PRISM) 휴대폰 앱으로 방송할 때</p>
        <p>방송 화면의 <b>위젯</b> → <b>웹 위젯</b>을 열고 위 주소를 붙여 넣은 뒤, 화면에서 위치와 크기를 맞춥니다. 메뉴 이름은 앱 버전에 따라 조금 다를 수 있어요.</p>
        <p>· 표시 이름: 셀러샵 주문서는 구매자가 적은 닉네임, 일반 주문은 가린 이름(김*송)입니다.</p>
        <p>· 셀러샵 주문서는 제출 즉시, 일반 주문은 결제 완료 시 표시됩니다. 대기 신청·취소 완료 건은 빠집니다.</p>
      </div>
    </div>
  );
}
