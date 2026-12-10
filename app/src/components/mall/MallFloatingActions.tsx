"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";
import {
  Check,
  ChevronRight,
  ClipboardCheck,
  Headphones,
  HelpCircle,
  History,
  Loader2,
  MessageCircle,
  MonitorPlay,
  PackageCheck,
  RotateCcw,
  Send,
  ShoppingBag,
  TicketPercent,
  Truck,
  X,
} from "lucide-react";
import {
  MALL_INQUIRY_MAX,
  MALL_INQUIRY_TOPICS,
  validateMallInquiry,
  type MallInquiryView,
} from "@/lib/mall/inquiries";
type Receipt = { id: string; token: string; createdAt: string };
const RECEIPTS = "brandmall-mall-inquiry-receipts";
function receipts(): Receipt[] {
  try {
    const a = JSON.parse(localStorage.getItem(RECEIPTS) || "[]");
    return Array.isArray(a)
      ? a
          .filter(
            (x) => typeof x?.id === "string" && typeof x?.token === "string",
          )
          .slice(0, 10)
      : [];
  } catch {
    return [];
  }
}
const ICONS = [
  ShoppingBag,
  Truck,
  RotateCcw,
  TicketPercent,
  MonitorPlay,
  HelpCircle,
];
const date = (v: string) =>
  new Date(v).toLocaleString("ko-KR", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Seoul",
  });
