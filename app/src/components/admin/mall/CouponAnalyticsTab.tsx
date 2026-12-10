"use client";
import { useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  RefreshCw,
  Search,
  ShieldCheck,
  Ticket,
  TrendingUp,
  Users,
} from "lucide-react";
import { MALL_NAME } from "@/lib/accountLabels";
import { COUPON_TEMPLATES } from "@/lib/mall/coupon-design";
import CouponOrderDialog from "./CouponOrderDialog";
import "../../mall/coupon-studio.css";
type Row = {
  id: string;
  code: string;
  name?: string;
  codeName?: string;
  issuerName: string;
  issuerUserName: string;
  accountType?: string;
  design?: { title: string; templateId: string } | null;
  phoneHint?: string;
  status?: string;
  createdAt: string;
  expiresAt?: string;
  usedAt?: string | null;
  usedByName?: string | null;
  joined?: number;
  usedCount?: number;
  issued?: number;
  isActive?: boolean;
  paidOrders: number;
  revenue: number;
  cancelledOrders: number;
  cancelledAmount: number;
  delivery?: { images: number; links: number; lastAt: string | null };
};
type Data = {
  items: Row[];
  page: number;
  take: number;
  total: number;
  summary?: { issued: number; used: number };
  revenueScope?: string;
};
const stateLabel: Record<string, string> = {
  ACTIVE: "등록 대기",
  USED: "등록 완료",
  EXPIRED: "기간 만료·회수",
  BLOCKED: "원본 코드 사용 불가",
};
const typeLabel: Record<string, string> = {
  SELLER: "셀러",
  INFLUENCER: "인플루언서",
  BUYER: "바이어",
  MIDDLE_ADMIN: "바이어",
};
const won = (n: number) => n.toLocaleString("ko-KR") + "원",
  date = (s?: string | null) =>
    s
      ? new Date(s).toLocaleString("ko-KR", {
          timeZone: "Asia/Seoul",
          dateStyle: "short",
          timeStyle: "short",
        })
      : "—";
