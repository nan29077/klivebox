"use client";

import { roomFetch } from "@/lib/live/roomClient";
import { useEffect, useState } from "react";
import IntegrationNotice from "@/components/shared/IntegrationNotice";
import {Bell, CreditCard, Send, Radio, Truck, ShoppingCart, FileText, Inbox, Landmark, UserPlus} from 'lucide-react';
import { installSeedpayCallbacks, loadSeedpayScript } from "@/lib/seedpayPgBridge";
import { useAppDialog } from "@/components/shared/AppDialog";
import { AlimtalkTemplatePreviewButton } from "@/components/shared/AlimtalkTemplatePreview";
import { paymentMethodLabel } from "@/lib/payment";
import { PageHeader } from "@/components/ui/PageHeader";
import { Tabs } from "@/components/ui/Tabs";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/States";
import { formatPrice, fmtDate, fmtDateTime } from "@/lib/format";

interface AlimtalkCharge {
  id: string;
  amount: number;
  vat: number;
  totalAmount: number;
  credits: number;
  payMethod: string;
  payStatus: string;
  createdAt: string;
}

interface SendLog {
  id: string;
  kind: string; // ALIMTALK | SMS
  purpose: string;
  templateCode: string | null;
  recipientCount: number;
  acceptedCount: number;
  failCount: number;
  errorMessage: string | null;
  createdAt: string;
}

interface AlimtalkData {
  alimtalkReady?: boolean;
  alimtalkNotice?: string | null;
  balance: number;
  pricePerMsg: number;
  charges: AlimtalkCharge[];
  logs: SendLog[];
  totalRecipients: number;
  totalAccepted: number;
  lastSentAt: string | null;
}

// PG 결제 모달 — 체크아웃(CheckoutClient)과 동일하게 iframe.src 로 same-origin launch
// endpoint 를 로드해 iframe 내부에서 SeedPay 로 form 을 post 한다.
function openPgModal(launchPath: string, onCloseRequest?: () => void) {
  closePgModal();

  const layer = document.createElement("div");
  layer.id = "pg_layer";

  const mask = document.createElement("div");
  mask.style.cssText =
    "position:fixed;z-index:9000;background:#000;opacity:0.6;left:0;top:0;width:100%;height:100%;";
  if (onCloseRequest) mask.addEventListener("click", onCloseRequest);
  layer.appendChild(mask);

  const win = document.createElement("div");
  win.style.cssText = "position:fixed;top:0;left:0;width:100%;height:100%;z-index:10000;";

  const iframe = document.createElement("iframe");
  iframe.id = "pg_pay_frame";
  iframe.name = "pg_pay_frame";
  iframe.setAttribute("frameborder", "no");
  iframe.setAttribute("scrolling", "no");
  iframe.style.cssText = "width:100%;height:100%;border:0;display:block;background:#fff;";
  iframe.src = launchPath;
  win.appendChild(iframe);

  if (onCloseRequest) {
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", "결제 취소");
    closeBtn.innerHTML = "&times;";
    closeBtn.style.cssText =
      "position:fixed;top:12px;left:12px;width:40px;height:40px;border:0;border-radius:50%;background:rgba(0,0,0,0.55);color:#fff;font-size:24px;line-height:1;cursor:pointer;z-index:10001;display:flex;align-items:center;justify-content:center;";
    closeBtn.addEventListener("click", onCloseRequest);
    layer.appendChild(closeBtn);
  }

  layer.appendChild(win);
  document.body.appendChild(layer);

  if (onCloseRequest) {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRequest();
    };
    document.addEventListener("keydown", onKey);
    (layer as any).__escHandler = onKey;
  }
}

function closePgModal() {
  const old = document.getElementById("pg_layer");
  if (!old) return;
  const handler = (old as any).__escHandler;
  if (handler) document.removeEventListener("keydown", handler);
  old.remove();
}