export default function MallFloatingActions({
  user,
}: {
  user: { name: string; email: string } | null;
}) {
  const pathname = usePathname() ?? "/mall",
    dialog = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<"form" | "history">("form"),
    [topic, setTopic] = useState("ORDER");
  const [form, setForm] = useState({
    name: user?.name ?? "",
    email: user?.email ?? "",
    orderNumber: "",
    message: "",
    privacyAgreed: false,
    hp_note: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({}),
    [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState<{
      id: string;
      preview: boolean;
    } | null>(null),
    [copied, setCopied] = useState(false);
  const [history, setHistory] = useState<MallInquiryView[]>([]),
    [historyBusy, setHistoryBusy] = useState(false),
    [historyError, setHistoryError] = useState("");
  const [historyOpened, setHistoryOpened] = useState<string | null>(null);
  const open = () => {
    dialog.current?.showModal();
  };
  const close = () => dialog.current?.close();
  const loadHistory = async () => {
    setHistoryBusy(true);
    setHistoryError("");
    try {
      const found: MallInquiryView[] = [];
      if (user) {
        const r = await fetch("/api/mall/inquiries", { cache: "no-store" });
        const d = await r.json();
        if (r.ok) found.push(...d.inquiries);
        else throw Error(d.error ?? "문의 내역을 불러오지 못했어요.");
      }
      const results = await Promise.allSettled(
        receipts().map(async (receipt) => {
          const r = await fetch(
            "/api/mall/inquiries?id=" + encodeURIComponent(receipt.id),
            {
              headers: { "x-inquiry-receipt": receipt.token },
              cache: "no-store",
            },
          );
          if (!r.ok) return [];
          const d = await r.json();
          return d.inquiries as MallInquiryView[];
        }),
      );
      results.forEach((r) => {
        if (r.status === "fulfilled") found.push(...r.value);
      });
      setHistory(
        [...new Map(found.map((i) => [i.id, i])).values()].sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt),
        ),
      );
    } catch (e) {
      setHistoryError(
        e instanceof Error ? e.message : "문의 내역을 불러오지 못했어요.",
      );
    } finally {
      setHistoryBusy(false);
    }
  };
  const changeTab = (next: "form" | "history") => {
    setTab(next);
    if (next === "history") loadHistory();
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = { ...form, topic };
    const validation = validateMallInquiry(raw);
    setErrors(validation.errors);
    if (Object.keys(validation.errors).length || busy) return;
    setBusy(true);
    try {
      const r = await fetch("/api/mall/inquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...raw, pagePath: pathname }),
      });
      const data = await r.json();
      if (!r.ok) {
        setErrors({
          ...data.fields,
          submit: data.error ?? "문의 접수에 실패했어요.",
        });
        return;
      }
      try {
        localStorage.setItem(
          RECEIPTS,
          JSON.stringify(
            [
              {
                id: data.id,
                token: data.receiptToken,
                createdAt: data.createdAt,
              },
              ...receipts(),
            ].slice(0, 10),
          ),
        );
      } catch {}
      setSuccess({ id: data.id, preview: !!data.preview });
      setForm((v) => ({
        ...v,
        message: "",
        orderNumber: "",
        privacyAgreed: false,
      }));
    } catch {
      setErrors({
        submit: "연결이 원활하지 않아요. 잠시 후 다시 시도해 주세요.",
      });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <aside className="mall-floating" aria-label="빠른 서비스">
        {/* 라이브 버튼은 2026-11-23 본 사이트(K 라이브 박스) 오른쪽 아래로 옮겼다 */}
        <button
          type="button"
          className="mall-floating-contact"
          onClick={open}
          aria-haspopup="dialog"
          aria-label="K 브랜드몰 문의하기"
        >
          <span className="mall-floating-icon">
            <MessageCircle />
          </span>
        </button>
      </aside>
      <dialog
        className="mall-support-modal"
        ref={dialog}
        aria-labelledby="mall-support-title"
        onClick={(e) => {
          if (e.target !== e.currentTarget) return;
          const b = e.currentTarget.getBoundingClientRect();
          if (
            e.clientX < b.left ||
            e.clientX > b.right ||
            e.clientY < b.top ||
            e.clientY > b.bottom
          )
            close();
        }}
      >
        <div className="mall-support-heading">
          <div className="mall-support-avatar">
            <Headphones />
          </div>
          <div>
            <p>K 브랜드몰 고객센터</p>
            <h2 id="mall-support-title">무엇을 도와드릴까요?</h2>
            <span>K 브랜드몰 전용 고객센터</span>
          </div>
          <button type="button" onClick={close} aria-label="문의 창 닫기">
            <X />
          </button>
        </div>
        <div className="mall-support-tabs" role="group" aria-label="문의 메뉴">
          <button
            type="button"
            className={tab === "form" ? "active" : ""}
            onClick={() => changeTab("form")}
          >
            <MessageCircle />
            문의 남기기
          </button>
          <button
            type="button"
            className={tab === "history" ? "active" : ""}
            onClick={() => changeTab("history")}
          >
            <History />
            문의 내역
          </button>
        </div>
        <div className="mall-support-body">
          {tab === "history" ? (
            <div className="mall-support-history">
              <div className="mall-support-history-head">
                <div>
                  <h3>나의 문의 내역</h3>
                  <p>
                    {user
                      ? "로그인 계정과 이 기기에서 접수한 문의"
                      : "이 기기에서 접수한 문의를 확인할 수 있어요."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={loadHistory}
                  aria-label="문의 내역 새로고침"
                >
                  <RotateCcw size={17} />
                </button>
              </div>
              {historyBusy ? (
                <div className="mall-support-loading">
                  <Loader2 className="animate-spin" />
                  문의 내역을 불러오는 중이에요
                </div>
              ) : historyError ? (
                <div className="mall-support-notice" role="alert">
                  {historyError}
                  <button type="button" onClick={loadHistory}>
                    다시 시도
                  </button>
                </div>
              ) : history.length === 0 ? (
                <div className="mall-support-empty">
                  <MessageCircle />
                  <h3>아직 문의 내역이 없어요</h3>
                  <p>
                    궁금한 점을 남겨 주시면 이곳에서 답변을 확인할 수 있어요.
                  </p>
                  <button
                    type="button"
                    className="mall-btn"
                    onClick={() => changeTab("form")}
                  >
                    문의 남기기
                  </button>
                </div>
              ) : (
                history.map((i) => (
                  <article className="mall-support-ticket" key={i.id}>
                    <button
                      type="button"
                      aria-expanded={historyOpened === i.id}
                      onClick={() =>
                        setHistoryOpened(historyOpened === i.id ? null : i.id)
                      }
                    >
                      <span className={"mall-support-status " + i.status}>
                        {i.status === "pending" ? "답변 대기" : "답변 완료"}
                      </span>
                      <time>{date(i.createdAt)}</time>
                      <strong>{i.category.replace("폐쇄몰 · ", "")}</strong>
                      <p>{i.message}</p>
                      <ChevronRight />
                    </button>
                    {historyOpened === i.id && (
                      <div className="mall-support-ticket-detail">
                        {i.orderNumber && <p>주문번호 {i.orderNumber}</p>}
                        <p className="whitespace-pre-wrap">{i.message}</p>
                        {i.reply ? (
                          <div className="mall-support-answer">
                            <b>K 브랜드몰 답변</b>
                            <p className="whitespace-pre-wrap">{i.reply}</p>
                            {i.repliedAt && <time>{date(i.repliedAt)}</time>}
                          </div>
                        ) : (
                          <p className="mall-support-wait">
                            접수 내용을 확인하고 있어요. 답변이 등록되면 이곳에
                            표시됩니다.
                          </p>
                        )}
                      </div>
                    )}
                  </article>
                ))
              )}
            </div>
          ) : success ? (
            <div className="mall-support-done" role="status">
              <div>
                <ClipboardCheck />
              </div>
              <p className="mall-eyebrow">THANK YOU</p>
              <h3>문의를 잘 받았어요.</h3>
              <p>
                {success.preview
                  ? "미리보기 고객센터에 접수했습니다."
                  : "K 브랜드몰 고객센터에 접수했습니다."}
                <br />
                답변은 이 창의 ‘문의 내역’에서 확인해 주세요.
              </p>
              <section>
                <span>접수번호</span>
                <b>{success.id.slice(0, 8).toUpperCase()}</b>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(success.id);
                      setCopied(true);
                    } catch {}
                  }}
                >
                  {copied ? <Check size={15} /> : "복사"}
                </button>
              </section>
              <button
                type="button"
                className="mall-btn"
                onClick={() => changeTab("history")}
              >
                내 문의 확인
              </button>
              <button
                type="button"
                className="mall-support-text-button"
                onClick={() => {
                  setSuccess(null);
                  setCopied(false);
                }}
              >
                새 문의 남기기
              </button>
              <p className="mall-support-small">
                비회원 문의 내역은 이 기기에 보관된 접수 정보로 확인합니다.
              </p>
            </div>
          ) : (
            <form onSubmit={submit} noValidate>
              <div className="mall-support-shortcuts">
                <Link href="/mall/my" onClick={close}>
                  <PackageCheck />
                  주문·배송 조회
                  <ChevronRight />
                </Link>
                <Link href="/mall/join" onClick={close}>
                  <TicketPercent />
                  크루 혜택 안내
                  <ChevronRight />
                </Link>
              </div>
              <h3 className="mall-support-subtitle">
                어떤 도움이 필요하신가요?
              </h3>
              <div className="mall-support-topics">
                {MALL_INQUIRY_TOPICS.map((t, i) => {
                  const Icon = ICONS[i];
                  return (
                    <button
                      type="button"
                      key={t.id}
                      className={topic === t.id ? "active" : ""}
                      aria-pressed={topic === t.id}
                      onClick={() => setTopic(t.id)}
                    >
                      <Icon />
                      {t.label}
                    </button>
                  );
                })}
              </div>
              <div className="mall-support-fields">
                <label>
                  이름 <span>*</span>
                  <input
                    autoComplete="name"
                    value={form.name}
                    onChange={(e) =>
                      setForm((v) => ({ ...v, name: e.target.value }))
                    }
                    maxLength={100}
                    placeholder="문의하시는 분의 이름"
                    aria-invalid={!!errors.name}
                  />
                  {errors.name && <small>{errors.name}</small>}
                </label>
                <label>
                  이메일 <span>*</span>
                  <input
                    type="email"
                    autoComplete="email"
                    value={form.email}
                    onChange={(e) =>
                      setForm((v) => ({ ...v, email: e.target.value }))
                    }
                    maxLength={254}
                    placeholder="example@email.com"
                    aria-invalid={!!errors.email}
                  />
                  {errors.email && <small>{errors.email}</small>}
                </label>
                <label>
                  주문번호 <em>선택</em>
                  <input
                    value={form.orderNumber}
                    onChange={(e) =>
                      setForm((v) => ({ ...v, orderNumber: e.target.value }))
                    }
                    maxLength={64}
                    placeholder="주문 관련 문의라면 입력해 주세요"
                    aria-invalid={!!errors.orderNumber}
                  />
                  {errors.orderNumber && <small>{errors.orderNumber}</small>}
                </label>
                <label>
                  문의 내용 <span>*</span>
                  <textarea
                    rows={5}
                    value={form.message}
                    onChange={(e) =>
                      setForm((v) => ({ ...v, message: e.target.value }))
                    }
                    maxLength={MALL_INQUIRY_MAX}
                    placeholder={
                      MALL_INQUIRY_TOPICS.find((t) => t.id === topic)?.hint
                    }
                    aria-invalid={!!errors.message}
                  />
                  <span className="mall-support-charcount">
                    {form.message.length.toLocaleString()} /{" "}
                    {MALL_INQUIRY_MAX.toLocaleString()}
                  </span>
                  {errors.message && <small>{errors.message}</small>}
                </label>
              </div>
              <input
                className="mall-support-honeypot"
                aria-hidden="true"
                tabIndex={-1}
                autoComplete="off"
                name="website"
                value={form.hp_note}
                onChange={(e) =>
                  setForm((v) => ({ ...v, hp_note: e.target.value }))
                }
              />
              <label className="mall-support-consent">
                <input
                  type="checkbox"
                  checked={form.privacyAgreed}
                  onChange={(e) =>
                    setForm((v) => ({ ...v, privacyAgreed: e.target.checked }))
                  }
                />
                <span>
                  문의 처리를 위한 이름·이메일·문의 내용의 수집·이용에
                  동의합니다.{" "}
                  <Link
                    href="/service-info/privacy"
                    target="_blank"
                    rel="noreferrer"
                  >
                    개인정보처리방침
                  </Link>
                </span>
              </label>
              {errors.privacyAgreed && (
                <p className="mall-support-error">{errors.privacyAgreed}</p>
              )}
              {errors.submit && (
                <p className="mall-support-error" role="alert">
                  {errors.submit}
                </p>
              )}
              <button
                type="submit"
                disabled={busy}
                className="mall-btn mall-support-submit"
              >
                {busy ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <Send size={16} />
                )}{" "}
                {busy ? "접수 중이에요" : "문의 접수하기"}
              </button>
              <p className="mall-support-small">
                주민등록번호·카드번호 등 민감한 정보는 입력하지 마세요.
              </p>
            </form>
          )}
        </div>
        <div className="mall-support-bottom">
          <LockMark />
          K 브랜드몰에서 안전하게 접수합니다
        </div>
      </dialog>
    </>
  );
}
function LockMark() {
  return <span aria-hidden="true" className="mall-support-security-dot" />;
}
