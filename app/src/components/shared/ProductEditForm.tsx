"use client";
import { sanitizeHtml } from "@/lib/sanitizeHtml";

import { Icon } from '@/components/shared/Icon';
import CampaignFields, { emptyCampaign, campaignFormError, campaignPayload, localDateInput } from "@/components/klivebox/CampaignFields";
import { useState, useEffect, useRef } from "react";
import { useRouter, useParams } from "next/navigation";
import { Bold, Italic, Heading, List, Plus, X, Save} from 'lucide-react';
import ImageUploader from "@/components/shared/ImageUploader";
import ProductSellerApprovalField from "@/components/shared/ProductSellerApprovalField";
import ProductMallLinkField, { type MallLinkPayload } from "@/components/shared/ProductMallLinkField";
import OptionGroupEditor, { type OptionGroup as OG } from "@/components/shared/OptionGroupEditor";
import { useAppDialog } from "@/components/shared/AppDialog";
import { Button } from "@/components/ui/Button";
import { Switch } from "@/components/ui/Switch";
import { Tabs } from "@/components/ui/Tabs";
import { ErrorState, LoadingState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";

interface Category { id: string; name: string; slug: string; parentId: string | null; }
interface Variant { name: string; price: string; stock: string; id?: string; stockBase?: string; }

interface Props {
  // 저장/취소 후 돌아갈 목록 경로 (브랜드: /brand/products, 관리자: /admin/products, 셀러: /seller/products)
  backHref: string;
  // 역할 모드: "brand"는 공급가만 입력·조회(판매가 비노출), "admin"은 판매가+공급가, "seller"는 판매가만
  mode?: "admin" | "brand" | "seller";
}

export default function ProductEditForm({ backHref, mode = "admin" }: Props) {
  const isBrand = mode === "brand";
  const isSeller = mode === "seller";
  const router = useRouter();
  const { appAlert } = useAppDialog();
  const toast = useToast();
  const params = useParams();
  const productId = (params?.id as string) ?? "";

  const [pageLoading, setPageLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [categories, setCategories] = useState<Category[]>([]);
  const [activeTab, setActiveTab] = useState<"basic" | "detail" | "options">("basic");
  const [showPreview, setShowPreview] = useState(false);
  const detailRef = useRef<HTMLTextAreaElement>(null);
  const [badges, setBadges] = useState<string[]>([]);
  const [shipping, setShipping] = useState({ fee: "", freeShipping: false, freeThreshold: "", remoteFee: "" });

  const [campaign, setCampaign] = useState(emptyCampaign);
  const [form, setForm] = useState({
    name: "", basePrice: "", comparePrice: "", supplyPrice: "", description: "", detailContent: "",
    categoryId: "", thumbnail: "", images: [] as string[],
    variants: [] as Variant[], isActive: true, stock: "", stockBase: "",
    coupangLowestPrice: "", naverLowestPrice: "",
  });
  // 다차원 옵션 그룹
  const [optionMode, setOptionMode] = useState<"flat" | "group">("flat");
  const [optionGroups, setOptionGroups] = useState<OG[]>([]);
  // 셀러 판매 승인 받기(2026-12-03) — 브랜드·관리자만
  const [requireSellerApproval, setRequireSellerApproval] = useState(false);
  const [mallLink, setMallLink] = useState<MallLinkPayload | undefined>(undefined); // 폐쇄몰에도 올리기(2026-12-03)

  // Fetch product data
  useEffect(() => {
    const fetchProduct = async () => {
      try {
        const res = await fetch(`/api/products/${productId}`);
        if (!res.ok) {
          const data = await res.json();
          setError(data.error || "상품을 불러올 수 없습니다");
          setPageLoading(false);
          return;
        }
        const data = await res.json();
        const p = data.product;
        setCampaign({ saleChannel: p.saleChannel || "LIVE", groupLimit: String(p.groupLimit ?? ""), groupStartsAt: localDateInput(p.groupStartsAt), groupEndsAt: localDateInput(p.groupEndsAt) });
        setForm({
          name: p.name || "",
          basePrice: p.basePrice != null ? String(p.basePrice) : "",
          comparePrice: p.comparePrice ? String(p.comparePrice) : "",
          supplyPrice: p.supplyPrice != null ? String(p.supplyPrice) : "",
          description: p.description || "",
          detailContent: p.detailContent || "",
          categoryId: p.categoryId || "",
          thumbnail: p.thumbnail || "",
          images: p.images?.map((img: any) => img.url) || [],
          // 판매 중인 옵션만 불러온다. id·stockBase 는 서버가 같은 옵션을 고쳐 쓰고
          // 화면을 연 뒤 팔린 수량을 덮어쓰지 않게 하는 데 쓴다(2026-12-03)
          variants: p.variants?.filter((v: any) => v.isActive !== false).map((v: any) => ({
            id: v.id,
            name: v.name,
            price: String(v.price),
            stock: String(v.stock),
            stockBase: String(v.stock),
          })) || [],
          isActive: p.isActive,
          stock: p.totalStock != null ? String(p.totalStock) : "",
          stockBase: p.totalStock != null ? String(p.totalStock) : "",
          coupangLowestPrice: p.coupangLowestPrice ? String(p.coupangLowestPrice) : "",
          naverLowestPrice: p.naverLowestPrice ? String(p.naverLowestPrice) : "",
        });
        setRequireSellerApproval(Boolean(p.requireSellerApproval));
        if (p.badges) {
          try { setBadges(JSON.parse(p.badges)); } catch {}
        }
        // 다차원 옵션 그룹 복원
        if (p.optionGroups) {
          try {
            const groups = JSON.parse(p.optionGroups);
            if (Array.isArray(groups) && groups.length > 0) {
              setOptionGroups(groups);
              setOptionMode("group");
            }
          } catch {}
        }
        setShipping({
          fee: p.shippingFee ? String(p.shippingFee) : "",
          freeShipping: !!p.freeShipping,
          freeThreshold: p.freeShippingThreshold ? String(p.freeShippingThreshold) : "",
          remoteFee: p.remoteAreaFee ? String(p.remoteAreaFee) : "",
        });
        setCategories(data.categories || []);
      } catch {
        setError("상품 데이터를 불러오는 중 오류가 발생했습니다");
      }
      setPageLoading(false);
    };
    fetchProduct();
  }, [productId]);

  const topCategories = categories.filter(c => !c.parentId);
  const subCategories = (pid: string) => categories.filter(c => c.parentId === pid);

  const addVariant = () => setForm({ ...form, variants: [...form.variants, { name: "", price: form.basePrice, stock: "0" }] });
  const removeVariant = (i: number) => setForm({ ...form, variants: form.variants.filter((_, idx) => idx !== i) });
  const updateVariant = (i: number, k: string, v: string) => {
    const nv = [...form.variants]; (nv[i] as any)[k] = v; setForm({ ...form, variants: nv });
  };

  const insertHtmlTag = (tag: string) => {
    const ta = detailRef.current; if (!ta) return;
    const s = ta.selectionStart, e = ta.selectionEnd, sel = form.detailContent.substring(s, e);
    let ins = "";
    switch (tag) {
      case "bold": ins = `<strong>${sel || "굵은 텍스트"}</strong>`; break;
      case "italic": ins = `<em>${sel || "기울임"}</em>`; break;
      case "h3": ins = `<h3>${sel || "소제목"}</h3>`; break;
      case "list": ins = `<ul>\n  <li>${sel || "항목"}</li>\n</ul>`; break;
      default: return;
    }
    const nc = form.detailContent.substring(0, s) + ins + form.detailContent.substring(e);
    setForm({ ...form, detailContent: nc });
    setTimeout(() => { ta.focus(); ta.selectionStart = ta.selectionEnd = s + ins.length; }, 0);
  };

  // 저장 가능 조건: 브랜드는 공급가, 관리자/셀러는 판매가가 필수
  // 2026-12-08 관리자 수정: 공급가가 판매가보다 크면 저장하지 않는다
  const supplyOverBase =
    !isBrand && !isSeller && form.supplyPrice !== "" && form.basePrice !== "" &&
    Number.isFinite(parseFloat(form.supplyPrice)) && Number.isFinite(parseFloat(form.basePrice)) &&
    parseFloat(form.supplyPrice) > parseFloat(form.basePrice);
  const canSave = !!form.name && (isBrand ? !!form.supplyPrice : !!form.basePrice) && !supplyOverBase;
  // 저장 버튼이 비활성인 이유 안내 문구
  const priceLabel = isBrand ? "공급가" : "판매가";
  const saveBlockedReason = canSave
    ? ""
    : supplyOverBase
      ? "공급가가 판매가보다 클 수 없어요"
    : !form.name && !(isBrand ? form.supplyPrice : form.basePrice)
      ? `상품명과 ${priceLabel}를 입력해 주세요`
      : !form.name
        ? "상품명을 입력해 주세요"
        : `${priceLabel}를 입력해 주세요`;

  const handleSave = async () => {
    if (!canSave) return;
    const campaignError = mode === "admin" ? campaignFormError(campaign) : "";
    if (campaignError) { setError(campaignError); return; }
    setSaving(true);
    setError("");
    try {
      const body: any = {
        ...(mode === "admin" ? campaignPayload(campaign) : {}),
        name: form.name,
        description: form.description || null,
        detailContent: form.detailContent || null,
        // 브랜드는 판매가(basePrice)·정가를 전송하지 않음 — 서버에서도 무시/차단
        ...(isBrand
          ? {}
          : {
              basePrice: parseFloat(form.basePrice),
              comparePrice: form.comparePrice ? parseFloat(form.comparePrice) : null,
            }),
        // 공급가: 브랜드/관리자만 입력 가능. 셀러는 전송하지 않음
        ...(!isSeller ? { supplyPrice: form.supplyPrice ? parseFloat(form.supplyPrice) : null } : {}),
        categoryId: form.categoryId || null,
        thumbnail: form.thumbnail || form.images[0] || null,
        images: form.images.filter(Boolean),
        variants: form.variants.filter(v => v.name),
        stock: form.stock === "" ? 0 : form.stock.trim(),
        stockBase: form.stockBase,
        badges: badges.length > 0 ? badges : null,
        isActive: form.isActive,
        shippingFee: shipping.freeShipping ? 0 : (shipping.fee ? parseFloat(shipping.fee) : 0),
        freeShipping: shipping.freeShipping,
        freeShippingThreshold: !shipping.freeShipping && shipping.freeThreshold ? parseFloat(shipping.freeThreshold) : null,
        remoteAreaFee: shipping.remoteFee ? parseFloat(shipping.remoteFee) : 0,
        // 다차원 옵션 그룹 메타데이터
        optionGroups: optionMode === "group" && optionGroups.length > 0
          ? JSON.stringify(optionGroups)
          : null,
        ...(!isSeller ? { requireSellerApproval } : {}),
        ...(!isSeller && mallLink ? { mall: mallLink } : {}),
        // 외부 최저가 (브랜드·관리자만 입력 가능)
        ...(!isSeller ? {
          coupangLowestPrice: form.coupangLowestPrice ? parseFloat(form.coupangLowestPrice) : null,
          naverLowestPrice: form.naverLowestPrice ? parseFloat(form.naverLowestPrice) : null,
        } : {}),
      };
      const res = await fetch(`/api/products/${productId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        // 셀러 화면은 공용 토스트, 관리자·브랜드 화면은 기존 안내창 유지
        const done = await res.json().catch(() => ({} as any));
        if (isSeller) toast.success("저장되었습니다");
        else await appAlert({ type: "success", message: "상품이 수정되었습니다." });
        if (done?.mallError) await appAlert(done.mallError);
        router.push(backHref);
        router.refresh();
      } else {
        const data = await res.json().catch(() => ({}));
        setError(data.error || "수정 실패");
      }
    } catch {
      setError("오류가 발생했습니다");
    }
    setSaving(false);
  };

  if (pageLoading) {
    return (
      <LoadingState label="상품 정보를 불러오는 중..." className="min-h-[50vh]" />
    );
  }

  if (error && !form.name) {
    return (
      <div className="animate-fade-in">
        <button onClick={() => router.back()} className="flex items-center gap-1 text-sm text-gray-500 mb-4 hover:text-gray-700">
          <Icon name="ChevronDown" size={16} className="rotate-90" /> 돌아가기
        </button>
        <ErrorState message={error} />
      </div>
    );
  }

  const tabLabels: Record<string, string> = { basic: "기본 정보", detail: "상세 설명", options: "이미지/옵션" };

  return (
    <div className="animate-fade-in">
      {/* Header */}
      <div className="flex items-center justify-between mb-5">
        <div className="flex items-center gap-2">
          <button onClick={() => router.back()} aria-label="뒤로 가기" className="p-1.5 -ml-1 rounded-lg hover:bg-gray-100 text-gray-500">
            <Icon name="ChevronDown" size={20} className="rotate-90" />
          </button>
          <div>
            <h1 className="text-lg font-bold text-gray-900">상품 수정</h1>
            <p className="text-xs text-gray-400">{form.name}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs cursor-pointer">
            <Switch size="sm" checked={form.isActive} onChange={(v) => setForm({ ...form, isActive: v })} label="상품 활성" />
            <span className={form.isActive ? "text-gray-900 font-semibold" : "text-gray-400"}>{form.isActive ? "활성" : "비활성"}</span>
          </label>
          <Button onClick={handleSave} disabled={!canSave} loading={saving} icon={<Save size={16} />}>
            저장
          </Button>
        </div>
      </div>

      {/* 저장 불가 사유 */}
      {saveBlockedReason && (
        <p className="-mt-3 mb-4 text-[11px] text-brand-600 text-right flex items-center justify-end gap-1">
          <Icon name="Warning" size={11} /> {saveBlockedReason}
        </p>
      )}

      {/* Error */}
      {error && (
        <div className="mb-4 p-3 bg-red-50 border border-red-100 rounded-xl text-xs text-red-600 flex items-center gap-2">
          <Icon name="Warning" size={14} /> {error}
        </div>
      )}

      {/* Tabs */}
      <Tabs
        className="mb-5"
        ariaLabel="상품 수정 항목"
        value={activeTab}
        onChange={setActiveTab}
        items={(["basic", "detail", "options"] as const).map((tab) => ({ key: tab, label: tabLabels[tab] }))}
      />

      {/* Tab Content */}
      <div className="bg-white rounded-xl border border-gray-100 p-5">
        {activeTab === "basic" && (
          <div className="space-y-4">
            {mode === "admin" && <CampaignFields value={campaign} change={setCampaign}/>}
            <div>
              <label className="text-xs font-medium text-gray-600">상품명 *</label>
              <input type="text" className="input-field mt-1 text-sm" placeholder="상품명" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
            </div>
            {isBrand ? (
              /* 브랜드: 공급가만 입력·조회 (판매가는 중간/최고관리자 전용, 비노출) */
              <div className="border border-gray-200 rounded-xl p-4 bg-gray-50/50">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-gray-700">공급가 <span className="text-red-500">*</span></label>
                  <span className="text-[10px] text-gray-400">판매가는 관리자가 설정 · 브랜드 비공개</span>
                </div>
                <div className="relative">
                  <input type="number" min="0" className="input-field text-sm pr-8 !bg-white" placeholder="0"
                    value={form.supplyPrice} onChange={e => setForm({ ...form, supplyPrice: e.target.value })} />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">원</span>
                </div>
                <p className="text-[10px] text-gray-400 mt-1.5">공급가만 입력하세요. 판매가·마진은 파트너가 설정합니다.</p>
              </div>
            ) : isSeller ? (
              /* 셀러: 판매가와 정가만 입력 (공급가 비노출) */
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-gray-600">판매가 *</label>
                  <input type="number" inputMode="numeric" onWheel={e => e.currentTarget.blur()} className="input-field mt-1 text-sm" placeholder="0" value={form.basePrice} onChange={e => setForm({ ...form, basePrice: e.target.value })} />
                </div>
                <div>
                  <label className="text-xs font-medium text-gray-600">정가 (비교가)</label>
                  <input type="number" inputMode="numeric" onWheel={e => e.currentTarget.blur()} className="input-field mt-1 text-sm" placeholder="0" value={form.comparePrice} onChange={e => setForm({ ...form, comparePrice: e.target.value })} />
                </div>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-medium text-gray-600">판매가 *</label>
                    <input type="number" className="input-field mt-1 text-sm" placeholder="0" value={form.basePrice} onChange={e => setForm({ ...form, basePrice: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-gray-600">정가 (비교가)</label>
                    <input type="number" className="input-field mt-1 text-sm" placeholder="0" value={form.comparePrice} onChange={e => setForm({ ...form, comparePrice: e.target.value })} />
                  </div>
                </div>
                <div>
                  <label className="text-xs font-medium text-gray-600">공급가 <span className="text-gray-400">(선택)</span></label>
                  <input type="number" className="input-field mt-1 text-sm" placeholder="0" value={form.supplyPrice} onChange={e => setForm({ ...form, supplyPrice: e.target.value })} />
                  {supplyOverBase && <p className="text-[11px] text-red-500 mt-1">공급가가 판매가보다 커요. 이대로는 저장할 수 없어요.</p>}
                </div>
              </>
            )}
            <div>
              <label className="text-xs font-medium text-gray-600">카테고리</label>
              <select className="input-field mt-1 text-sm" value={form.categoryId} onChange={e => setForm({ ...form, categoryId: e.target.value })}>
                <option value="">선택</option>
                {topCategories.map(cat => (
                  <optgroup key={cat.id} label={cat.name}>
                    <option value={cat.id}>{cat.name} (전체)</option>
                    {subCategories(cat.id).map(sub => <option key={sub.id} value={sub.id}>&nbsp;&nbsp;{sub.name}</option>)}
                  </optgroup>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-gray-600">설명</label>
              <textarea className="input-field mt-1 h-20 resize-none text-sm" placeholder="간단 설명" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
            </div>
            <div>
              <label className="text-xs font-medium text-gray-600 mb-2 block">배지</label>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { v: "FREE_SHIPPING", l: "무료배송", c: "bg-blue-50 text-blue-600" },
                  { v: "NEW", l: "신상품", c: "bg-emerald-50 text-emerald-600" },
                  { v: "BEST", l: "베스트", c: "bg-orange-50 text-orange-600" },
                  { v: "HOT_DEAL", l: "특가", c: "bg-red-50 text-red-600" },
                  { v: "LIMITED", l: "한정판", c: "bg-purple-50 text-purple-600" },
                  { v: "HANDMADE", l: "핸드메이드", c: "bg-brand-50 text-brand-700" },
                ].map(b => (
                  <button key={b.v} type="button" onClick={() => setBadges(p => p.includes(b.v) ? p.filter(x => x !== b.v) : [...p, b.v])}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-all ${badges.includes(b.v) ? b.c + " border-current" : "bg-gray-50 text-gray-400 border-gray-200"}`}>
                    {badges.includes(b.v) && <Icon name="Check" size={12} className="mr-0.5 align-[-2px]" />}{b.l}
                  </button>
                ))}
              </div>
            </div>

            {/* 배송 설정 */}
            <div className="border border-gray-200 rounded-xl p-4 space-y-3.5">
              <label className="text-xs font-medium text-gray-600 flex items-center gap-1.5">
                <Icon name="Truck" size={13} /> 배송 설정
              </label>
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input type="checkbox" className="w-4 h-4 rounded accent-brand-600"
                  checked={shipping.freeShipping}
                  onChange={e => setShipping(s => ({ ...s, freeShipping: e.target.checked }))} />
                <span className="text-xs font-medium text-gray-700">무료배송</span>
              </label>
              {!shipping.freeShipping && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-medium text-gray-500 mb-1 block">배송료</label>
                    <input type="number" min="0" className="input-field text-sm" placeholder="0"
                      value={shipping.fee} onChange={e => setShipping(s => ({ ...s, fee: e.target.value }))} />
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-gray-500 mb-1 block">무료배송 기준금액 (선택)</label>
                    <input type="number" min="0" className="input-field text-sm" placeholder="예: 50000"
                      value={shipping.freeThreshold} onChange={e => setShipping(s => ({ ...s, freeThreshold: e.target.value }))} />
                  </div>
                </div>
              )}
              <div className="max-w-[50%]">
                <label className="text-[11px] font-medium text-gray-500 mb-1 block">도서산간 추가배송비 (선택)</label>
                <input type="number" min="0" className="input-field text-sm" placeholder="예: 3000"
                  value={shipping.remoteFee} onChange={e => setShipping(s => ({ ...s, remoteFee: e.target.value }))} />
              </div>
            </div>

            {/* 셀러 판매 승인 받기 (브랜드·관리자만) */}
            {!isSeller && (
              <ProductSellerApprovalField value={requireSellerApproval} onChange={setRequireSellerApproval} />
            )}

            {/* 폐쇄몰에도 올리기 — 최고관리자(K 라이브 박스는 브랜드도). 쓸 수 없는 계정·셀러 직접 등록 상품은 칸이 보이지 않음 */}
            {!isSeller && productId && (
              <ProductMallLinkField
                productId={productId}
                defaultListPrice={form.basePrice || form.supplyPrice || ""}
                defaultSupplyPrice={form.supplyPrice || ""}
                defaultShippingFee={shipping.freeShipping ? "0" : (shipping.fee || "0")}
                isBrand={isBrand}
                onChange={setMallLink}
              />
            )}

            {/* 외부 최저가 (브랜드·관리자만 입력) */}
            {!isSeller && (
              <div className="border border-gray-200 rounded-xl p-4 space-y-3">
                <label className="text-xs font-medium text-gray-600">외부 최저가 참고 <span className="text-gray-400">(선택)</span></label>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-medium text-gray-500 mb-1 block">쿠팡 최저가</label>
                    <div className="relative">
                      <input type="number" min="0" className="input-field text-sm pr-8" placeholder="0"
                        value={form.coupangLowestPrice} onChange={e => setForm({ ...form, coupangLowestPrice: e.target.value })} />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">원</span>
                    </div>
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-gray-500 mb-1 block">네이버 최저가</label>
                    <div className="relative">
                      <input type="number" min="0" className="input-field text-sm pr-8" placeholder="0"
                        value={form.naverLowestPrice} onChange={e => setForm({ ...form, naverLowestPrice: e.target.value })} />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">원</span>
                    </div>
                  </div>
                </div>
                <p className="text-[10px] text-gray-400">입력하면 셀러가 참고하여 판매를 시작합니다.</p>
              </div>
            )}
          </div>
        )}

        {activeTab === "detail" && (
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-medium text-gray-600">상세 콘텐츠 (HTML)</label>
              <button type="button" onClick={() => setShowPreview(!showPreview)} className="text-[11px] text-gray-400 hover:text-gray-600 flex items-center gap-1">
                <Icon name="Eye" size={12} />{showPreview ? "편집" : "미리보기"}
              </button>
            </div>
            <div className="flex items-center gap-0.5 mb-1 p-1.5 bg-gray-50 rounded-t-lg border border-b-0 border-gray-200">
              {[{ t: "bold", i: <Bold size={14} />, label: "굵게" }, { t: "italic", i: <Italic size={14} />, label: "기울임" }, { t: "h3", i: <Heading size={14} />, label: "소제목" }, { t: "list", i: <List size={14} />, label: "목록" }].map(b => (
                <button key={b.t} type="button" onClick={() => insertHtmlTag(b.t)} aria-label={b.label} title={b.label} className="p-1.5 rounded hover:bg-gray-200 text-gray-500">{b.i}</button>
              ))}
            </div>
            {showPreview ? (
              <div className="border border-gray-200 rounded-b-lg p-4 min-h-[200px] bg-white">
                {form.detailContent ? <div className="prose prose-sm max-w-none text-sm" dangerouslySetInnerHTML={{ __html: sanitizeHtml(form.detailContent) }} /> : <p className="text-xs text-gray-400 text-center mt-10">미리보기 없음</p>}
              </div>
            ) : (
              <textarea ref={detailRef} className="input-field h-52 resize-y font-mono text-xs rounded-t-none" placeholder="HTML 상세 정보를 입력하세요..." value={form.detailContent} onChange={e => setForm({ ...form, detailContent: e.target.value })} />
            )}
          </div>
        )}

        {activeTab === "options" && (
          <div className="space-y-5">
            {/* Thumbnail */}
            <div>
              <label className="text-xs font-medium text-gray-600 mb-1.5 block">썸네일</label>
              <ImageUploader images={form.thumbnail ? [form.thumbnail] : []} onChange={urls => setForm(prev => ({ ...prev, thumbnail: urls[0] || "" }))} maxImages={1} compact />
            </div>
            {/* Images */}
            <ImageUploader images={form.images} onChange={imgs => setForm(prev => ({ ...prev, images: imgs }))} maxImages={10} label="상품 이미지" />
            {/* 재고 수량 (옵션 미사용 단일 상품) */}
            {form.variants.length === 0 && (
              <div>
                <label className="text-xs font-medium text-gray-600 mb-1.5 block flex items-center gap-1"><Icon name="Package" size={13} /> 재고 수량</label>
                <input type="number" min="0" className="input-field text-sm w-40" placeholder="0"
                  value={form.stock} onChange={e => setForm({ ...form, stock: e.target.value })} />
                <p className="text-[11px] text-gray-400 mt-1">옵션을 추가하면 옵션별 재고 합계로 계산됩니다.</p>
              </div>
            )}
            {/* 옵션 (다차원 그룹 or 단순) */}
            <div>
              <label className="text-xs font-medium text-gray-600 mb-2 block">옵션 (사이즈, 색상 등)</label>
              <OptionGroupEditor
                optionMode={optionMode}
                variants={form.variants}
                optionGroups={optionGroups}
                basePrice={form.basePrice || form.supplyPrice || "0"}
                onChange={(patch) => {
                  if (patch.optionMode !== undefined) setOptionMode(patch.optionMode);
                  if (patch.optionGroups !== undefined) setOptionGroups(patch.optionGroups);
                  if (patch.variants !== undefined) setForm(f => ({ ...f, variants: patch.variants! }));
                }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Mobile Save Button */}
      <div className="mt-5 sm:hidden">
        {saveBlockedReason && (
          <p className="mb-2 text-[11px] text-brand-600 text-center">{saveBlockedReason}</p>
        )}
        <Button size="lg" fullWidth onClick={handleSave} disabled={!canSave} loading={saving} icon={<Save size={16} />}>
          {saving ? "저장 중..." : "변경사항 저장"}
        </Button>
      </div>
    </div>
  );
}
