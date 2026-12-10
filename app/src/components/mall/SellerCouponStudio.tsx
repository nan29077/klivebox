"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Gift,
  Loader2,
  Palette,
  ShieldCheck,
  Sparkles,
  Ticket,
  X,
} from "lucide-react";
import { MALL_NAME } from "@/lib/accountLabels";
import {
  COUPON_TEMPLATES,
  DEFAULT_COUPON_DESIGN,
  type CouponDesign,
} from "@/lib/mall/coupon-design";
import CouponArtwork from "./CouponArtwork";
import "./coupon-studio.css";
type Code = { id: string; code: string; name: string; isActive: boolean };
type Issued = {
  id: string;
  token?: string;
  design: CouponDesign | null;
  phoneHint: string;
  issuerName: string;
  createdAt: string;
  expiresAt: string;
  status: string;
  usedByName: string | null;
  revenue: number;
  paidOrders: number;
};
type Data = {
  issuerName: string;
  discountRate: number;
  items: Issued[];
  page: number;
  take: number;
  total: number;
  demo?: boolean;
  summary: { issued: number; used: number };
};
type Result = { id: string; token: string; expiresAt: string };
const label: Record<string, string> = {
  ACTIVE: "등록 대기",
  USED: "등록 완료",
  EXPIRED: "기간 만료·회수",
  BLOCKED: "원본 코드 사용 불가",
};
const money = (n: number) => n.toLocaleString("ko-KR") + "원";
export default function SellerCouponStudio({
  codes,
  discountRate,
}: {
  codes: Code[];
  discountRate: number;
}) {
  const [design, setDesign] = useState<CouponDesign>({
      ...DEFAULT_COUPON_DESIGN,
    }),
    [phone, setPhone] = useState(""),
    [days, setDays] = useState("14"),
    [codeId, setCodeId] = useState("");
  const [data, setData] = useState<Data | null>(null),
    [page, setPage] = useState(1),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [result, setResult] = useState<Result | null>(null),
    [copied, setCopied] = useState(false),
    [confirmRevoke, setConfirmRevoke] = useState<Issued | null>(null),
    [revokeBusy, setRevokeBusy] = useState(false);
  const requestId = useRef<string>(""),
    [origin, setOrigin] = useState("");
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/seller/mall/coupon-studio?page=" + page, {
        cache: "no-store",
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setData(d);
    } catch (e) {
      setError((e as Error).message || "발급 내역을 불러오지 못했어요.");
    }
  }, [page]);
  useEffect(() => {
    setOrigin(window.location.origin);
    load();
  }, [load]);
  useEffect(() => {
    if (!codeId && codes.some((c) => c.isActive))
      setCodeId(codes.find((c) => c.isActive)!.id);
  }, [codes, codeId]);
  const resetRequest = () => {
    requestId.current = "";
    setResult(null);
    setCopied(false);
  };
  const edit = (patch: Partial<CouponDesign>) => {
    resetRequest();
    setDesign((d) => ({ ...d, ...patch }));
  };
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setCopied(false);
    if (!requestId.current) requestId.current = crypto.randomUUID();
    try {
      const r = await fetch("/api/seller/mall/coupon-studio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...design,
          phone,
          days: Number(days),
          codeId,
          requestId: requestId.current,
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setResult(d);
      setPhone("");
      requestId.current = "";
      await load();
    } catch (e) {
      setError(
        (e as Error).message || "발급하지 못했어요. 다시 시도해 주세요.",
      );
    } finally {
      setBusy(false);
    }
  };
  const recordDelivery = async (id: string, action: string) => {
    const r = await fetch("/api/seller/mall/coupon-studio", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action }),
    });
    if (!r.ok)
      setError("쿠폰은 저장·복사했지만 준비 이력은 기록하지 못했어요.");
  };
  const copy = async (token: string) => {
    try {
      await navigator.clipboard.writeText(
        origin + "/mall/coupon/" + encodeURIComponent(token),
      );
      setCopied(true);
      if (result) await recordDelivery(result.id, "LINK_COPIED");
    } catch {
      setError("링크를 복사하지 못했어요. 브라우저 권한을 확인해 주세요.");
    }
  };
  const revoke = async () => {
    if (!confirmRevoke) return;
    setRevokeBusy(true);
    setError("");
    try {
      const r = await fetch("/api/seller/mall/coupon-studio", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: confirmRevoke.id }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      if (result?.id === confirmRevoke.id) setResult(null);
      setConfirmRevoke(null);
      await load();
    } catch (e) {
      setError((e as Error).message || "회수하지 못했어요.");
    } finally {
      setRevokeBusy(false);
    }
  };
  const rate = data?.discountRate ?? discountRate;
  return (
    <section
      className={
        "coupon-studio " +
        (MALL_NAME.includes("바이브릭스") ? "coupon-warm" : "")
      }
      aria-labelledby="coupon-studio-title"
    >
      <div className="coupon-section-head">
        <div>
          <p className="coupon-eyebrow">
            <Palette aria-hidden /> THE COUPON ATELIER
          </p>
          <h2 id="coupon-studio-title">나만의 쿠폰 디자인</h2>
          <p className="coupon-subtitle">
            취향을 담은 열 가지 초대장. 문구를 바꾸고, 한 분만을 위한 쿠폰을
            만들어 보세요.
          </p>
        </div>
        <span className="coupon-pill">
          <ShieldCheck aria-hidden /> 수신자 전용
        </span>
      </div>
      <div
        className="coupon-template-grid"
        role="group"
        aria-label="쿠폰 샘플 디자인 10종"
      >
        {COUPON_TEMPLATES.map((t, i) => (
          <button
            type="button"
            key={t.id}
            className={
              "coupon-template " +
              (design.templateId === t.id ? "selected" : "")
            }
            onClick={() => edit({ templateId: t.id })}
            aria-pressed={design.templateId === t.id}
            disabled={busy}
          >
            <div className="coupon-template-image">
              <CouponArtwork
                value={{
                  ...DEFAULT_COUPON_DESIGN,
                  templateId: t.id,
                  brand: MALL_NAME,
                  issuer: "나의 셀렉트 숍",
                  discountRate: rate,
                  preview: true,
                }}
              />
              <span className="coupon-template-number">
                {String(i + 1).padStart(2, "0")}
              </span>
              {design.templateId === t.id && (
                <span className="coupon-selected">
                  <Check aria-hidden />
                </span>
              )}
            </div>
            <strong>{t.name}</strong>
            <span>{t.mood}</span>
          </button>
        ))}
      </div>
      <div className="coupon-editor">
        <form onSubmit={create} className="coupon-form">
          <div className="coupon-form-title">
            <Sparkles aria-hidden />
            <div>
              <h3>초대의 문구를 적어주세요</h3>
              <p>혜택은 본사 설정이 자동으로 적용돼요.</p>
            </div>
          </div>
          <fieldset disabled={busy}>
            <label>
              메인 제목 <span>{design.title.length}/32</span>
              <input
                required
                maxLength={32}
                value={design.title}
                onChange={(e) => edit({ title: e.target.value })}
                placeholder="예: 당신을 위한 특별한 초대"
              />
            </label>
            <label>
              초대 메시지 <span>{design.message.length}/100</span>
              <textarea
                rows={3}
                maxLength={100}
                value={design.message}
                onChange={(e) => edit({ message: e.target.value })}
                placeholder="받는 분에게 전하고 싶은 말을 입력하세요."
              />
            </label>
            <label>
              하단 한 줄 <span>{design.footer.length}/40</span>
              <input
                maxLength={40}
                value={design.footer}
                onChange={(e) => edit({ footer: e.target.value })}
              />
            </label>
            <div className="coupon-input-grid">
              <label>
                연결할 내 코드
                <select
                  value={codeId}
                  onChange={(e) => {
                    resetRequest();
                    setCodeId(e.target.value);
                  }}
                  required
                >
                  <option value="">코드를 선택해 주세요</option>
                  {codes
                    .filter((c) => c.isActive)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} · {c.code}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                쿠폰 등록 기간
                <select
                  value={days}
                  onChange={(e) => {
                    resetRequest();
                    setDays(e.target.value);
                  }}
                >
                  {[1, 3, 7, 14, 30].map((n) => (
                    <option key={n} value={n}>
                      {n}일
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              받는 분 휴대폰 번호 <em>필수</em>
              <input
                type="tel"
                autoComplete="off"
                inputMode="tel"
                required
                maxLength={14}
                value={phone}
                onChange={(e) => {
                  resetRequest();
                  setPhone(e.target.value.replace(/[^0-9-]/g, ""));
                }}
                placeholder="010-0000-0000"
              />
              <small>
                이 번호를 인증한 분만 등록할 수 있어요. 쿠폰 이미지에는 번호를
                넣지 않아요.
              </small>
            </label>
          </fieldset>
          <div className="coupon-privacy">
            <ShieldCheck aria-hidden />
            <p>
              <b>여러 사람이 돌려 쓸 수 없어요.</b> 수신자가 인증한 번호로 한
              번만 등록돼요. 이 쿠폰은 신규 회원 초대용이며, 등록 후 회원 혜택은
              기존 정책을 따라요.
            </p>
          </div>
          {data?.demo && (
            <p className="coupon-note">
              미리보기에서는 시안 확인·이미지 저장만 가능해요. 실제 발급은 하지
              않아요.
            </p>
          )}
          {!codes.some((c) => c.isActive) && (
            <p className="coupon-note">
              위 ‘내 쿠폰·코드’에서 사용 중인 코드를 먼저 만들어 주세요.
            </p>
          )}
          {error && (
            <p className="coupon-error" role="alert">
              {error}
            </p>
          )}
          <button
            type="submit"
            className="coupon-btn coupon-btn-primary"
            disabled={busy || !data || !!data.demo || !codeId || !phone.trim()}
          >
            {busy ? (
              <Loader2 className="coupon-spin" aria-hidden />
            ) : (
              <Gift aria-hidden />
            )}
            한 분 전용 쿠폰 발급하기
          </button>
          <p className="coupon-fine">
            알림톡·문자는 자동 발송하지 않아요. 발급 후 쿠폰 이미지와 전용
            링크를 직접 전달해 주세요.
          </p>
        </form>
        <aside className="coupon-preview">
          <div className="coupon-preview-label">
            <span>{result ? "발급된 쿠폰" : "LIVE PREVIEW"}</span>
            <b>{rate}% 회원 할인</b>
          </div>
          <CouponArtwork
            value={{
              ...design,
              brand: MALL_NAME,
              issuer: data?.issuerName || "나의 셀렉트 숍",
              discountRate: rate,
              expiresAt: result?.expiresAt,
              preview: !result,
            }}
            url={
              result && origin
                ? origin + "/mall/coupon/" + result.token
                : undefined
            }
            downloadable
            onSaved={
              result
                ? () => recordDelivery(result.id, "IMAGE_SAVED")
                : undefined
            }
          />
          {result && (
            <div className="coupon-result" role="status">
              <Check aria-hidden />
              <p>
                <b>전용 쿠폰을 발급했어요.</b>이미지의 QR과 아래 링크는 같은
                쿠폰이에요.
              </p>
              <button
                type="button"
                className="coupon-btn coupon-btn-secondary"
                onClick={() => copy(result.token)}
              >
                <Copy aria-hidden />
                {copied ? "링크 복사됨" : "전용 링크 복사"}
              </button>
            </div>
          )}
        </aside>
      </div>
      <div className="coupon-history">
        <div className="coupon-section-head">
          <div>
            <h3>
              <Ticket aria-hidden /> 발급·등록 내역
            </h3>
            <p>
              디자인 쿠폰과 기존 1인 초대를 함께 확인해요. 등록은 가입 완료를
              뜻해요.
            </p>
          </div>
          <span className="coupon-pill">
            발급 {data?.summary.issued ?? 0} · 등록 {data?.summary.used ?? 0}
          </span>
        </div>
        <div className="coupon-table-wrap">
          <table>
            <thead>
              <tr>
                <th>쿠폰·초대</th>
                <th>받는 분</th>
                <th>상태·기간</th>
                <th>등록 후 구매</th>
                <th>관리</th>
              </tr>
            </thead>
            <tbody>
              {data?.items.map((item) => (
                <tr key={item.id}>
                  <td>
                    <b>{item.design?.title || "1인 전용 초대"}</b>
                    <small>
                      {new Date(item.createdAt).toLocaleDateString("ko-KR")}
                    </small>
                  </td>
                  <td>
                    {item.phoneHint}
                    <small>{item.usedByName || "아직 등록 전"}</small>
                  </td>
                  <td>
                    <span className={"coupon-status state-" + item.status}>
                      {label[item.status]}
                    </span>
                    <small>
                      ~ {new Date(item.expiresAt).toLocaleDateString("ko-KR")}
                    </small>
                  </td>
                  <td>
                    <b>{money(item.revenue)}</b>
                    <small>결제 완료 {item.paidOrders}건</small>
                  </td>
                  <td>
                    {item.design && item.token && item.status === "ACTIVE" && (
                      <div className="coupon-row-actions">
                        <button
                          type="button"
                          onClick={() => {
                            setDesign(item.design!);
                            setResult({
                              id: item.id,
                              token: item.token!,
                              expiresAt: item.expiresAt,
                            });
                            setCopied(false);
                            document
                              .getElementById("coupon-studio-title")
                              ?.scrollIntoView({ behavior: "smooth" });
                          }}
                        >
                          쿠폰 보기
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRevoke(item)}
                        >
                          회수
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data && !data.items.length && (
            <div className="coupon-empty">
              <Ticket aria-hidden />
              <b>첫 번째 초대장을 만들어 보세요</b>
              <p>발급한 쿠폰은 여기에 차곡차곡 모여요.</p>
            </div>
          )}
        </div>
        <div className="coupon-pagination">
          <button
            type="button"
            onClick={() => setPage((p) => p - 1)}
            disabled={page <= 1}
            aria-label="이전 발급 내역"
          >
            <ChevronLeft aria-hidden />
          </button>
          <span>
            {page} / {Math.max(1, Math.ceil((data?.total ?? 0) / 20))}
          </span>
          <button
            type="button"
            onClick={() => setPage((p) => p + 1)}
            disabled={!data || page * 20 >= data.total}
            aria-label="다음 발급 내역"
          >
            <ChevronRight aria-hidden />
          </button>
        </div>
      </div>
      {confirmRevoke && (
        <div className="coupon-dialog-backdrop">
          <div
            className="coupon-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="coupon-revoke-title"
          >
            <h3 id="coupon-revoke-title">이 쿠폰을 회수할까요?</h3>
            <p>
              {confirmRevoke.phoneHint} 수신자의 미등록 쿠폰이 만료돼요. 이미
              등록한 회원의 혜택은 바뀌지 않아요.
            </p>
            <div className="coupon-dialog-actions">
              <button
                className="coupon-btn coupon-btn-secondary"
                disabled={revokeBusy}
                onClick={() => setConfirmRevoke(null)}
              >
                취소
              </button>
              <button
                className="coupon-btn coupon-btn-primary"
                disabled={revokeBusy}
                onClick={revoke}
              >
                {revokeBusy ? "회수 중…" : "회수하기"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
