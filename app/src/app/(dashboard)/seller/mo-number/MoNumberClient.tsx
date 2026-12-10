"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Copy,
  Check,
  MessageSquare,
  ShieldAlert,
  Inbox,
  FileText,
  Store,
  Tag,
  Send,
  Phone,
  CheckCircle2,
  XCircle,
  Link2,
} from "lucide-react";
import MoPurchaseLinkPanel from "@/components/shared/MoPurchaseLinkPanel";
import { useAppDialog } from "@/components/shared/AppDialog";
import Pagination, { usePagination } from "@/components/shared/Pagination";
import { copyText } from "@/lib/clipboard";
import { PageHeader } from "@/components/ui/PageHeader";
import { Tabs } from "@/components/ui/Tabs";
import { Button, buttonClass } from "@/components/ui/Button";
import { Switch } from "@/components/ui/Switch";
import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { fmtDateTime } from "@/lib/format";
import {
  formatPhone,
  renderMtTemplate,
  mtLengthInfo,
  MT_TEMPLATE_VARS,
  SMS_MAX_BYTES,
} from "@/lib/moTemplate";

type Tab = "mt" | "link" | "send" | "banned" | "inbox";

interface MtLogRow {
  id: string;
  phoneMasked: string;
  body: string;
  ok: boolean;
  errorMessage: string | null;
  sentAt: string;
}

interface Settings {
  moNumber: string | null;
  /** 1588 대표번호 뒤에 붙는 셀러 고유번호 4자리 */
  moCode: string | null;
  representativeNumber: string | null;
  moEnabled: boolean;
  mtTemplate: string;
  bannedWords: string;
  defaultTemplate: string;
  shopUrl: string;
  /** 주문서 바로가기 짧은 주소 */
  orderUrl: string;
  shopName: string;
  preview: string;
  providerConnected: boolean;
  providerName: string;
  /** 구매링크 회신 문구 (비면 기본 문구) */
  linkTemplate: string;
  linkDefaultTemplate: string;
  linkPreview: string;
  /** 구매링크 주소 틀 — 뒤에 번호만 붙이면 된다 */
  linkBaseUrl: string;
}

/** 변수 버튼에 붙일 아이콘 */
const VAR_ICONS: Record<string, typeof FileText> = {
  "{{주문서}}": FileText,
  "{{셀러샵}}": Store,
  "{{셀러명}}": Tag,
};