export function couponCsv(rows: Row[], codes: boolean) {
  const cell = (v: unknown) => {
    let s = String(v ?? "");
    if (/^[\s]*[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  };
  const header = codes
    ? [
        "원본 코드",
        "코드 이름",
        "발급 숍",
        "발급자",
        "가입 회원",
        "개인 초대 발급",
        "유효 결제 건수",
        "취소 반품 제외 매출",
        "취소 반품 금액",
      ]
    : [
        "발급 기록 ID",
        "원본 코드",
        "쿠폰 이름",
        "발급 숍",
        "발급자",
        "계정 유형",
        "수신 번호 일부",
        "발급 일시",
        "상태",
        "등록 회원",
        "등록 일시",
        "이미지 저장 요청",
        "링크 복사",
        "유효 결제 건수",
        "취소 반품 제외 매출",
        "취소 반품 금액",
      ];
  const data = rows.map((r) =>
    codes
      ? [
          r.code,
          r.name,
          r.issuerName,
          r.issuerUserName,
          r.joined,
          r.issued,
          r.paidOrders,
          r.revenue,
          r.cancelledAmount,
        ]
      : [
          r.id,
          r.code,
          r.design?.title ?? "1인 전용 초대",
          r.issuerName,
          r.issuerUserName,
          typeLabel[r.accountType || ""] || r.accountType,
          r.phoneHint,
          date(r.createdAt),
          stateLabel[r.status || ""],
          r.usedByName,
          date(r.usedAt),
          r.delivery?.images ?? 0,
          r.delivery?.links ?? 0,
          r.paidOrders,
          r.revenue,
          r.cancelledAmount,
        ],
  );
  return (
    "\uFEFF" +
    [header, ...data].map((row) => row.map(cell).join(",")).join("\r\n")
  );
}
export default function CouponAnalyticsTab() {
  const [view, setView] = useState("invites"),
    [q, setQ] = useState(""),
    [input, setInput] = useState(""),
    [status, setStatus] = useState(""),
    [page, setPage] = useState(1);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const reload = () => setRevision((n) => n + 1);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setData(null);
    setError("");
    const query = new URLSearchParams({ view, q, status, page: String(page) });
    fetch("/api/admin/mall/coupon-studio?" + query, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "분석을 불러오지 못했어요.");
        if (!controller.signal.aborted) setData(d);
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(e.message || "분석을 불러오지 못했어요.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [view, q, status, page, revision]);
  const [detail, setDetail] = useState<{ row: Row; scope: string } | null>(
    null,
  );
  const exportCsv = () => {
    if (!data) return;
    const url = URL.createObjectURL(
      new Blob([couponCsv(data.items, view === "codes")], {
        type: "text/csv;charset=utf-8",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download =
      "쿠폰-초대-" +
      (view === "codes" ? "코드별-성과" : "발급-사용") +
      "-" +
      page +
      "페이지.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <section
      className={
        "coupon-studio coupon-analytics " +
        (MALL_NAME.includes("바이브릭스") ? "coupon-warm" : "")
      }
    >
      <div className="coupon-section-head">
        <div>
          <p className="coupon-eyebrow">INVITATION INSIGHTS</p>
          <h2>쿠폰·초대 발급과 구매 성과</h2>
          <p className="coupon-subtitle">
            셀러와 인플루언서의 초대부터 회원 등록, 구매까지 한눈에 확인해요.
          </p>
        </div>
        <button
          type="button"
          className="coupon-btn coupon-btn-secondary"
          onClick={reload}
          disabled={loading}
        >
          <RefreshCw aria-hidden />
          새로고침
        </button>
      </div>
      <div className="coupon-metrics">
        <div>
          <Ticket aria-hidden />
          <span>
            {view === "codes" ? "검색된 원본 코드" : "검색된 초대 발급"}
          </span>
          <b>
            {(data?.summary?.issued ?? data?.total ?? 0).toLocaleString()}
            <small>개</small>
          </b>
        </div>
        <div>
          <Users aria-hidden />
          <span>
            {view === "codes"
              ? "현재 페이지 가입 회원"
              : "검색된 초대 등록 완료"}
          </span>
          <b>
            {(
              data?.summary?.used ??
              data?.items.reduce((n, r) => n + (r.joined ?? 0), 0) ??
              0
            ).toLocaleString()}
            <small>명</small>
          </b>
        </div>
        <div>
          <TrendingUp aria-hidden />
          <span>현재 페이지의 취소·반품 제외 매출</span>
          <b>{won(data?.items.reduce((n, r) => n + r.revenue, 0) ?? 0)}</b>
        </div>
      </div>
      <div className="coupon-toolbar">
        <div
          className="coupon-view-tabs"
          role="group"
          aria-label="쿠폰 분석 보기"
        >
          <button
            className={view === "invites" ? "active" : ""}
            aria-pressed={view === "invites"}
            onClick={() => {
              setView("invites");
              setPage(1);
            }}
          >
            발급·사용 이력
          </button>
          <button
            className={view === "codes" ? "active" : ""}
            aria-pressed={view === "codes"}
            onClick={() => {
              setView("codes");
              setStatus("");
              setPage(1);
            }}
          >
            원본 코드별 성과
          </button>
        </div>
        <button
          type="button"
          className="coupon-btn coupon-btn-secondary"
          disabled={!data?.items.length || loading}
          onClick={exportCsv}
        >
          <Download aria-hidden />
          현재 페이지 CSV
        </button>
      </div>
      <form
        className="coupon-search"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setQ(input.trim());
        }}
      >
        <label>
          <Search aria-hidden />
          <input
            aria-label="발급자·숍·원본 코드 검색"
            placeholder="발급자, 숍 이름, 원본 코드 검색"
            maxLength={80}
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
        </label>
        {view === "invites" && (
          <select
            aria-label="초대 등록 상태"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">모든 상태</option>
            <option value="PENDING">미등록·유효기간 내</option>
            <option value="USED">등록 완료</option>
            <option value="EXPIRED">기간 만료·회수</option>
          </select>
        )}
        <button className="coupon-btn coupon-btn-primary" type="submit">
          검색
        </button>
      </form>
      {error && (
        <p role="alert" className="coupon-error">
          {error}
        </p>
      )}
      <div className="coupon-table-wrap" aria-busy={loading}>
        <table>
          <thead>
            <tr>
              <th>쿠폰·원본 코드</th>
              <th>발급자</th>
              <th>{view === "codes" ? "발급·가입" : "수신자·사용 회원"}</th>
              <th>{view === "codes" ? "운영 상태" : "발급·등록 상태"}</th>
              <th>구매 성과</th>
              {view !== "codes" && <th>전달 준비 이력</th>}
            </tr>
          </thead>
          <tbody>
            {data?.items.map((r) => (
              <tr key={r.id}>
                <td>
                  <b>
                    {view === "codes"
                      ? r.name
                      : (r.design?.title ?? "1인 전용 초대")}
                  </b>
                  <code>{r.code}</code>
                  {r.design && (
                    <small>
                      {
                        COUPON_TEMPLATES.find(
                          (t) => t.id === r.design?.templateId,
                        )?.name
                      }{" "}
                      디자인
                    </small>
                  )}
                  <small>{date(r.createdAt)}</small>
                </td>
                <td>
                  <b>{r.issuerName}</b>
                  <span>{r.issuerUserName}</span>
                  <small>
                    {typeLabel[r.accountType || ""] ||
                      r.accountType ||
                      "원본 코드 발급자"}
                  </small>
                </td>
                <td>
                  {view === "codes" ? (
                    <>
                      <b>가입 {r.joined}명</b>
                      <small>개인 초대 발급 {r.issued}개</small>
                      <small>누적 코드 등록 {r.usedCount}회</small>
                    </>
                  ) : (
                    <>
                      <b>{r.phoneHint}</b>
                      <span>{r.usedByName || "등록 전"}</span>
                      <small>
                        {r.usedAt ? date(r.usedAt) : "휴대폰 인증 후 등록"}
                      </small>
                    </>
                  )}
                </td>
                <td>
                  <span
                    className={
                      "coupon-status state-" +
                      (view === "codes"
                        ? r.isActive
                          ? "ACTIVE"
                          : "BLOCKED"
                        : r.status)
                    }
                  >
                    {view === "codes"
                      ? r.isActive
                        ? "사용 중"
                        : "사용 중지"
                      : stateLabel[r.status || ""]}
                  </span>
                  {r.expiresAt && <small>만료 {date(r.expiresAt)}</small>}
                </td>
                <td>
                  <b className="coupon-revenue">{won(r.revenue)}</b>
                  <small>유효 결제 {r.paidOrders}건</small>
                  <small>
                    취소·반품 {r.cancelledOrders}건 · {won(r.cancelledAmount)}
                  </small>
                  {(view === "codes" ? (r.joined ?? 0) > 0 : !!r.usedAt) && (
                    <div className="coupon-row-actions">
                      <button
                        type="button"
                        onClick={() =>
                          setDetail({
                            row: r,
                            scope: view === "codes" ? "codeId" : "inviteId",
                          })
                        }
                      >
                        구매 내역
                      </button>
                    </div>
                  )}
                </td>
                {view !== "codes" && (
                  <td>
                    {r.design ? (
                      <>
                        <span>
                          이미지 저장 요청 {r.delivery?.images ?? 0}회
                        </span>
                        <span>링크 복사 {r.delivery?.links ?? 0}회</span>
                        <small>{date(r.delivery?.lastAt)}</small>
                      </>
                    ) : (
                      <small>기존 1인 전용 초대</small>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {loading && !data ? (
          <p className="coupon-empty">이력을 불러오는 중이에요.</p>
        ) : data && !data.items.length ? (
          <div className="coupon-empty">
            <Ticket aria-hidden />
            <b>조건에 맞는 기록이 없어요</b>
            <p>검색어나 등록 상태를 바꿔 확인해 주세요.</p>
          </div>
        ) : null}
      </div>
      <div className="coupon-pagination">
        <span>총 {data?.total ?? 0}개</span>
        <button
          aria-label="이전 분석 페이지"
          disabled={loading || page <= 1}
          onClick={() => setPage((p) => p - 1)}
        >
          <ChevronLeft aria-hidden />
        </button>
        <span>
          {page} / {Math.max(1, Math.ceil((data?.total ?? 0) / 20))}
        </span>
        <button
          aria-label="다음 분석 페이지"
          disabled={loading || !data || page * 20 >= data.total}
          onClick={() => setPage((p) => p + 1)}
        >
          <ChevronRight aria-hidden />
        </button>
      </div>
      <div className="coupon-privacy">
        <ShieldCheck aria-hidden />
        <p>
          <b>집계 기준</b> 해당 발급자에게 귀속된 회원의 결제 완료 실결제액이며,
          배송비를 포함하고 취소·반품 완료 주문은 제외해요. 개인 초대 성과는
          등록 이후 주문만 집계해요. ‘등록’은 쿠폰으로 회원 가입을 마친
          상태예요. 이미지 저장 요청·링크 복사는 앱에서 확인한 준비 이력이며
          외부 전달 완료를 뜻하지 않아요.
        </p>
      </div>
      {detail && (
        <CouponOrderDialog
          id={detail.row.id}
          scope={detail.scope}
          title={detail.row.issuerName + " · " + detail.row.code}
          onClose={() => setDetail(null)}
        />
      )}
    </section>
  );
}
