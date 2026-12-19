"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BadgeCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Inbox,
  RefreshCw,
  Search,
  ShieldCheck,
  UserRound,
  X,
} from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { useAppDialog } from "@/components/shared/AppDialog";
import {
  requestLabels,
  type ReviewData,
  type ReviewItem,
  type ReviewStatus,
} from "@/lib/sellerReviewTypes";

const tabs = [
  ["PENDING", "승인 대기"],
  ["APPROVED", "승인 완료"],
  ["REJECTED", "반려"],
  ["ALL", "전체 신청"],
] as const;
const format = (value: string) =>
  new Date(value).toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
const tones = {
  PENDING: "bg-amber-50 text-amber-800",
  APPROVED: "bg-emerald-50 text-emerald-700",
  REJECTED: "bg-rose-50 text-rose-700",
};
const help = {
  BUYER: "기존 구매자 계정에 라이브 셀러 권한이 부여됩니다.",
  LIVE: "라이브 셀러로 로그인할 수 있습니다.",
  GROUP: "공동구매 몰을 운영할 수 있습니다.",
  MALL: "브랜드몰 셀러로 활동할 수 있습니다. 라이브 이용은 별도로 신청합니다.",
  ACCESS:
    "같은 계정으로 K 라이브 박스의 라이브 판매 기능을 이용할 수 있습니다.",
};
const button =
  "inline-flex items-center justify-center gap-1 rounded-xl px-3 min-h-10 text-[13px] font-semibold transition-colors disabled:opacity-45";
const clear =
  button + " border border-slate-200 bg-white text-slate-700 hover:bg-slate-50";