/** 미리보기 말풍선 안에서 링크만 파란 글씨로 보여 준다 */
function LinkifiedText({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return (
    <>
      {parts.map((part, i) =>
        /^https?:\/\//.test(part) ? (
          <span key={i} className="text-blue-600 underline break-all">
            {part}
          </span>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

interface MoMessageRow {
  id: string;
  /** 셀러 화면에는 전체 번호를 보여준다 (방송에는 끝 4자리만 나감) */
  fromPhone: string;
  fromMasked: string;
  body: string;
  blocked: boolean;
  blockReason: string | null;
  ytPosted: boolean;
  ytSkipReason: string | null;
  mtSent: boolean;
  mtSkipReason: string | null;
  /** 구매링크가 나간 건이면 그 상품 번호 ("3" / "3,5") */
  linkNos?: string | null;
  receivedAt: string;
}


/**
 * 응답을 안전하게 JSON 으로 읽는다.
 *
 * 서버가 500 을 내면 본문이 비어 있거나 HTML 이라 res.json() 이
 * "Unexpected end of JSON input" 같은 알 수 없는 오류를 던진다.
 * 사용자에게는 무엇이 잘못됐는지 알 수 있는 문구를 보여준다.
 */
async function readJson(res: Response): Promise<any> {
  const text = await res.text().catch(() => "");
  if (!text.trim()) {
    throw new Error(
      res.ok
        ? "서버가 빈 응답을 보냈습니다. 잠시 후 다시 시도해 주세요."
        : `일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요. 계속되면 고객센터로 문의해 주세요. (오류 코드 ${res.status})`,
    );
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(
      `일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요. 계속되면 고객센터로 문의해 주세요. (오류 코드 ${res.status})`,
    );
  }
}

export default function MoNumberClient() {
  const [tab, setTab] = useState<Tab>("mt");
  const [s, setS] = useState<Settings | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  // 설정 불러오기 실패 시 "다시 시도" 로 올리는 값
  const [reloadKey, setReloadKey] = useState(0);

  const [mtTemplate, setMtTemplate] = useState("");
  // 셀러샵 판매 방식 — "상품 진열해서 팔기" 면 주문서 링크가 셀러샵 홈으로 열린다는 걸 알려 준다
  const [shopMode, setShopMode] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/seller/shop-mode", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (alive && d?.mode) setShopMode(String(d.mode));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const [bannedWords, setBannedWords] = useState("");
  const [saving, setSaving] = useState(false);
  // 저장·발송 결과는 공용 토스트로 (오류는 빨간색으로 더 오래 보인다)
  const toast = useToast();
  const { appConfirm } = useAppDialog();
  const [copied, setCopied] = useState(false);

  const [messages, setMessages] = useState<MoMessageRow[]>([]);
  const [msgLoading, setMsgLoading] = useState(false);
  const [msgError, setMsgError] = useState<string | null>(null);
  const [msgReload, setMsgReload] = useState(0);
  // 받은 문자는 20건씩 끊어서 보여준다 (공용 페이지 기준)
  const {
    pageItems: pagedMessages,
    page: msgPage,
    setPage: setMsgPage,
    totalPages: msgTotalPages,
  } = usePagination(messages, 20);

  // 번호 미배정일 때 안내할 고객센터 연락처 (공개 조회 API — 실패해도 화면은 그대로)
  const [contact, setContact] = useState<{ phone?: string; email?: string; operatingHours?: string } | null>(null);

  // ── MT 능동 발송 탭 ──
  const [sendPhones, setSendPhones] = useState("");
  const [sendBody, setSendBody] = useState("");
  const [sending, setSending] = useState(false);
  const [mtLogs, setMtLogs] = useState<MtLogRow[]>([]);
  const [mtLogLoading, setMtLogLoading] = useState(false);

  const flash = (m: string, tone: "ok" | "error" = "ok") => {
    if (tone === "error") toast.error(m, { duration: 5000 });
    else toast.success(m);
  };

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setErr(null);
    (async () => {
      try {
        const res = await fetch("/api/seller/mo-number", { cache: "no-store" });
        const data = await readJson(res);
        if (!res.ok) throw new Error(data.error || "설정을 불러오지 못했습니다.");
        if (!alive) return;
        setS(data);
        setMtTemplate(data.mtTemplate || "");
        setBannedWords(data.bannedWords || "");
      } catch (e: any) {
        if (alive) setErr(e.message);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [reloadKey]);

  // 번호가 아직 없을 때만 고객센터 연락처를 불러온다
  const unassigned = !!s && !s.moNumber && !s.moCode;
  useEffect(() => {
    if (!unassigned) return;
    let alive = true;
    fetch("/api/admin/contact-settings")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        // 관리자가 고객센터를 아직 설정하지 않아 기본 예시값(02-1234-5678)이 오면 전화 버튼을 숨긴다
        if (alive && d)
          setContact({
            phone: d.phone === "02-1234-5678" ? "" : d.phone,
            email: d.email,
            operatingHours: d.operatingHours,
          });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [unassigned]);

  useEffect(() => {
    if (tab !== "inbox") return;
    let alive = true;
    setMsgLoading(true);
    setMsgError(null);
    fetch("/api/seller/mo-messages", { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || "받은 문자를 불러오지 못했습니다.");
        return d;
      })
      .then((d) => {
        if (alive && d.messages) setMessages(d.messages);
      })
      .catch((e: any) => {
        if (alive) setMsgError(e?.message || "받은 문자를 불러오지 못했습니다.");
      })
      .finally(() => alive && setMsgLoading(false));
    return () => {
      alive = false;
    };
  }, [tab, msgReload]);

  // 발송 탭 진입 시 이력을 불러온다
  const loadMtLogs = () => {
    setMtLogLoading(true);
    fetch("/api/seller/mt/logs", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.logs)) setMtLogs(d.logs);
      })
      .catch(() => {})
      .finally(() => setMtLogLoading(false));
  };

  useEffect(() => {
    if (tab !== "send") return;
    loadMtLogs();
    // 문구가 비어 있으면 자동 회신 문자 미리보기를 기본값으로 채워 준다
    setSendBody((prev) => (prev.trim() ? prev : s?.preview ?? ""));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  // 입력한 전화번호 파싱 (줄바꿈·쉼표 구분, 숫자만, 중복 제거)
  // 형식이 맞지 않아 빠진 줄과 중복으로 빠진 개수도 함께 계산해 화면에 알려 준다.
  const { parsedPhones, invalidPhoneLines, duplicatePhoneCount } = useMemo(() => {
    const tokens = sendPhones
      .split(/[\n,]+/)
      .map((p) => p.trim())
      .filter(Boolean);
    const valid: string[] = [];
    const invalid: string[] = [];
    for (const t of tokens) {
      const digits = t.replace(/[^0-9]/g, "");
      if (digits.length >= 9 && digits.length <= 15) valid.push(digits);
      else invalid.push(t);
    }
    const unique = Array.from(new Set(valid));
    return {
      parsedPhones: unique,
      invalidPhoneLines: invalid,
      duplicatePhoneCount: valid.length - unique.length,
    };
  }, [sendPhones]);

  const sendLen = useMemo(() => mtLengthInfo(sendBody), [sendBody]);

  const sendMtNow = async () => {
    if (parsedPhones.length === 0) {
      flash("유효한 전화번호를 입력해 주세요.", "error");
      return;
    }
    if (!sendBody.trim()) {
      flash("발송할 문구를 입력해 주세요.", "error");
      return;
    }
    if (sendLen.kind === "OVER") {
      flash("문구가 너무 깁니다. 길이를 줄여 주세요.", "error");
      return;
    }
    const ok = await appConfirm({
      title: "문자를 보낼까요?",
      message: `${parsedPhones.length}명에게 문자를 보냅니다. 문자 요금이 발생합니다.`,
      confirmText: "보내기",
      cancelText: "취소",
    });
    if (!ok) return;
    setSending(true);
    try {
      const res = await fetch("/api/seller/mt/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phones: parsedPhones, body: sendBody }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(data.error || "발송에 실패했습니다.");
      flash(
        `발송 완료 · 성공 ${data.sent}건${data.failed ? ` / 실패 ${data.failed}건` : ""}`,
      );
      setSendPhones("");
      loadMtLogs();
    } catch (e: any) {
      flash(e.message, "error");
    } finally {
      setSending(false);
    }
  };

  const save = async (patch: Record<string, unknown>, msg: string) => {
    setSaving(true);
    try {
      const res = await fetch("/api/seller/mo-number", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(data.error || "저장에 실패했습니다.");
      setS((prev) => (prev ? { ...prev, ...data } : prev));
      flash(msg);
    } catch (e: any) {
      flash(e.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const copyNumber = async () => {
    if (!s?.moNumber) return;
    const ok = await copyText(s.moNumber);
    if (!ok) {
      flash("복사하지 못했습니다. 번호를 길게 눌러 직접 복사해 주세요.", "error");
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // 변수 버튼을 누르면 글 맨 끝이 아니라 커서가 있는 자리에 들어간다
  // 클릭 시 템플릿 코드 대신 실제 값(URL, 샵 이름)을 삽입한다
  const taRef = useRef<HTMLTextAreaElement | null>(null);
  const insertVar = (key: string) => {
    // 각 템플릿 변수 키에 대응하는 실제 값 맵
    const varValueMap: Record<string, string> = {
      "{{셀러샵}}": s?.shopUrl ?? "",
      "{{셀러명}}": s?.shopName ?? "",
      "{{주문서}}": s?.orderUrl ?? "",
    };
    const value = varValueMap[key] ?? key;
    const ta = taRef.current;
    if (!ta) {
      setMtTemplate((prev) => prev + value);
      return;
    }
    const start = ta.selectionStart ?? mtTemplate.length;
    const end = ta.selectionEnd ?? start;
    setMtTemplate(mtTemplate.slice(0, start) + value + mtTemplate.slice(end));
    requestAnimationFrame(() => {
      ta.focus();
      const pos = start + value.length;
      ta.setSelectionRange(pos, pos);
    });
  };

  // 저장하지 않아도 지금 쓰고 있는 문구 그대로 미리보기가 갱신된다
  const livePreview = useMemo(() => {
    if (!s) return "";
    return renderMtTemplate(mtTemplate, {
      shopUrl: s.shopUrl,
      orderUrl: s.orderUrl,
      shopName: s.shopName,
    });
  }, [mtTemplate, s]);
  const len = useMemo(() => mtLengthInfo(livePreview), [livePreview]);

  const header = (
    <PageHeader
      title="평생번호 문자주문"
      description="시청자가 이 번호로 문자를 보내면 방송 채팅에 표시되고, 자동 회신 문자가 발송됩니다."
    />
  );

  if (loading) {
    return (
      <div>
        {header}
        <LoadingState label="평생번호 설정을 불러오는 중..." />
      </div>
    );
  }
  if (err || !s) {
    return (
      <div>
        {header}
        <ErrorState message={err || undefined} onRetry={() => setReloadKey((n) => n + 1)} />
      </div>
    );
  }

  return (
    <div>
      {header}

      {/* 내 번호 */}
      <div className="rounded-xl border border-brand-200 bg-brand-50 p-5">
        <p className="text-[12px] font-bold text-brand-700">내 평생번호</p>
        {s.moNumber ? (
          /* ① 완전 배정 — 대표번호 + 고유코드 모두 있음 */
          <div className="flex items-center gap-3 mt-1.5 flex-wrap">
            <span className="text-[26px] font-extrabold text-gray-900 tracking-tight tabular-nums">
              {formatPhone(s.moNumber)}
            </span>
            <Button
              size="sm"
              onClick={copyNumber}
              icon={copied ? <Check size={13} /> : <Copy size={13} />}
            >
              {copied ? "복사됨" : "복사"}
            </Button>
          </div>
        ) : s.moCode && !s.representativeNumber ? (
          /* ② 고유코드는 배정됐으나 대표번호 미설정 */
          <div className="mt-1.5">
            <div className="flex items-center gap-2">
              <span className="text-[20px] font-extrabold text-gray-400 tabular-nums tracking-tight">
                ????-????-<span className="text-brand-600">{s.moCode}</span>
              </span>
            </div>
            <p className="text-[12px] text-brand-700 bg-white border border-brand-200 rounded-xl px-3 py-2 mt-2 leading-relaxed">
              고유번호 <b>{s.moCode}</b>가 배정되었습니다. 대표번호는 관리자가 설정 중입니다.
              설정이 완료되면 전체 번호가 표시됩니다.
            </p>
          </div>
        ) : (
          /* ③ 미배정 */
          <div className="mt-1.5">
            <p className="text-[14px] text-gray-600">
              아직 평생번호가 배정되지 않았습니다. 고객센터로 &ldquo;평생번호 신청&rdquo;을 문의해 주시면
              번호를 배정해 드려요.
            </p>
            {contact && (contact.phone || contact.email) && (
              <div className="mt-2.5 flex flex-wrap gap-2">
                {contact.phone && (
                  <a
                    href={`tel:${contact.phone.replace(/[^0-9+]/g, "")}`}
                    className={buttonClass("primary", "md")}
                  >
                    <Phone size={13} /> 평생번호 신청 문의 {contact.phone}
                  </a>
                )}
                {contact.email && (
                  <a
                    href={`mailto:${contact.email}?subject=${encodeURIComponent("평생번호 신청 문의")}`}
                    className={buttonClass("secondary", "md")}
                  >
                    이메일로 문의
                  </a>
                )}
              </div>
            )}
            {contact?.operatingHours && (
              <p className="text-[11.5px] text-gray-500 mt-1.5">상담 시간: {contact.operatingHours}</p>
            )}
          </div>
        )}

        <div
          className={`flex items-center gap-3 mt-4 select-none ${
            unassigned && !s.moEnabled ? "opacity-60" : ""
          }`}
        >
          <Switch
            checked={s.moEnabled}
            disabled={unassigned && !s.moEnabled}
            loading={saving}
            label="문자 받기 사용"
            onChange={(next) => save({ moEnabled: next }, "저장되었습니다")}
          />
          <span className="text-[13px] font-semibold text-gray-700">문자 받기 사용</span>
        </div>
        {unassigned && !s.moEnabled && (
          <p className="text-[11.5px] text-gray-500 mt-1">평생번호가 배정된 뒤에 켤 수 있어요.</p>
        )}

        {!s.providerConnected && (
          <p className="mt-3 text-[12px] text-brand-800 bg-brand-100 border border-brand-200 rounded-xl px-3 py-2 leading-relaxed">
            준비 중인 기능이에요. 설정은 미리 해 두실 수 있어요. (준비가 끝나기 전에는 문자가 실제로
            발송·회신되지 않아요)
          </p>
        )}
      </div>

      {/* 탭 — 공용 밑줄형 (좁은 화면은 가로 스크롤 + 페이드 힌트) */}
      <Tabs<Tab>
        className="mt-6 mb-4"
        ariaLabel="평생번호 메뉴"
        value={tab}
        onChange={setTab}
        items={[
          { key: "mt", label: "자동 회신 문자", icon: <MessageSquare size={14} /> },
          { key: "link", label: "구매링크 보내기", icon: <Link2 size={14} /> },
          { key: "send", label: "문자 주문서 발송", icon: <Send size={14} /> },
          { key: "banned", label: "금칙어", icon: <ShieldAlert size={14} /> },
          { key: "inbox", label: "문자 주문 내역", icon: <Inbox size={14} /> },
        ]}
      />

      {tab === "mt" && (
        <div className="space-y-4">
          {/* ── 문구 편집 ─────────────────────────────────── */}
          <div className="rounded-xl border border-gray-100 bg-white p-5">
            <p className="text-[13px] font-bold text-gray-800">자동 회신 문자 내용</p>
            <p className="text-[12px] text-gray-500 mt-1 leading-relaxed">
              시청자가 문자를 보내면 이 내용이 자동으로 회신됩니다.{" "}
              <b>같은 번호에는 하루 한 번만</b> 발송돼 문자 비용이 낭비되지 않습니다.
            </p>

            <textarea
              ref={taRef}
              value={mtTemplate}
              onChange={(e) => setMtTemplate(e.target.value)}
              rows={5}
              placeholder={s.defaultTemplate}
              className="mt-3 w-full rounded-xl border border-gray-200 p-3 text-[13px] leading-relaxed focus:outline-none focus:border-brand-400 focus:ring-1 focus:ring-brand-200"
            />

            {/* 변수 버튼 — 커서가 있는 자리에 들어간다 */}
            <p className="text-[11.5px] font-bold text-gray-400 mt-4 mb-2">눌러서 넣기</p>
            <div className="flex flex-wrap gap-2">
              {MT_TEMPLATE_VARS.map((v) => {
                const VIcon = VAR_ICONS[v.key] ?? Tag;
                const used = mtTemplate.includes(v.key);
                return (
                  <button
                    key={v.key}
                    type="button"
                    onClick={() => insertVar(v.key)}
                    title={v.hint}
                    className={`group inline-flex items-center gap-2 rounded-xl border pl-2 pr-3 py-2 text-left transition-colors ${
                      used
                        ? "border-brand-300 bg-brand-50/60 hover:bg-brand-50"
                        : "border-gray-200 bg-white hover:border-brand-300 hover:bg-brand-50/40"
                    }`}
                  >
                    <span
                      className={`w-[22px] h-[22px] rounded-md flex items-center justify-center flex-none transition-colors ${
                        used ? "bg-brand-600 text-white" : "bg-brand-50 text-brand-700"
                      }`}
                    >
                      <VIcon size={12} />
                    </span>
                    <span className="flex flex-col leading-tight">
                      <span className="text-[12.5px] font-bold text-gray-700">{v.label}</span>
                      <span className="text-[10.5px] text-gray-400 tabular-nums">{v.key}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="text-[11.5px] text-gray-400 mt-2.5 leading-relaxed">
              주문서 링크를 넣지 않으면 셀러샵 주문서 링크가 문구 끝에 자동으로 추가됩니다.
            </p>
            {shopMode === "PRODUCTS" && (
              <p className="mt-2 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-[12px] leading-relaxed text-brand-800">
                셀러샵 판매 방식이 <b>상품 진열해서 팔기</b>라서, 주문서 링크({"{{주문서}}"})는 셀러샵 홈으로 열려요.
                상품을 보여 주려면 <b>셀러샵</b>({"{{셀러샵}}"}) 링크를 넣어 주세요. 상품 번호 구매링크는 그대로 주문서로 받아요.
              </p>
            )}

            {len.kind === "OVER" && (
              <p className="mt-3 text-[12px] text-red-600">
                문구가 최대 길이({len.limit}바이트)를 넘었습니다. 줄여야 저장할 수 있어요.
              </p>
            )}
            <Button
              size="lg"
              className="mt-4"
              onClick={() => save({ mtTemplate }, "저장되었습니다")}
              disabled={len.kind === "OVER"}
              loading={saving}
            >
              저장
            </Button>
          </div>

          {/* ── 실제 발송 미리보기 ────────────────────────── */}
          <div className="rounded-xl border border-gray-100 bg-white p-5">
            <p className="text-[13px] font-bold text-gray-800">실제 발송 미리보기</p>
            <p className="text-[12px] text-gray-500 mt-1 leading-relaxed">
              시청자 휴대폰에 이렇게 도착합니다. 저장하지 않아도 쓰는 대로 바뀝니다.
            </p>

            <div className="mt-3 rounded-xl bg-gray-100 border border-gray-200 p-4">
              <p className="text-center text-[11.5px] text-gray-400 tabular-nums mb-3">
                {s.moNumber ? formatPhone(s.moNumber) : "번호 배정 전"} · 방금
              </p>

              <div className="max-w-[86%] rounded-2xl rounded-bl-sm bg-white px-4 py-3 shadow-sm">
                <p className="text-[13px] leading-relaxed text-gray-900 whitespace-pre-wrap break-words">
                  <LinkifiedText text={livePreview} />
                </p>
              </div>
              <p className="text-[10.5px] text-gray-400 mt-1.5 pl-1">받는 사람에게 이렇게 보입니다</p>

              {/* 길이 · 요금 구분 */}
              <div className="mt-4 pt-3 border-t border-dashed border-gray-300 flex flex-wrap items-center gap-x-3 gap-y-2">
                <StatusBadge {...lengthBadge(len.kind)} />

                <span className="flex-1 min-w-[120px] h-[5px] rounded-full bg-gray-200 overflow-hidden">
                  <span
                    className={`block h-full rounded-full transition-[width] ${
                      len.kind === "SMS" ? "bg-emerald-600" : "bg-brand-500"
                    }`}
                    style={{ width: `${Math.round(len.ratio * 100)}%` }}
                  />
                </span>

                <span className="text-[12px] text-gray-500 tabular-nums whitespace-nowrap">
                  {len.bytes} / {len.limit} 바이트
                </span>
              </div>

              {len.kind === "LMS" && (
                <p className="mt-2.5 text-[11.5px] text-brand-800 bg-brand-50 border border-brand-200 rounded-xl px-3 py-2 leading-relaxed">
                  {SMS_MAX_BYTES}바이트를 넘어 장문(LMS)으로 나갑니다. 단문보다 요금이 비쌉니다.
                  {" "}
                  <b>{len.overSmsBy}바이트</b>만 줄이면 단문으로 돌아옵니다.
                  {" "}
                  <span className="text-brand-700">한글 1자 = 2바이트, 영문·숫자 1자 = 1바이트</span>
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 탭을 옮겨도 작성 중인 회신 문구·상품 목록이 사라지지 않도록 항상 마운트해 두고 숨기기만 한다 */}
      <div className={tab === "link" ? "" : "hidden"}>
        <MoPurchaseLinkPanel
          settings={{
            shopName: s.shopName,
            linkTemplate: s.linkTemplate ?? "",
            linkDefaultTemplate: s.linkDefaultTemplate ?? "",
            linkPreview: s.linkPreview ?? "",
            linkBaseUrl: s.linkBaseUrl ?? "",
            providerConnected: s.providerConnected,
          }}
          saving={saving}
          onSaveTemplate={(t) => save({ linkTemplate: t }, "구매링크 회신 문구가 저장되었습니다.")}
        />
      </div>

      {tab === "send" && (
        <div className="space-y-4">

          {/* ── 수신번호 입력 ─────────────────────────────── */}
          <div className="rounded-xl border border-gray-100 bg-white p-5">
            <div className="flex items-center gap-2">
              <Phone size={15} className="text-brand-600" />
              <p className="text-[13px] font-bold text-gray-800">받는 사람 전화번호</p>
            </div>
            <p className="text-[12px] text-gray-500 mt-1 leading-relaxed">
              한 줄에 하나씩 입력해 주세요. 쉼표로 구분해도 됩니다. (예: 010-1234-5678)
            </p>
            <textarea
              value={sendPhones}
              onChange={(e) => setSendPhones(e.target.value)}
              rows={6}
              placeholder={"01012345678\n010-2345-6789"}
              className="mt-3 w-full rounded-xl border border-gray-200 p-3 text-[13px] leading-relaxed tabular-nums focus:outline-none focus:border-brand-400 focus:ring-1 focus:ring-brand-200"
            />
            <p className="text-[12px] text-gray-500 mt-2">
              보낼 대상{" "}
              <b className="text-brand-700 tabular-nums">{parsedPhones.length}</b>명
              {duplicatePhoneCount > 0 && (
                <span className="text-gray-400"> · 중복 {duplicatePhoneCount}개 제외</span>
              )}
            </p>
            {invalidPhoneLines.length > 0 && (
              <p className="text-[12px] text-red-600 mt-1 leading-relaxed break-all">
                형식이 맞지 않아 제외된 줄 {invalidPhoneLines.length}개:{" "}
                {invalidPhoneLines.slice(0, 3).join(", ")}
                {invalidPhoneLines.length > 3 ? ` 외 ${invalidPhoneLines.length - 3}개` : ""}
              </p>
            )}
          </div>

          {/* ── 발송 문구 ─────────────────────────────────── */}
          <div className="rounded-xl border border-gray-100 bg-white p-5">
            <div className="flex items-center gap-2">
              <MessageSquare size={15} className="text-brand-600" />
              <p className="text-[13px] font-bold text-gray-800">발송 문구</p>
            </div>
            <p className="text-[12px] text-gray-500 mt-1 leading-relaxed">
              자동 회신 문자 문구가 기본으로 채워집니다. 그대로 보내거나 자유롭게 수정하세요.
            </p>
            <textarea
              value={sendBody}
              onChange={(e) => setSendBody(e.target.value)}
              rows={5}
              placeholder="발송할 문자 내용을 입력하세요"
              className="mt-3 w-full rounded-xl border border-gray-200 p-3 text-[13px] leading-relaxed focus:outline-none focus:border-brand-400 focus:ring-1 focus:ring-brand-200"
            />
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
              <StatusBadge {...lengthBadge(sendLen.kind)} />
              <span className="text-[12px] text-gray-500 tabular-nums whitespace-nowrap">
                {sendLen.bytes} / {sendLen.limit} 바이트
              </span>
            </div>

            {sendLen.kind === "OVER" && (
              <p className="mt-2 text-[12px] text-red-600">
                문구가 최대 길이({sendLen.limit}바이트)를 넘었습니다. 줄여야 보낼 수 있어요.
              </p>
            )}
            <Button
              size="lg"
              className="mt-4"
              onClick={sendMtNow}
              disabled={parsedPhones.length === 0 || !sendBody.trim() || sendLen.kind === "OVER"}
              loading={sending}
              icon={<Send size={15} />}
            >
              {sending ? "발송 중…" : `${parsedPhones.length}명에게 발송`}
            </Button>
          </div>

          {/* ── 발송 이력 ─────────────────────────────────── */}
          <div className="rounded-xl border border-gray-100 bg-white overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100">
              <p className="text-[13px] font-bold text-gray-800">발송 이력</p>
              <span className="text-[11.5px] text-gray-400">최근 200건 · 번호 끝 4자리</span>
            </div>
            {mtLogLoading ? (
              <LoadingState compact />
            ) : mtLogs.length === 0 ? (
              <EmptyState
                card={false}
                compact
                icon={<Send size={24} />}
                title="발송 이력이 없어요"
                description="위에서 문자를 보내면 여기에 기록됩니다"
              />
            ) : (
              <ul className="divide-y divide-gray-100">
                {mtLogs.map((l) => (
                  <li key={l.id} className="flex items-start gap-3 px-5 py-3">
                    <span className="mt-0.5 shrink-0">
                      {l.ok ? (
                        <CheckCircle2 size={16} className="text-emerald-600" />
                      ) : (
                        <XCircle size={16} className="text-red-500" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[13px] font-bold text-gray-900 tabular-nums">
                          ****{l.phoneMasked}
                        </span>
                        <span className="text-[11px] text-gray-400 tabular-nums">
                          {fmtDateTime(l.sentAt)}
                        </span>
                      </div>
                      <p className="text-[12.5px] text-gray-600 mt-0.5 whitespace-pre-wrap break-words line-clamp-2">
                        {l.body}
                      </p>
                      {!l.ok && l.errorMessage && (
                        <p className="text-[11.5px] text-red-500 mt-0.5">{l.errorMessage}</p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {tab === "banned" && (
        <div className="rounded-xl border border-gray-100 bg-white p-5">
          <p className="text-[13px] font-bold text-gray-800">금칙어</p>
          <p className="text-[12px] text-gray-500 mt-1 leading-relaxed">
            여기 등록한 단어가 들어간 문자는 <b>방송 채팅에 표시되지 않고 회신도 나가지 않습니다.</b>
            <br />한 줄에 하나씩, 또는 쉼표로 구분해 주세요.
          </p>

          <textarea
            value={bannedWords}
            onChange={(e) => setBannedWords(e.target.value)}
            rows={6}
            placeholder={"욕설\n광고\n비방"}
            className="mt-3 w-full rounded-xl border border-gray-200 p-3 text-[13px] leading-relaxed focus:outline-none focus:border-brand-400 focus:ring-1 focus:ring-brand-200"
          />

          <Button size="lg" className="mt-4" onClick={() => save({ bannedWords }, "저장되었습니다")} loading={saving}>
            저장
          </Button>
        </div>
      )}

      {tab === "inbox" && (
        <div className="rounded-xl border border-gray-100 bg-white overflow-hidden">
          {msgLoading ? (
            <LoadingState label="받은 문자를 불러오는 중..." />
          ) : msgError ? (
            <ErrorState card={false} message={msgError} onRetry={() => setMsgReload((n) => n + 1)} />
          ) : messages.length === 0 ? (
            <EmptyState
              card={false}
              icon={<Inbox size={24} />}
              title="받은 문자가 없어요"
              description="시청자가 평생번호로 문자를 보내면 여기에 쌓입니다"
            />
          ) : (
            <>
            <ul className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
              {pagedMessages.map((m) => (
                <li
                  key={m.id}
                  className={`rounded-xl border p-4 flex flex-col gap-2.5 ${
                    m.blocked ? "border-red-200 bg-red-50/40" : "border-gray-200 bg-white"
                  }`}
                >
                  {/* 보낸 사람 — 셀러에게는 전체 번호를 보여준다 */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold text-gray-400">보낸 사람</p>
                      <p className="text-[15px] font-extrabold text-gray-900 tabular-nums truncate">
                        {m.fromPhone}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await copyText(m.fromPhone);
                        flash(ok ? "번호를 복사했습니다." : "복사하지 못했습니다.", ok ? "ok" : "error");
                      }}
                      className={buttonClass("secondary", "sm", { className: "shrink-0" })}
                    >
                      번호 복사
                    </button>
                  </div>

                  {/* 문자 내용 */}
                  <div className="rounded-xl bg-gray-50 border border-gray-100 px-3 py-2.5 min-h-[64px]">
                    <p className="text-[13.5px] text-gray-800 whitespace-pre-wrap break-words leading-relaxed">
                      {m.body || "(내용 없음)"}
                    </p>
                  </div>

                  {/* 받은 시간 */}
                  <p className="text-[11.5px] text-gray-400">{fmtDateTime(m.receivedAt)} 수신</p>

                  {/* 처리 상태 */}
                  <div className="flex flex-wrap gap-1.5 pt-2.5 border-t border-gray-100 mt-auto">
                    {m.blocked && <Pill tone="red">{m.blockReason || "차단됨"}</Pill>}
                    {m.ytPosted ? (
                      <Pill tone="green">방송 채팅 노출</Pill>
                    ) : (
                      <Pill tone="gray">{m.ytSkipReason || "미노출"}</Pill>
                    )}
                    {m.mtSent ? (
                      <Pill tone="green">
                        {m.linkNos ? `구매링크 회신 · ${m.linkNos.split(",").join("번, ")}번` : "회신 발송"}
                      </Pill>
                    ) : (
                      <Pill tone="gray">{m.mtSkipReason || "회신 안 함"}</Pill>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <Pagination currentPage={msgPage} totalPages={msgTotalPages} onPageChange={setMsgPage} />
            </>
          )}
        </div>
      )}
    </div>
  );
}

// 받은 문자 처리 상태 배지 — 공용 StatusBadge (green=성공, red=차단, gray=안 함)
function Pill({ tone, children }: { tone: "green" | "red" | "gray"; children: React.ReactNode }) {
  const t: StatusTone = tone === "green" ? "success" : tone === "red" ? "danger" : "neutral";
  return <StatusBadge tone={t} className="whitespace-normal">{children}</StatusBadge>;
}

// 문자 길이 구분 배지 (단문=success, 장문=pending, 초과=danger)
function lengthBadge(kind: string): { label: string; tone: StatusTone } {
  if (kind === "SMS") return { label: "SMS · 단문", tone: "success" };
  if (kind === "LMS") return { label: "LMS · 장문", tone: "pending" };
  return { label: "길이 초과", tone: "danger" };
}
