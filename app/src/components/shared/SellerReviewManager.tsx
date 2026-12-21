"use client";

import { roomFetch } from "@/lib/live/roomClient";
import { NO_IMAGE } from "@/lib/defaults";
import { Icon } from '@/components/shared/Icon';
import { useState, useEffect, useCallback } from "react";
import { MessageSquare } from 'lucide-react';
import SafeImage from "@/components/shared/SafeImage";
import { useAppDialog } from "@/components/shared/AppDialog";
import Pagination from "@/components/shared/Pagination";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { fmtDate } from "@/lib/format";

interface Review {
  id: string;
  rating: number;
  content: string;
  images: string[];
  isHidden: boolean;
  sellerComment: string | null;
  sellerCommentedAt: string | null;
  createdAt: string;
  user: { name: string };
  product: { name: string; thumbnail: string | null };
}

function StarRow({ rating }: { rating: number }) {
  return (
    <div className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <Icon name="Star"
          key={n}
          size={12}
          className={n <= rating ? "text-brand-400 fill-brand-400" : "text-gray-200 fill-gray-200"}
        />
      ))}
    </div>
  );
}

export default function SellerReviewManager() {
  const { appAlert } = useAppDialog();
  const toast = useToast();
  const [reviews, setReviews] = useState<Review[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [commentEditing, setCommentEditing] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // 공용 페이지 크기(20). API 는 limit 파라미터를 그대로 받는다.
  const limit = 20;

  const fetchReviews = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await roomFetch(`/api/seller/reviews?page=${page}&limit=${limit}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLoadError(data.error || "리뷰를 불러오지 못했어요.");
        return;
      }
      setReviews(data.reviews ?? []);
      setTotal(data.total ?? 0);
    } catch {
      setLoadError("리뷰를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.");
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => { fetchReviews(); }, [fetchReviews]);

  const handleSaveComment = async (reviewId: string) => {
    const comment = commentEditing[reviewId] ?? "";
    setSavingId(reviewId);
    try {
      const res = await roomFetch("/api/seller/reviews", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reviewId, sellerComment: comment }),
      });
      if (!res.ok) {
        // 실패 시 입력 중인 댓글은 그대로 두고 안내만 한다
        const data = await res.json().catch(() => ({}));
        setSavingId(null);
        await appAlert({ message: data.error || "댓글 저장에 실패했습니다. 다시 시도해 주세요.", type: "warning" });
        return;
      }
    } catch {
      setSavingId(null);
      await appAlert({ message: "댓글 저장 중 오류가 발생했습니다. 다시 시도해 주세요.", type: "warning" });
      return;
    }
    setSavingId(null);
    toast.success("저장되었습니다");
    setReviews((prev) =>
      prev.map((r) =>
        r.id === reviewId
          ? { ...r, sellerComment: comment || null, sellerCommentedAt: new Date().toISOString() }
          : r
      )
    );
    setCommentEditing((e) => { const n = { ...e }; delete n[reviewId]; return n; });
  };

  const handleToggleHidden = async (reviewId: string, current: boolean) => {
    // 낙관적 업데이트 → 실패 시 원래 값으로 되돌린다
    setReviews((prev) =>
      prev.map((r) => (r.id === reviewId ? { ...r, isHidden: !current } : r))
    );
    const revert = () =>
      setReviews((prev) =>
        prev.map((r) => (r.id === reviewId ? { ...r, isHidden: current } : r))
      );
    try {
      const res = await roomFetch("/api/seller/reviews", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reviewId, isHidden: !current }),
      });
      if (!res.ok) {
        revert();
        const data = await res.json().catch(() => ({}));
        await appAlert({ message: data.error || "변경에 실패했습니다. 다시 시도해 주세요.", type: "warning" });
      }
    } catch {
      revert();
      await appAlert({ message: "변경 중 오류가 발생했습니다. 다시 시도해 주세요.", type: "warning" });
    }
  };

  const totalPages = Math.ceil(total / limit);

  if (loading) {
    return <LoadingState label="리뷰를 불러오는 중..." />;
  }

  if (loadError) {
    return <ErrorState message={loadError} onRetry={fetchReviews} />;
  }

  if (reviews.length === 0) {
    return <EmptyState icon={<MessageSquare size={24} />} title="아직 리뷰가 없어요" />;
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-gray-500">총 {total}개 리뷰</p>

      {reviews.map((review) => {
        const isEditing = review.id in commentEditing;
        const commentValue = isEditing ? commentEditing[review.id] : (review.sellerComment ?? "");

        return (
          <div
            key={review.id}
            className={`bg-white border rounded-xl p-4 space-y-3 ${review.isHidden ? "border-gray-100 opacity-60" : "border-gray-100"}`}
          >
            {/* 상품 정보 */}
            <div className="flex items-center gap-2">
              {review.product.thumbnail && (
                <SafeImage placeholder={NO_IMAGE}
                  src={review.product.thumbnail}
                  alt={review.product.name}
                  width={36}
                  height={36}
                  className="w-9 h-9 rounded-lg object-cover flex-shrink-0"
                />
              )}
              <span className="text-[11px] text-gray-500 truncate">{review.product.name}</span>
              <div className="ml-auto flex items-center gap-1">
                {review.isHidden && (
                  <StatusBadge tone="neutral">숨김</StatusBadge>
                )}
                <button
                  onClick={() => handleToggleHidden(review.id, review.isHidden)}
                  className="flex items-center gap-1 text-[11px] text-gray-500 hover:text-gray-700 px-2 h-8 rounded-xl hover:bg-gray-50 transition-colors"
                  title={review.isHidden ? "숨김 해제" : "리뷰 숨기기"}
                >
                  {review.isHidden ? <Icon name="Eye" size={12} /> : <Icon name="Eye" size={12} />}
                  {review.isHidden ? "표시" : "숨기기"}
                </button>
              </div>
            </div>

            {/* 리뷰 내용 */}
            <div>
              <div className="flex items-center gap-2 mb-1">
                <StarRow rating={review.rating} />
                <span className="text-[11px] text-gray-500">{review.user.name}</span>
                <span className="text-[10px] text-gray-300">
                  {fmtDate(review.createdAt)}
                </span>
              </div>
              <p className="text-[12px] text-gray-700 leading-relaxed">{review.content}</p>
              {review.images.length > 0 && (
                <div className="flex gap-1.5 mt-2 flex-wrap">
                  {review.images.map((img, i) => (
                    <SafeImage
                      key={i}
                      src={img}
                      alt={`리뷰이미지${i + 1}`}
                      width={56}
                      height={56}
                      className="w-14 h-14 rounded-lg object-cover border border-gray-100"
                    />
                  ))}
                </div>
              )}
            </div>

            {/* 셀러 댓글 영역 */}
            <div className="bg-gray-50 rounded-xl p-3 border border-gray-100 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-gray-600">라이브 셀러 댓글</span>
                {review.sellerCommentedAt && !isEditing && (
                  <span className="text-[10px] text-gray-400">
                    {fmtDate(review.sellerCommentedAt)}
                  </span>
                )}
              </div>

              {isEditing ? (
                <div className="space-y-2">
                  <textarea
                    className="input-field text-[12px] resize-none"
                    rows={3}
                    placeholder="구매자에게 댓글을 남겨보세요..."
                    value={commentValue}
                    onChange={(e) =>
                      setCommentEditing((ed) => ({ ...ed, [review.id]: e.target.value }))
                    }
                  />
                  <div className="flex gap-2 justify-end">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        setCommentEditing((ed) => { const n = { ...ed }; delete n[review.id]; return n; })
                      }
                    >
                      취소
                    </Button>
                    <Button size="sm" onClick={() => handleSaveComment(review.id)} loading={savingId === review.id}>
                      저장
                    </Button>
                  </div>
                </div>
              ) : review.sellerComment ? (
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[12px] text-gray-700 leading-relaxed flex-1">{review.sellerComment}</p>
                  <button
                    onClick={() =>
                      setCommentEditing((ed) => ({ ...ed, [review.id]: review.sellerComment ?? "" }))
                    }
                    className="text-[11px] font-semibold text-brand-700 hover:text-brand-600 flex-shrink-0 mt-0.5"
                  >
                    수정
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setCommentEditing((ed) => ({ ...ed, [review.id]: "" }))}
                  className="text-[11px] font-semibold text-brand-700 hover:text-brand-600 flex items-center gap-1"
                >
                  <Icon name="Message" size={12} /> 댓글 달기
                </button>
              )}
            </div>
          </div>
        );
      })}

      {/* 페이지네이션 (공용) */}
      <Pagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />
    </div>
  );
}