const primary = button + " bg-brand-600 text-white hover:bg-brand-700";
function Flag({ value }: { value: ReviewStatus }) {
  return (
    <span
      className={"rounded-lg px-2 py-1 text-xs font-semibold " + tones[value]}
    >
      {tabs.find((t) => t[0] === value)?.[1]}
    </span>
  );
}
export default function SellerReviewDesk({
  admin = false,
  onChange,
}: {
  admin?: boolean;
  onChange?: () => void;
}) {
  const router = useRouter();
  const [tab, choose] = useState<(typeof tabs)[number][0]>("PENDING"),
    [kind, setKind] = useState(""),
    [search, setSearch] = useState(""),
    [q, query] = useState(""),
    [page, move] = useState(1),
    [epoch, refresh] = useState(0);
  const [data, show] = useState<ReviewData>(),
    [loading, load] = useState(true),
    [error, warn] = useState(""),
    [feedback, tell] = useState("");
  const [item, select] = useState<ReviewItem>(),
    [reason, write] = useState(""),
    [reject, setReject] = useState(false),
    [saving, save] = useState(false),
    [failure, fail] = useState("");
  const { appAlert } = useAppDialog();
  useEffect(() => {
    const t = setTimeout(() => {
      query(search.trim());
      move(1);
    }, 250);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => {
    const cancel = new AbortController();
    load(true);
    warn("");
    const url = new URLSearchParams({
      status: tab,
      kind,
      q,
      page: String(page),
    });
    fetch("/api/seller-approvals?" + url, {
      signal: cancel.signal,
      cache: "no-store",
    })
      .then(async (res) => {
        const reply = await res.json();
        if (!res.ok)
          throw Error(reply.error || "신청 목록을 불러오지 못했습니다.");
        if (!cancel.signal.aborted) {
          if (page > reply.pages) move(reply.pages);
          else show(reply);
        }
      })
      .catch((e) => {
        if (!cancel.signal.aborted) {
          show(undefined);
          warn(e.message);
        }
      })
      .finally(() => {
        if (!cancel.signal.aborted) load(false);
      });
    return () => cancel.abort();
  }, [tab, kind, page, q, epoch]);
  function open(r: ReviewItem, no = false) {
    select(r);
    setReject(no);
    write("");
    fail("");
    tell("");
  }
  function close() {
    if (!saving) select(undefined);
  }
  async function submit() {
    if (
      !item ||
      saving ||
      item.status !== "PENDING"
    )
      return;
    // 2026-12-19 반려 사유는 필수 — 비어 있으면 버튼을 막지 않고 안내 창으로 알려 준다
    if (reject && !reason.trim()) {
      appAlert({ title: "반려 사유를 입력해 주세요", message: "신청자가 확인하고 다시 신청할 수 있도록 반려 사유를 꼭 적어 주세요.", type: "warning" });
      return;
    }
    save(true);
    fail("");
    try {
      const r = await fetch("/api/seller-approvals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: item.userId,
          key: item.key,
          approve: !reject,
          reason: reject ? reason.trim() : "",
        }),
      });
      const body = await r.json();
      if (!r.ok) {
        if ([403, 409].includes(r.status)) refresh((x) => x + 1);
        throw Error(body.error || "처리하지 못했습니다.");
      }
      tell(
        item.name +
          "님의 " +
          requestLabels[item.kind] +
          " 신청을 " +
          (reject ? "반려" : "승인") +
          "했습니다.",
      );
      select(undefined);
      refresh((x) => x + 1);
      onChange?.();
      router.refresh();
    } catch (e) {
      fail(e instanceof Error ? e.message : "다시 시도해 주세요.");
    } finally {
      save(false);
    }
  }
  const counts = data
    ? {
        PENDING: data.pending,
        APPROVED: data.approved,
        REJECTED: data.rejected,
        ALL: data.pending + data.approved + data.rejected,
      }
    : null;
  return (
    <div
      className="mx-auto max-w-6xl space-y-5 pb-12 text-slate-900"
      data-testid="seller-review-desk"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight sm:text-2xl">
            <BadgeCheck className="text-brand-600" size={25} />
            셀러 가입 승인
          </h1>
          <p className="mt-1.5 break-keep text-[13px] leading-5 text-slate-500">
            {admin
              ? "모든 셀러의 가입과 라이브 이용 신청을 관리합니다."
              : "내 소속 셀러만 처리할 수 있습니다. 다른 담당자가 먼저 처리하면 그 결과가 유지됩니다."}
          </p>
        </div>
        <button
          type="button"
          className={clear + " shrink-0"}
          disabled={loading}
          onClick={() => refresh((v) => v + 1)}
          aria-label="목록 새로고침"
        >
          <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
          <span className="hidden sm:inline">새로고침</span>
        </button>
      </div>
      <div
        className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3"
        role="group"
        aria-label="처리 상태"
      >
        {tabs.map(([k, label], i) => {
          const Icon = [Clock3, Check, X, Inbox][i];
          return (
            <button
              type="button"
              key={k}
              aria-pressed={k === tab}
              onClick={() => {
                choose(k);
                move(1);
                tell("");
              }}
              className={
                "rounded-2xl border p-3 text-left transition-colors sm:p-4 " +
                (tab === k
                  ? "border-brand-500 bg-brand-50 text-brand-700 ring-1 ring-brand-500"
                  : "border-slate-200 bg-white text-slate-600 hover:border-brand-300")
              }
            >
              <span className="flex items-center justify-between text-[13px] font-semibold">
                {label}
                <Icon size={17} />
              </span>
              <strong className="mt-1 block text-xl tabular-nums sm:text-2xl">
                {counts ? counts[k].toLocaleString() : "–"}
                <span className="ml-1 text-xs font-medium">건</span>
              </strong>
            </button>
          );
        })}
      </div>
      {feedback && (
        <p
          role="status"
          className="rounded-xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800"
        >
          {feedback}
        </p>
      )}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-2 border-b border-slate-100 p-4 sm:flex-row sm:items-center">
          <select
            aria-label="신청 유형"
            className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold"
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              move(1);
            }}
          >
            <option value="">전체 신청 유형</option>
            {Object.entries(requestLabels).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <label className="flex h-11 min-w-0 items-center gap-2 rounded-xl border border-slate-200 px-3 focus-within:border-brand-400 sm:w-80">
            <Search size={17} className="shrink-0 text-slate-400" />
            <input
              type="search"
              autoComplete="off"
              className="min-w-0 flex-1 bg-transparent text-sm outline-none"
              placeholder="이름, 상점, 이메일, 연락처"
              aria-label="셀러 검색"
              value={search}
              maxLength={80}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <span className="text-xs font-medium text-slate-500 sm:ml-auto">
            {loading
              ? "조회 중…"
              : data
                ? "검색 결과 " + data.total.toLocaleString() + "건"
                : ""}
          </span>
        </div>
        <div aria-busy={loading}>
          {error ? (
            <p role="alert" className="p-8 text-center text-sm text-rose-700">
              {error}
            </p>
          ) : loading ? (
            <p className="p-8 text-center text-sm text-slate-500">
              신청을 확인하고 있습니다.
            </p>
          ) : !data?.items.length ? (
            <div className="flex flex-col items-center gap-3 px-4 py-14 text-center text-sm text-slate-500">
              <Inbox size={31} className="text-slate-300" />
              {kind || q
                ? "조건에 맞는 신청이 없습니다."
                : tab === "PENDING"
                  ? "승인을 기다리는 신청이 없습니다."
                  : "해당 신청 이력이 없습니다."}
            </div>
          ) : (
            data.items.map((r) => (
              <article
                key={r.key}
                className="flex flex-col gap-3 border-b border-slate-100 p-4 last:border-0 sm:px-5 lg:flex-row lg:items-center lg:gap-5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Flag value={r.status} />
                    <span className="text-xs font-bold text-slate-600">
                      {requestLabels[r.kind]}
                    </span>
                    {r.source && (
                      <span className="text-xs text-brand-600">{r.source}</span>
                    )}
                  </div>
                  <h2 className="mt-2 flex flex-wrap items-baseline gap-x-2 break-all text-[15px] font-bold">
                    {r.name}
                    <span className="text-sm font-normal text-slate-500">
                      {r.shop}
                    </span>
                  </h2>
                  {r.email && (
                    <p className="mt-0.5 break-all text-xs text-slate-500">
                      {r.email}
                    </p>
                  )}
                </div>
                <div className="min-w-0 text-xs leading-6 text-slate-500 lg:w-[30%]">
                  <p className="break-all font-medium text-slate-700">
                    {r.reviewer
                      ? "처리 · " + r.reviewer
                      : [r.partner, r.agency].filter(Boolean).join(" / ") ||
                        "소속 없음"}
                  </p>
                  {r.reviewedAt ? "처리일 " : "신청일 "}
                  {format(r.reviewedAt || r.submittedAt)}
                </div>
                <div className="flex gap-1.5 lg:justify-end">
                  <button
                    type="button"
                    className={clear + " flex-1 lg:flex-none"}
                    onClick={() => open(r)}
                  >
                    상세 보기
                  </button>
                  {r.status === "PENDING" && (
                    <>
                      <button
                        type="button"
                        className={clear + " flex-1 text-rose-700 lg:flex-none"}
                        onClick={() => open(r, true)}
                      >
                        반려
                      </button>
                      <button
                        type="button"
                        className={primary + " flex-1 lg:flex-none"}
                        onClick={() => open(r)}
                      >
                        <Check size={15} />
                        승인
                      </button>
                    </>
                  )}
                </div>
              </article>
            ))
          )}
        </div>
        {data && data.pages > 1 && (
          <div className="flex items-center justify-center gap-5 border-t p-3 text-sm">
            <button
              aria-label="이전 페이지"
              className={clear}
              disabled={page <= 1 || loading}
              onClick={() => move(page - 1)}
            >
              <ChevronLeft size={15} />
            </button>
            {page} / {data.pages}
            <button
              aria-label="다음 페이지"
              className={clear}
              disabled={page >= data.pages || loading}
              onClick={() => move(page + 1)}
            >
              <ChevronRight size={15} />
            </button>
          </div>
        )}
      </section>
      <p className="flex items-start gap-2 text-xs leading-5 text-slate-500">
        <ShieldCheck size={16} className="mt-0.5 shrink-0" />
        승인·반려 이력은 통합 관리 도입 후 처리한 신청부터 표시됩니다. 기존 승인
        계정의 권한은 유지됩니다.
      </p>
      <Modal
        open={!!item}
        onClose={close}
        size="lg"
        title={
          item?.status === "PENDING"
            ? reject
              ? "신청 반려"
              : "신청 확인"
            : "처리 내역"
        }
        closeOnEsc={!saving}
        hideCloseButton={saving}
        footer={
          item && (
            <div className="flex gap-2">
              <button
                className={clear + " flex-1"}
                type="button"
                disabled={saving}
                onClick={close}
              >
                {item.status === "PENDING" ? "취소" : "닫기"}
              </button>
              {item.status === "PENDING" && (
                <button
                  type="button"
                  className={
                    (reject ? button + " bg-rose-600 text-white" : primary) +
                    " flex-[2]"
                  }
                  disabled={saving}
                  onClick={submit}
                >
                  {saving ? "처리 중…" : reject ? "반려 확정" : "승인 확정"}
                </button>
              )}
            </div>
          )
        }
      >
        {item && (
          <div className="space-y-4 text-sm text-slate-800">
            <div className="flex items-center gap-3 rounded-2xl bg-slate-50 p-4">
              <span className="rounded-xl bg-white p-2.5 text-brand-600">
                <UserRound size={22} />
              </span>
              <div className="min-w-0 flex-1 break-all">
                <strong>{item.name}</strong>
                <p className="mt-1 text-xs text-slate-500">
                  {requestLabels[item.kind]}
                </p>
              </div>
              <Flag value={item.status} />
            </div>
            <dl className="space-y-2">
              {[
                ["상점·채널", item.shop],
                ["이메일", item.email],
                ["연락처", item.phone],
                ["파트너", item.partner],
                ["에이전시", item.agency],
                ["활동 채널", item.channel],
                ["신청 정보", item.detail],
                ["신청일", format(item.submittedAt)],
                ["처리일", item.reviewedAt && format(item.reviewedAt)],
                ["담당자", item.reviewer],
                ["반려 사유", item.reason],
              ].map(
                ([label, value]) =>
                  value && (
                    <div key={label} className="flex gap-3">
                      <dt className="w-20 shrink-0 text-slate-500">{label}</dt>
                      <dd className="min-w-0 break-all">{value}</dd>
                    </div>
                  ),
              )}
            </dl>
            {item.status === "PENDING" &&
              (reject ? (
                <label className="block font-semibold">
                  반려 사유 <span className="text-rose-600">(필수)</span>
                  <textarea
                    className="mt-2 block min-h-28 w-full rounded-xl border border-slate-200 p-3 text-sm font-normal"
                    maxLength={500}
                    value={reason}
                    onChange={(e) => write(e.target.value)}
                    placeholder="신청자가 확인하고 다시 신청할 수 있도록 사유를 적어 주세요."
                  />
                  <span className="text-xs font-normal text-slate-500">
                    계정과 기존 데이터는 유지됩니다. · {reason.length}/500
                  </span>
                </label>
              ) : (
                <p className="rounded-xl bg-brand-50 p-3 text-[13px] leading-6 text-brand-800">
                  {help[item.kind]}
                </p>
              ))}
            {failure && (
              <p role="alert" className="text-rose-700">
                {failure}
              </p>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