// SeedPay 모바일 결제창은 리다이렉트 기반이라 iframe 이 아닌 top-level 로 띄운다.
function isMobileDevice() {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

// 발송 내역의 용도 코드 → 셀러가 알아볼 수 있는 이름 (lib/alimtalkEngine.ts ALIMTALK_PURPOSES 와 맞춘다)
const PURPOSE_LABELS: Record<string, string> = {
  LIVE_START: "라이브 방송시작 알림",
  SHOP_ORDER_FORM: "주문서 발송",
  DEPOSIT_REQUEST: "입금 요청 안내",
  DEPOSIT_CONFIRMED: "입금 확인 안내",
  SHIPPING_START: "배송 시작 안내",
  ORDER_PLACED: "주문 접수 알림(셀러 본인)",
  SIGNUP_WELCOME: "회원가입 환영",
  PASSWORD_RESET: "임시 비밀번호 문자",
};

// 충전 건수는 관리자가 설정한 단가(pricePerMsg)로 서버에서 환산하므로 금액만 정의한다.
// 잔여 건수가 이 값 미만이면 충전을 권하는 노란 경고를 보여준다.
const LOW_BALANCE_THRESHOLD = 50;

// 서버(app/api/seller/alimtalk/route.ts)가 보내 주는 최대 건수 — 화면에 "최근 N건까지" 안내용
const SEND_LOG_LIMIT = 50;
const CHARGE_LOG_LIMIT = 5;

// 카카오 브랜드 노랑(#FEE500) — 알림톡 유형 배지에만 사용
const KAKAO_BADGE = "bg-[#FEE500] text-gray-900";

const CHARGE_OPTIONS = [
  { label: "5만원", amount: 50000 },
  { label: "10만원", amount: 100000 },
  { label: "30만원", amount: 300000 },
  { label: "50만원", amount: 500000 },
];

// 내 크레딧으로 알림톡이 나가는 상황 — 실제 발송 코드(lib/alimtalkTriggers.ts, lib/liveNotify.ts 등)와 맞춘다
const TEMPLATES = [
  { id: "live-start", purposes: ["LIVE_START"], category: "방송 시작", when: "자동", Icon: Radio, badgeColor: "bg-red-100 text-red-700", content: "방송 시작 버튼을 누르면 라이브 알림을 켜 둔 팔로워 전원에게 보냅니다. 라이브 화면의 재발송 버튼으로 다시 보낼 수도 있어요." },
  { id: "order-form", purposes: ["SHOP_ORDER_FORM", "DEPOSIT_REQUEST"], category: "주문서·입금 요청", when: "버튼", Icon: FileText, badgeColor: "bg-purple-100 text-purple-700", content: "주문관리에서 발송 버튼을 누를 때만 구매자에게 보냅니다. 계좌 주문서는 입금 계좌·금액과 주문 내역(메모)이 함께 안내돼요." },
  { id: "deposit-confirmed", purposes: ["DEPOSIT_CONFIRMED"], category: "입금 확인", when: "자동", Icon: Landmark, badgeColor: "bg-green-100 text-green-700", content: "주문관리에서 입금 확인 처리를 하면 구매자에게 입금 확인과 배송 준비를 안내합니다." },
  { id: "delivery", purposes: ["SHIPPING_START"], category: "배송 시작", when: "설정 시", Icon: Truck, badgeColor: "bg-blue-100 text-blue-700", content: "주문관리의 '배송 시작 알림톡 보내기'를 켠 경우에만, 송장을 처음 넣을 때 구매자에게 한 번 보냅니다. 기본은 꺼져 있어요." },
  { id: "order-placed", purposes: ["ORDER_PLACED"], category: "주문 접수", when: "설정 시", Icon: ShoppingCart, badgeColor: "bg-brand-100 text-brand-800", content: "구매자가 결제를 마치면 셀러님 휴대폰으로 보냅니다. 주문관리의 '주문 접수 알림톡 받기'로 끌 수 있어요." },
  { id: "signup", purposes: ["SIGNUP_WELCOME"], category: "회원가입 환영", when: "자동", Icon: UserPlus, badgeColor: "bg-brand-50 text-brand-700", content: "내 샵 링크로 들어와 회원가입한 고객에게 내 샵 이름으로 환영 메시지를 보냅니다." },
];

// 충전 결제 상태 → 배지 (기존 문구 완료/실패/대기 유지)
function chargeStatus(s: string): { label: string; tone: "success" | "danger" | "pending" } {
  if (s === "PAID") return { label: "완료", tone: "success" };
  if (s === "FAILED") return { label: "실패", tone: "danger" };
  return { label: "대기", tone: "pending" };
}

export default function AlimtalkClient() {
  const [data, setData] = useState<AlimtalkData | null>(null);
  const [loading, setLoading] = useState(true);
  // 내역 조회 실패 — 실패 시 0건으로 보이지 않도록 별도 상태로 둔다
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<"overview" | "charge" | "history" | "templates">("overview");

  const [selectedAmount, setSelectedAmount] = useState(50000);
  const [charging, setCharging] = useState(false);
  // ok 로 색을 정한다 (문구에 "완료"가 들어있는지로 판단하면 "완료되지 않았습니다"도 초록이 된다)
  const [chargeMsg, setChargeMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const { appConfirm } = useAppDialog();

  const fetchData = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await roomFetch("/api/seller/alimtalk");
      const json = await res.json().catch(() => ({}));
      if (res.ok) setData(json);
      else setLoadError(json.error || "알림톡 정보를 불러오지 못했습니다.");
    } catch {
      setLoadError("알림톡 정보를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // 결제 후 콜백(charge/result)이 /seller/alimtalk?charge=success|fail 로 돌려보낸다.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const charge = params.get("charge");
    if (!charge) return;
    setTab("charge");
    if (charge === "success") {
      const credits = Number(params.get("credits") || 0);
      setChargeMsg({ ok: true, text: `충전 완료: ${credits.toLocaleString()}건이 충전되었습니다.` });
    } else {
      setChargeMsg({ ok: false, text: params.get("msg") || "결제에 실패했습니다." });
    }
    for (const key of ["charge", "credits", "msg"]) params.delete(key);
    window.history.replaceState(window.history.state, "", window.location.pathname + (params.size ? "?" + params : ""));
  }, []);

  // PC 결제창(iframe)은 인증 결과를 이 화면으로 넘긴다 — 받아 줄 스크립트·콜백이 없으면
  // 카드 인증을 마쳐도 결과가 서버로 가지 않아 충전 건이 PENDING 으로 멈춘다.
  useEffect(() => {
    loadSeedpayScript().catch(() => {});
    return installSeedpayCallbacks({
      onCancel: () => closePgModal(),
      onFail: () => {
        closePgModal();
        setChargeMsg({ ok: false, text: "결제가 완료되지 않았습니다. 다시 시도해 주세요." });
      },
    });
  }, []);

  const handleCharge = async () => {
    setCharging(true);
    setChargeMsg(null);
    try {
      const res = await roomFetch("/api/seller/alimtalk/charge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: selectedAmount }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.launchUrl) {
        setChargeMsg({ ok: false, text: json.error || "결제 준비에 실패했습니다." });
        return;
      }
      if (isMobileDevice()) {
        window.location.href = `${json.launchUrl}&full=1`;
        return;
      }
      try {
        await loadSeedpayScript();
      } catch {
        setChargeMsg({ ok: false, text: "결제 모듈을 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요." });
        return;
      }
      // 바깥 클릭·ESC·닫기 버튼 시 확인 후 닫는다 (appConfirm 은 비동기 — 결과를 받은 뒤 닫는다)
      openPgModal(json.launchUrl, () => {
        appConfirm({ message: "결제를 취소하시겠습니까?", confirmText: "결제 취소", cancelText: "계속 결제" }).then((yes) => {
          if (yes) closePgModal();
        });
      });
    } catch {
      setChargeMsg({ ok: false, text: "결제 준비에 실패했습니다. 잠시 후 다시 시도해 주세요." });
    } finally {
      setCharging(false);
    }
  };

  const pricePerMsg = data?.pricePerMsg ?? 15;
  const vat = Math.round(selectedAmount * 0.1);
  const totalAmount = selectedAmount + vat;
  const estimatedCredits = Math.floor(selectedAmount / pricePerMsg);
  const balance = data?.balance ?? 0;

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="알림톡 관리"
        description="카카오 알림톡 발송 내역을 확인하고 발송 건수를 충전하세요"
      />
      {data?.alimtalkReady === false && data.alimtalkNotice && (
        <IntegrationNotice className="mb-4" message={data.alimtalkNotice} />
      )}

      {loading ? (
        <LoadingState label="알림톡 정보를 불러오는 중..." />
      ) : loadError ? (
        <ErrorState message={loadError} onRetry={fetchData} />
      ) : (
        <>
          {/* 요약 카드 */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
            <div className="bg-white rounded-xl border border-gray-100 p-5">
              <p className="text-sm text-gray-500">잔여 건수</p>
              <p className={`text-3xl font-bold mt-1 ${balance <= 0 ? "text-red-600" : "text-gray-900"}`}>
                {balance.toLocaleString()}
                <span className="text-base font-normal text-gray-400 ml-1">건</span>
              </p>
              {balance < LOW_BALANCE_THRESHOLD && (
                <div className={`mt-2 rounded-xl px-2.5 py-2 text-xs ${balance <= 0 ? "bg-red-50 text-red-700" : "bg-brand-50 text-brand-800"}`}>
                  <p>
                    {balance <= 0
                      ? "남은 건수가 없어 알림톡이 발송되지 않아요. 충전해 주세요."
                      : `남은 건수가 ${LOW_BALANCE_THRESHOLD}건 미만이에요. 미리 충전해 두세요.`}
                  </p>
                  <button
                    type="button"
                    onClick={() => setTab("charge")}
                    className="mt-1.5 min-h-[32px] px-3 rounded-lg bg-white border border-current font-semibold"
                  >
                    충전하러 가기
                  </button>
                </div>
              )}
            </div>
            <div className="bg-white rounded-xl border border-gray-100 p-5">
              <p className="text-sm text-gray-500">누적 발송</p>
              <p className="text-3xl font-bold text-gray-900 mt-1">
                {(data?.totalRecipients ?? 0).toLocaleString()}
                <span className="text-base font-normal text-gray-400 ml-1">건</span>
              </p>
            </div>
            <div className="bg-white rounded-xl border border-gray-100 p-5">
              <p className="text-sm text-gray-500">최근 발송</p>
              <p className="text-lg font-semibold text-gray-900 mt-2">
                {fmtDateTime(data?.lastSentAt)}
              </p>
            </div>
          </div>

          {/* 탭 */}
          <Tabs
            className="mb-6"
            ariaLabel="알림톡 메뉴"
            value={tab}
            onChange={setTab}
            items={[
              { key: "overview", label: "발송 내역", icon: <Bell className="w-4 h-4" /> },
              { key: "charge", label: "건수 충전", icon: <CreditCard className="w-4 h-4" /> },
              { key: "history", label: "충전 내역", icon: <Send className="w-4 h-4" /> },
              { key: "templates", label: "템플릿", icon: <FileText className="w-4 h-4" /> },
            ]}
          />

          {/* 발송 내역 탭 */}
          {tab === "overview" && (
            <div className="space-y-4">
              <div className="bg-white rounded-xl border border-gray-100 p-5">
                <h2 className="font-semibold text-gray-800 mb-2">알림톡이란?</h2>
                <p className="text-sm text-gray-600 leading-relaxed">
                  카카오 비즈니스 채널을 통해 구매자에게 라이브 방송 시작, 주문 확인 등의 알림을 발송하는 서비스입니다.
                  발신 계정과 템플릿은 관리자가 통합 관리하며, 여기에서는 내 샵 명의로 발송된 내역을 확인할 수 있습니다.
                </p>
              </div>
              <div className="bg-white rounded-xl border border-gray-100 p-5">
                <div className="flex items-baseline justify-between gap-2 mb-3">
                  <h2 className="font-semibold text-gray-800">최근 발송 내역</h2>
                  <span className="text-xs text-gray-400 shrink-0">최근 {SEND_LOG_LIMIT}건까지 표시</span>
                </div>
                {data?.logs && data.logs.length > 0 ? (
                  <>
                  {/* 모바일(md 미만): 카드 리스트 */}
                  <div className="md:hidden divide-y divide-gray-100">
                    {data.logs.map((log) => (
                      <div key={log.id} className="py-3">
                        <div className="flex items-start justify-between gap-2 mb-1.5">
                          <p className="text-[13px] font-bold text-gray-800 min-w-0 break-words">
                            {PURPOSE_LABELS[log.purpose] ?? log.purpose}
                          </p>
                          {log.kind === "ALIMTALK" ? (
                            <StatusBadge className={KAKAO_BADGE}>알림톡</StatusBadge>
                          ) : (
                            <StatusBadge tone="info">문자</StatusBadge>
                          )}
                        </div>
                        <p className="text-[11px] text-gray-400 mb-2">
                          {fmtDateTime(log.createdAt)}
                        </p>
                        <div className="flex items-center justify-between gap-2 text-[12px]">
                          <span className="text-gray-500">
                            대상 {log.recipientCount.toLocaleString()}명 · 접수 {log.acceptedCount.toLocaleString()}건
                          </span>
                          <StatusBadge
                            tone={log.acceptedCount > 0 ? "success" : "danger"}
                            title={log.errorMessage ?? undefined}
                          >
                            {log.acceptedCount > 0 ? "접수됨" : "실패"}
                          </StatusBadge>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* PC(md 이상): 표 */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-gray-50">
                        <tr className="text-left text-gray-500">
                          <th className="px-3 py-2.5 font-medium">발송 사유</th>
                          <th className="px-3 py-2.5 font-medium">유형</th>
                          <th className="px-3 py-2.5 font-medium">대상</th>
                          <th className="px-3 py-2.5 font-medium">접수 성공</th>
                          <th className="px-3 py-2.5 font-medium">상태</th>
                          <th className="px-3 py-2.5 font-medium">일시</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {data.logs.map((log) => (
                          <tr key={log.id} className="hover:bg-gray-50 transition-colors">
                            <td className="px-3 py-3 text-gray-800">{PURPOSE_LABELS[log.purpose] ?? log.purpose}</td>
                            <td className="px-3 py-3">
                              {log.kind === "ALIMTALK" ? (
                                <StatusBadge className={KAKAO_BADGE}>알림톡</StatusBadge>
                              ) : (
                                <StatusBadge tone="info">문자</StatusBadge>
                              )}
                            </td>
                            <td className="px-3 py-3 text-gray-700">{log.recipientCount.toLocaleString()}명</td>
                            <td className="px-3 py-3 text-gray-700">{log.acceptedCount.toLocaleString()}건</td>
                            <td className="px-3 py-3">
                              <StatusBadge
                                tone={log.acceptedCount > 0 ? "success" : "danger"}
                                title={log.errorMessage ?? undefined}
                              >
                                {log.acceptedCount > 0 ? "접수됨" : "실패"}
                              </StatusBadge>
                            </td>
                            <td className="px-3 py-3 text-gray-400 text-xs">
                              {fmtDateTime(log.createdAt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  </>
                ) : (
                  <EmptyState card={false} compact icon={<Inbox size={24} />} title="발송 내역이 없어요" />
                )}
              </div>
            </div>
          )}

          {/* 충전 탭 */}
          {tab === "charge" && (
            <div className="bg-white rounded-xl border border-gray-100 p-6 space-y-5">
              <div>
                <p className="text-sm font-medium text-gray-700 mb-3">충전 금액 선택</p>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  {CHARGE_OPTIONS.map((opt) => (
                    <button
                      key={opt.amount}
                      type="button"
                      aria-pressed={selectedAmount === opt.amount}
                      onClick={() => setSelectedAmount(opt.amount)}
                      className={`border rounded-xl p-3 text-center transition-colors ${
                        selectedAmount === opt.amount
                          ? "border-brand-500 bg-brand-50"
                          : "border-gray-200 hover:border-gray-300"
                      }`}
                    >
                      <p className="font-semibold text-gray-900">{opt.label}</p>
                      <p className="text-xs text-gray-500 mt-0.5">
                        약 {Math.floor(opt.amount / pricePerMsg).toLocaleString()}건
                      </p>
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-gray-50 rounded-xl p-4 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-gray-600">발송 단가</span>
                  <span className="font-medium">1건당 {pricePerMsg.toLocaleString()}원</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-600">충전 금액</span>
                  <span className="font-medium">{formatPrice(selectedAmount)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-600">부가세 (10%)</span>
                  <span className="font-medium">{formatPrice(vat)}</span>
                </div>
                <div className="flex justify-between border-t pt-2">
                  <span className="font-semibold text-gray-900">결제 금액</span>
                  <span className="font-bold text-brand-700">{formatPrice(totalAmount)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-600">충전 건수</span>
                  <span className="font-semibold text-green-700">
                    {estimatedCredits.toLocaleString()}건
                  </span>
                </div>
              </div>

              <div>
                <p className="text-sm font-medium text-gray-700 mb-2">결제 수단</p>
                <p className="text-sm text-gray-600">신용카드 (간편결제·계좌이체는 준비 중)</p>
              </div>

              {chargeMsg && (
                <p
                  className={`text-sm ${
                    chargeMsg.ok ? "text-green-600" : "text-red-500"
                  }`}
                  role="status"
                >
                  {chargeMsg.text}
                </p>
              )}

              <Button
                size="lg"
                onClick={handleCharge}
                loading={charging}
                icon={<CreditCard className="w-4 h-4" />}
              >
                {charging ? "처리 중..." : `${formatPrice(totalAmount)} 결제`}
              </Button>
            </div>
          )}

          {/* 템플릿 탭 */}
          {tab === "templates" && (
            <div className="space-y-4">
              <div className="bg-white rounded-xl border border-gray-100 p-5">
                <h2 className="font-semibold text-gray-800 mb-1">알림톡이 나가는 상황</h2>
                <p className="text-sm text-gray-500 mb-4">
                  아래 상황에서 1건당 1건씩 크레딧이 차감됩니다. 발송에 실패한 건은 차감되지 않아요.
                  잔여 건수가 보낼 건수보다 적으면 한 건도 발송되지 않으니 미리 충전해 주세요. 문구는 카카오 승인을 받은 템플릿으로 나갑니다.
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {TEMPLATES.map(({ id, purposes, category, when, Icon, badgeColor, content }) => (
                    <div key={id} className="border border-gray-200 rounded-xl p-4 hover:border-gray-300 transition-colors">
                      <div className="flex items-center justify-between mb-2.5">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${badgeColor}`}>
                          <Icon className="w-3.5 h-3.5" />
                          {category}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-gray-400">{when}</span>
                          <AlimtalkTemplatePreviewButton purposes={purposes} />
                        </div>
                      </div>
                      <p className="text-sm text-gray-700 leading-relaxed">{content}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 충전 내역 탭 */}
          {tab === "history" && (
            <div className="space-y-4">
              <div className="bg-white rounded-xl border border-gray-100 p-5">
                <div className="flex items-baseline justify-between gap-2 mb-3">
                  <h2 className="font-semibold text-gray-800">충전 내역</h2>
                  <span className="text-xs text-gray-400 shrink-0">최근 {CHARGE_LOG_LIMIT}건까지 표시</span>
                </div>
                {data?.charges && data.charges.length > 0 ? (
                  <>
                  {/* 모바일(md 미만): 카드 리스트 */}
                  <div className="md:hidden divide-y divide-gray-100">
                    {data.charges.map((c) => (
                      <div key={c.id} className="py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[14px] font-bold text-gray-900">{formatPrice(c.totalAmount)}</p>
                          <p className="text-[11px] text-gray-400 truncate">
                            {c.credits.toLocaleString()}건 · {paymentMethodLabel(c.payMethod)} · {fmtDate(c.createdAt)}
                          </p>
                        </div>
                        <StatusBadge {...chargeStatus(c.payStatus)} />
                      </div>
                    ))}
                  </div>

                  {/* PC(md 이상): 표 */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-gray-50">
                        <tr className="text-left text-gray-500">
                          <th className="px-3 py-2.5 font-medium">충전금액</th>
                          <th className="px-3 py-2.5 font-medium">건수</th>
                          <th className="px-3 py-2.5 font-medium">결제방법</th>
                          <th className="px-3 py-2.5 font-medium">상태</th>
                          <th className="px-3 py-2.5 font-medium">일시</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {data.charges.map((c) => (
                          <tr key={c.id} className="hover:bg-gray-50 transition-colors">
                            <td className="px-3 py-3 font-medium text-gray-900">{formatPrice(c.totalAmount)}</td>
                            <td className="px-3 py-3 text-gray-700">{c.credits.toLocaleString()}건</td>
                            <td className="px-3 py-3 text-gray-600">{paymentMethodLabel(c.payMethod)}</td>
                            <td className="px-3 py-3">
                              <StatusBadge {...chargeStatus(c.payStatus)} />
                            </td>
                            <td className="px-3 py-3 text-gray-400 text-xs">
                              {fmtDate(c.createdAt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  </>
                ) : (
                  <EmptyState card={false} compact icon={<Inbox size={24} />} title="충전 내역이 없어요" />
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
