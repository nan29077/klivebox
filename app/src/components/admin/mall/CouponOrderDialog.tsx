"use client";
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
type Result = {
  items: {
    id: string;
    orderNumber: string;
    status: string;
    finalAmount: number;
    createdAt: string;
    paidAt: string | null;
  }[];
  total: number;
};
const labels: Record<string, string> = {
  PENDING: "미결제",
  PAID: "결제 완료",
  FORWARDED: "출고 요청",
  SHIPPING: "배송 중",
  DELIVERED: "배송 완료",
  CONFIRMED: "구매 확정",
  CANCELLED: "취소",
  RETURNED: "반품 완료",
};
export default function CouponOrderDialog({
  id,
  scope,
  title,
  onClose,
}: {
  id: string;
  scope: string;
  title: string;
  onClose: () => void;
}) {
  const [page, setPage] = useState(1),
    [data, setData] = useState<Result | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    const c = new AbortController();
    setData(null);
    setError("");
    fetch(
      "/api/admin/mall/coupon-studio?" +
        new URLSearchParams({ [scope]: id, page: String(page) }),
      { cache: "no-store", signal: c.signal },
    )
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "구매 내역을 불러오지 못했어요.");
        if (!c.signal.aborted) setData(d);
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message);
      });
    return () => c.abort();
  }, [id, scope, page]);
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", key);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", key);
    };
  }, [onClose]);
  return (
    <div className="coupon-dialog-backdrop">
      <div
        className="coupon-dialog coupon-order-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="coupon-order-title"
      >
        <div className="coupon-section-head">
          <div>
            <h3 id="coupon-order-title">초대로 이어진 구매 내역</h3>
            <p>{title}</p>
          </div>
          <button
            autoFocus
            type="button"
            className="coupon-btn coupon-btn-secondary"
            onClick={onClose}
          >
            닫기
          </button>
        </div>
        {error ? (
          <p className="coupon-error" role="alert">
            {error}
          </p>
        ) : !data ? (
          <p className="coupon-note">구매 내역을 불러오는 중이에요.</p>
        ) : (
          <>
            <div className="coupon-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>주문 번호·일시</th>
                    <th>주문 상태</th>
                    <th>결제</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((o) => (
                    <tr key={o.id}>
                      <td>
                        <b>{o.orderNumber}</b>
                        <small>
                          {new Date(o.createdAt).toLocaleString("ko-KR", {
                            timeZone: "Asia/Seoul",
                          })}
                        </small>
                      </td>
                      <td>{labels[o.status] || o.status}</td>
                      <td>
                        <b>{o.finalAmount.toLocaleString("ko-KR")}원</b>
                        <small>{o.paidAt ? "결제 완료" : "결제 완료 전"}</small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!data.items.length && (
                <p className="coupon-empty">아직 구매 내역이 없어요.</p>
              )}
            </div>
            <div className="coupon-pagination">
              <span>총 {data.total}건</span>
              <button
                aria-label="이전 구매 내역"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                <ChevronLeft aria-hidden />
              </button>
              <span>
                {page} / {Math.max(1, Math.ceil(data.total / 20))}
              </span>
              <button
                aria-label="다음 구매 내역"
                disabled={page * 20 >= data.total}
                onClick={() => setPage((p) => p + 1)}
              >
                <ChevronRight aria-hidden />
              </button>
            </div>
          </>
        )}
        <p className="coupon-fine">
          이력에는 취소·반품·미결제도 표시해요. 매출 합계에는 유효한 결제 완료
          주문만 포함돼요.
        </p>
      </div>
    </div>
  );
}
