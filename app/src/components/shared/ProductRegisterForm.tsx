"use client";
import { sanitizeHtml } from "@/lib/sanitizeHtml";
import ProductGuideNote from "@/components/seller/ProductGuideNote";

import { Icon } from '@/components/shared/Icon';
import CampaignFields, { emptyCampaign, campaignPayload } from "@/components/klivebox/CampaignFields";
import { useState, useEffect, useRef } from "react";
import {X, Loader2, Eye, Bold, Italic, Heading, List, Users, Hash, Percent, ImagePlus, Link as LinkIcon, Upload, Radio, Package, Tag, Circle, ArrowRight, Plus} from 'lucide-react';
import { Button } from "@/components/ui/Button";
import ImageUploader from "@/components/shared/ImageUploader";
import { useAppDialog } from "@/components/shared/AppDialog";
import { useFeatureFlags } from "@/components/shared/FeatureFlagsProvider";
import { computeBrandUnitMargin, MARGIN_BASE_LABEL } from "@/lib/margin";
import ProductSellerApprovalField from "@/components/shared/ProductSellerApprovalField";
import ProductMallLinkField, { type MallLinkPayload } from "@/components/shared/ProductMallLinkField";
import OptionGroupEditor, { type OptionGroup as OG } from "@/components/shared/OptionGroupEditor";
import BulkProductRegister from "@/components/shared/BulkProductRegister";

interface Category { id: string; name: string; slug: string; parentId: string | null; }
// 마진 정책: 브랜드별 파트너 마진 산정 방식
type MarginPolicy = { method: "PERCENTAGE" | "SUPPLY_BASE"; base: "SUPPLY" | "SALE"; rate: number };
interface Brand { id: string; brandName: string; marginPolicy?: MarginPolicy | null }
interface Props {
  brands: Brand[];
  mode: "admin" | "brand" | "seller" | "middle";
  buttonLabel?: string;
  // 브랜드 모드: 해당 브랜드의 마진 정책 (관리자 모드는 brands[].marginPolicy 로 브랜드 선택 시 반영)
  marginPolicy?: MarginPolicy | null;
}

type ProductType = "normal" | "live";

// 단계 정의
const NORMAL_STEPS = ["type", "basic", "detail", "options"] as const;
const LIVE_STEPS = ["type", "basic", "detail", "options"] as const;

type StepId = "type" | "basic" | "detail" | "options";

const STEP_INFO: Record<StepId, { label: string; icon: any; desc: string }> = {
  type: { label: "상품 유형", icon: Package, desc: "상품 유형을 선택하세요" },
  basic: { label: "기본 정보", icon: Tag, desc: "상품 기본 정보를 입력하세요" },
  detail: { label: "상세 설명", icon: Eye, desc: "상세 설명을 작성하세요" },
  options: { label: "이미지/옵션", icon: ImagePlus, desc: "이미지와 옵션을 설정하세요" },
};

export default function ProductRegisterForm({ brands, mode, buttonLabel, marginPolicy }: Props) {
  const { appAlert, appConfirm } = useAppDialog();
  // 상품 등록 탭 노출은 최고관리자 권한설정(기능 토글)을 따른다.
  // - 일반상품: flags.regNormal / 라이브커머스: 항상 노출
  const flags = useFeatureFlags();
  const [marketPrice, setMarketPrice] = useState({ naverLowestPrice: "", coupangLowestPrice: "" });
  const [campaign, setCampaign] = useState(emptyCampaign);
  const [showForm, setShowForm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [form, setForm] = useState({
    name: "", basePrice: "", comparePrice: "", description: "", detailContent: "",
    brandId: "", categoryId: "", thumbnail: "", images: [] as string[],
    supplyPrice: "", middleAdminMargin: "", // 공급가 / 파트너 단가 마진
    stock: "", // 단일 상품 재고 수량 (옵션 미사용 시)
    variants: [] as { name: string; price: string; stock: string }[],
  });
  // 다차원 옵션 그룹
  const [optionMode, setOptionMode] = useState<"flat" | "group">("flat");
  const [optionGroups, setOptionGroups] = useState<OG[]>([]);
  // 셀러 판매 승인 받기(2026-12-03) — 브랜드·파트너·최고관리자만
  const [requireSellerApproval, setRequireSellerApproval] = useState(false);
  const [mallLink, setMallLink] = useState<MallLinkPayload | undefined>(undefined); // 폐쇄몰에도 올리기(2026-12-03)
  const [currentStep, setCurrentStep] = useState(0);
  const [showPreview, setShowPreview] = useState(false);
  const detailRef = useRef<HTMLTextAreaElement>(null);
  const detailImgRef = useRef<HTMLInputElement>(null);
  const [detailImgUploading, setDetailImgUploading] = useState(false);
  const [productType, setProductType] = useState<ProductType>("normal");
  const [badges, setBadges] = useState<string[]>([]);
  // 배송 설정
  const [shipping, setShipping] = useState({ fee: "", freeShipping: false, freeThreshold: "", remoteFee: "" });
  // 인플루언서 커미션 (브랜드/관리자용)
  const [commissionRate, setCommissionRate] = useState("");
  // 제공 방식: SUPPLY(공급가로 제공) / COMMISSION(수수료로 제공)
  const [priceModel, setPriceModel] = useState<"SUPPLY" | "COMMISSION">("SUPPLY");
  // 수수료 제공 시: 판매가(소비자 정가) / 셀러 수수료율(%)
  const [commissionSalePrice, setCommissionSalePrice] = useState("");
  const [sellerCommissionRate, setSellerCommissionRate] = useState("");

  useEffect(() => {
    if (showForm) {
      fetch("/api/products/register").then(r => r.json()).then(d => setCategories(d.categories || [])).catch(() => {});
    }
  }, [showForm]);

  const topCategories = categories.filter(c => !c.parentId);
  const subCategories = (pid: string) => categories.filter(c => c.parentId === pid);

  // 브랜드는 공급가만 입력 (판매가·마진·커미션은 파트너가 결정)
  const isBrandOnly = mode === "brand";
  // 공급가/마진 입력 노출 여부 (셀러는 판매가만 입력). 파트너 직접 등록도 공급가/마진 입력.
  const showSupplyFields = mode === "admin" || mode === "brand" || mode === "middle";
  // 카탈로그(관리자/브랜드/파트너) 등록 여부 — 제공 방식(공급가/수수료) 선택 대상
  const sellerSetsPrice = mode === "admin" || mode === "brand" || mode === "middle";
  // 공급가 제공 상품의 판매가는 등록하는 관리자(최고·파트너)가 확정한다. 셀러는 이 판매가로만 판매.
  // 브랜드는 공급가만 입력하고 판매가는 파트너가 설정한다.
  const adminSetsSalePrice = mode === "admin" || mode === "middle";
  // 현재 적용할 마진 정책: 브랜드 모드는 prop, 관리자 모드는 선택된 브랜드의 정책
  const activeMarginPolicy: MarginPolicy | null =
    mode === "brand"
      ? marginPolicy ?? null
      : mode === "admin"
        ? (brands.find(b => b.id === form.brandId)?.marginPolicy ?? null)
        : null;
  // PERCENTAGE: 마진 자동계산(읽기전용) / SUPPLY_BASE 또는 정책없음: 직접입력
  const isPercentagePolicy = activeMarginPolicy?.method === "PERCENTAGE";
  // 퍼센트 정책일 때 실시간 산출 마진
  const computedMargin = isPercentagePolicy && activeMarginPolicy
    ? computeBrandUnitMargin({
        method: "PERCENTAGE",
        base: activeMarginPolicy.base,
        rate: activeMarginPolicy.rate,
        salePrice: parseFloat(form.basePrice) || 0,
        supplyPrice: parseFloat(form.supplyPrice) || 0,
      })
    : 0;

  const addVariant = () => setForm({ ...form, variants: [...form.variants, { name: "", price: form.basePrice, stock: "0" }] });
  const removeVariant = (i: number) => setForm({ ...form, variants: form.variants.filter((_, idx) => idx !== i) });
  const updateVariant = (i: number, k: string, v: string) => {
    const nv = [...form.variants]; (nv[i] as any)[k] = v; setForm({ ...form, variants: nv });
  };

  const handleDetailImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDetailImgUploading(true);
    try {
      const formData = new FormData();
      formData.append("files", file);
      const res = await fetch("/api/upload", { method: "POST", body: formData });
      if (res.ok) {
        const data = await res.json();
        const url = data.urls?.[0];
        if (url && detailRef.current) {
          const ta = detailRef.current;
          const s = ta.selectionStart;
          const ins = `<img src="${url}" style="max-width:100%;height:auto;" alt="상세이미지" />`;
          const nc = form.detailContent.substring(0, s) + ins + form.detailContent.substring(s);
          setForm({ ...form, detailContent: nc });
        }
      }
    } catch {} finally { setDetailImgUploading(false); if (detailImgRef.current) detailImgRef.current.value = ""; }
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

  const isLive = productType === "live";
  // 셀러 화면은 "내 상품 등록", 그 외 역할은 기존 문구를 사용한다.
  const isSeller = mode === "seller";
  const formTitle = buttonLabel || (isSeller ? "내 상품 등록" : "내상품등록");

  const allProductTypeTabs: { id: ProductType; label: string; icon: any; color: string; desc: string }[] = [
    { id: "normal", label: isSeller ? "일반 판매" : "일반상품", icon: Package, color: "bg-gray-900", desc: "일반 판매 상품" },
    { id: "live", label: "라이브커머스", icon: Radio, color: "bg-red-500", desc: "라이브 방송 판매 상품" },
  ];
  // 권한설정 토글에 따라 노출할 유형 탭만 남긴다. (라이브커머스는 항상 노출)
  // 2026-12-03: '일반상품 / 라이브커머스' 고르기를 없앴다 — 고른 값이 어디에도 쓰이지 않았다.
  //  방송에 올릴 수 있는지는 승인과 셀러의 방송별 노출 스위치로 정한다. 유형이 하나뿐이라 유형 단계도 건너뛴다.
  const productTypeTabs = allProductTypeTabs.filter((pt) => pt.id === "normal");
  const defaultProductType: ProductType = productTypeTabs[0]?.id ?? "live";

  // 고를 수 있는 유형이 하나뿐이면 선택할 게 없으므로 유형 단계를 건너뛴다.
  const skipTypeStep = productTypeTabs.length <= 1;
  const steps: StepId[] = (isLive ? [...LIVE_STEPS] : [...NORMAL_STEPS])
    .filter((s) => !(skipTypeStep && s === "type"));
  const currentStepId = steps[currentStep] || "type";
  const isLastStep = currentStep === steps.length - 1;
  const isFirstStep = currentStep === 0;

  // 가격 역전 검사 — 정가(comparePrice)는 판매가 위에 취소선으로 붙는 비교가라
  // 판매가보다 낮으면 "할인인데 더 비싼" 표시가 되어버린다. 둘 다 입력된 경우만 검사.
  const isPriceInverted = (): boolean => {
    const usesCommissionPrice = sellerSetsPrice && priceModel === "COMMISSION";
    // 브랜드 공급가 등록은 판매가 입력이 없으므로 검사 대상 아님
    if (isBrandOnly && !usesCommissionPrice) return false;
    const sale = parseFloat(usesCommissionPrice ? commissionSalePrice : form.basePrice);
    const compare = parseFloat(form.comparePrice);
    if (!Number.isFinite(sale) || !Number.isFinite(compare)) return false;
    return compare < sale;
  };

  // 공급가 제공 + 관리자 등록: 판매가 < 공급가 역전 검사 (둘 다 입력된 경우만)
  const isBelowSupply = (): boolean => {
    if (!adminSetsSalePrice || priceModel === "COMMISSION") return false;
    const sale = parseFloat(form.basePrice);
    const supply = parseFloat(form.supplyPrice);
    if (!Number.isFinite(sale) || !Number.isFinite(supply)) return false;
    return sale < supply;
  };

  const canGoNext = (): boolean => {
    switch (currentStepId) {
      case "type": return true;
      case "basic":
        if (!form.name) return false;
        if (mode === "admin" && campaign.saleChannel === "GROUP" && (!Number.isSafeInteger(Number(campaign.groupLimit)) || Number(campaign.groupLimit) < 1 || !(new Date(campaign.groupEndsAt).getTime() > Date.now()))) return false;
        // 정가(comparePrice)는 취소선으로 표시되는 비교가이므로 판매가보다 낮을 수 없다.
        if (isPriceInverted()) return false;
        if (sellerSetsPrice) {
          // 수수료 제공: 판매가 필수 / 공급가 제공: 공급가 필수 (+ 관리자는 판매가도 필수, 공급가 이상)
          if (priceModel === "COMMISSION") return !!commissionSalePrice;
          if (!form.supplyPrice) return false;
          if (adminSetsSalePrice) return !!form.basePrice && !isBelowSupply();
          return true;
        }
        return !!form.basePrice;
      case "detail": return true;
      case "options": return true;
      default: return true;
    }
  };

  const getNextValidationMsg = (): string => {
    switch (currentStepId) {
      case "basic":
        if (!form.name) return "상품명을 입력해주세요";
        if (mode === "admin" && campaign.saleChannel === "GROUP" && !(Number(campaign.groupLimit)>0 && new Date(campaign.groupEndsAt).getTime()>Date.now())) return "공동구매 총수량과 마감 일시를 확인해 주세요.";
        if (sellerSetsPrice) {
          if (priceModel === "COMMISSION" && !commissionSalePrice) return "판매가(소비자 정가)를 입력해주세요";
          if (priceModel !== "COMMISSION" && !form.supplyPrice) return "공급가를 입력해주세요";
          if (priceModel !== "COMMISSION" && adminSetsSalePrice && !form.basePrice) return "판매가를 입력해주세요";
          if (priceModel !== "COMMISSION" && isBelowSupply()) return "공급가가 판매가보다 클 수 없어요. 금액을 다시 확인해 주세요";
        } else if (!form.basePrice) {
          return "판매가를 입력해주세요";
        }
        if (isPriceInverted()) return "정가는 판매가보다 낮을 수 없습니다";
        return "필수 항목을 확인해주세요";
      default:
        return "필수 항목을 입력해주세요";
    }
  };

  const handleNext = () => {
    if (isLastStep) { handleSubmit(); return; }
    if (canGoNext()) {
      setCurrentStep(prev => Math.min(prev + 1, steps.length - 1));
    } else {
      appAlert({ title: "필수 항목 확인", message: getNextValidationMsg(), type: "highlight" });
    }
  };
  const handlePrev = () => setCurrentStep(prev => Math.max(prev - 1, 0));

  // 수수료 제공 여부 (브랜드/관리자 등록 시에만 유효)
  const isCommissionModel = sellerSetsPrice && priceModel === "COMMISSION";

  const handleSubmit = async () => {
    // 제공 방식별 basePrice 결정
    // - 수수료 제공(COMMISSION): 브랜드/관리자가 입력한 판매가(소비자 정가)를 basePrice로 확정
    // - 공급가 제공(SUPPLY) + 관리자/파트너: 관리자가 입력한 판매가로 확정
    // - 공급가 제공(SUPPLY) + 브랜드: 공급가로 임시 저장(파트너가 판매가 설정)
    // - 셀러 직접 등록: 셀러가 입력한 판매가
    const effectiveBasePrice = isCommissionModel
      ? commissionSalePrice
      : (isBrandOnly ? form.supplyPrice : form.basePrice);
    // 필수값 누락 시 조용히 종료하지 않고 사용자에게 안내 (등록이 안 되는 것처럼 보이는 문제 방지)
    if (!form.name) { appAlert("상품명을 입력해주세요"); return; }
    if (!isCommissionModel && sellerSetsPrice && !form.supplyPrice) { appAlert("공급가를 입력해주세요"); return; }
    if (!isCommissionModel && isBelowSupply()) { appAlert("공급가가 판매가보다 클 수 없어요. 금액을 다시 확인해 주세요"); return; }
    if (!effectiveBasePrice) {
      appAlert(
        isCommissionModel ? "판매가(소비자 정가)를 입력해주세요"
        : isBrandOnly ? "공급가를 입력해주세요"
        : "판매가를 입력해주세요"
      );
      return;
    }
    // 판매가가 확인한 네이버·쿠팡 최저가보다 비싸면 저장 전에 한 번 확인한다(몰에서는 판매 준비 상태가 될 수 있음).
    if (mode === "admin") {
      const sale = parseFloat(effectiveBasePrice);
      const lows = [["네이버", marketPrice.naverLowestPrice], ["쿠팡", marketPrice.coupangLowestPrice]]
        .map(([k, v]) => [k, parseFloat(String(v))] as const)
        .filter(([, v]) => Number.isFinite(v) && v > 0 && sale > v);
      if (lows.length) {
        const ok = await appConfirm({
          title: "최저가보다 비싼 판매가",
          message: `판매가 ${sale.toLocaleString()}원이 ${lows.map(([k, v]) => `${k} 최저가 ${v.toLocaleString()}원`).join(", ")}보다 높아요.\n이대로 저장하면 몰에서 판매 가격 확인 중으로 보일 수 있어요. 그래도 저장할까요?`,
        });
        if (!ok) return;
      }
    }
    setLoading(true);
    try {
      const body: any = {
        ...(mode === "admin" ? { ...campaignPayload(campaign), ...marketPrice } : {}),
        ...form, basePrice: parseFloat(effectiveBasePrice),
        comparePrice: form.comparePrice ? parseFloat(form.comparePrice) : null,
        brandId: form.brandId || null, categoryId: form.categoryId || null,
        thumbnail: form.thumbnail || form.images[0] || null,
        variants: form.variants.filter(v => v.name), images: form.images.filter(Boolean),
        badges: badges.length > 0 ? badges : null,
        productType, allowLiveCommerce: isLive,
        requireSellerApproval: mode !== "seller" ? requireSellerApproval : false,
        ...(mallLink?.enabled && (mode === "admin" || mode === "brand") ? { mall: mallLink } : {}),
        shippingFee: shipping.freeShipping ? 0 : (shipping.fee ? parseFloat(shipping.fee) : 0),
        freeShipping: shipping.freeShipping,
        freeShippingThreshold: !shipping.freeShipping && shipping.freeThreshold ? parseFloat(shipping.freeThreshold) : null,
        remoteAreaFee: shipping.remoteFee ? parseFloat(shipping.remoteFee) : 0,
        // 다차원 옵션 그룹 메타데이터
        optionGroups: optionMode === "group" && optionGroups.length > 0
          ? JSON.stringify(optionGroups)
          : null,
      };
      // 제공 방식 (브랜드/관리자 전용, 셀러 직접 등록은 항상 SUPPLY)
      body.priceModel = sellerSetsPrice ? priceModel : "SUPPLY";
      if (isCommissionModel) {
        // 수수료로 제공: 판매가는 basePrice로 확정, 공급가 개념 없음
        body.supplyPrice = null;
        body.middleAdminMargin = null;
        body.sellerCommissionRate = sellerCommissionRate ? parseFloat(sellerCommissionRate) : null;
      } else if (showSupplyFields) {
        // 공급가 / 파트너 마진 (브랜드/관리자 전용)
        body.supplyPrice = form.supplyPrice ? parseFloat(form.supplyPrice) : null;
        // 퍼센트 정책은 서버에서 재계산하므로 전달 불필요. 직접입력일 때만 전달.
        body.middleAdminMargin = isPercentagePolicy
          ? null
          : (form.middleAdminMargin ? parseFloat(form.middleAdminMargin) : null);
      }
      // 커미션 정보 (관리자 인플루언서 커미션 — 기존 동작 유지)
      if ((mode === "admin" || mode === "brand") && commissionRate) {
        body.commissionRate = parseFloat(commissionRate);
      }
      const res = await fetch("/api/products/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (res.ok) {
        setShowForm(false);
        // 역할별 등록 후 처리(서버 공개 정책)에 맞춘 안내
        const successMsg =
          mode === "seller" ? "상품이 등록되었습니다. 바로 판매중 목록에 표시됩니다."
          : mode === "brand" ? "상품이 등록되었습니다. 파트너가 판매가를 설정한 뒤 셀러에게 공개됩니다."
          : mode === "middle" ? "상품이 등록되었습니다. 최고관리자 승인 후 내 소속 셀러에게 공개됩니다."
          : "상품이 등록되었습니다.";
        const done = await res.json().catch(() => ({} as any));
        await appAlert({ type: "success", message: successMsg });
        if (done?.mallError) await appAlert(done.mallError);
        window.location.reload();
      }
      else {
        const d = await res.json().catch(() => ({}));
        await appAlert(d.error || `등록 실패 (${res.status})`);
      }
    } catch (err) {
      // 네트워크 오류 등 예외를 조용히 삼키지 않고 사용자에게 안내
      await appAlert("등록 중 오류가 발생했습니다. 네트워크 상태를 확인 후 다시 시도해주세요.");
    } finally {
      setLoading(false);
    }
  };

  // 현재 선택된 유형이 숨겨진 경우(또는 폼 열림 시) 노출 가능한 첫 유형으로 교정.
  useEffect(() => {
    if (!productTypeTabs.some((pt) => pt.id === productType)) {
      setProductType(defaultProductType);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flags.regNormal, showForm]);

  const resetForm = () => {
    setMarketPrice({ naverLowestPrice: "", coupangLowestPrice: "" });
    setCampaign(emptyCampaign);
    setForm({ name: "", basePrice: "", comparePrice: "", description: "", detailContent: "", brandId: "", categoryId: "", thumbnail: "", images: [], supplyPrice: "", middleAdminMargin: "", stock: "", variants: [] });
    setBadges([]); setCurrentStep(0); setProductType(defaultProductType); setCommissionRate("");
    setShipping({ fee: "", freeShipping: false, freeThreshold: "", remoteFee: "" });
    setRequireSellerApproval(false);
    setMallLink(undefined);
    setPriceModel("SUPPLY"); setCommissionSalePrice(""); setSellerCommissionRate("");
    setOptionMode("flat"); setOptionGroups([]);
  };

  // 작성 중인 내용이 있는지 (닫기 전 확인용)
  const isDirty = (): boolean =>
    !!(form.name || form.basePrice || form.comparePrice || form.description || form.detailContent ||
      form.categoryId || form.brandId || form.thumbnail || form.images.length > 0 ||
      form.supplyPrice || form.middleAdminMargin || form.stock || form.variants.length > 0 ||
      optionGroups.length > 0 || badges.length > 0 || commissionRate || commissionSalePrice || sellerCommissionRate ||
      shipping.fee || shipping.freeThreshold || shipping.remoteFee || shipping.freeShipping);

  const requestClose = async () => {
    if (isDirty() && !(await appConfirm({ message: "작성 중인 내용이 사라집니다. 닫을까요?", type: "warning", confirmText: "닫기", cancelText: "계속 작성" }))) return;
    setShowForm(false);
  };

  // ESC 로 닫기 (작성 중이면 확인). 확인창(AppDialog)이 떠 있으면 그쪽이 ESC 를 먼저 받는다.
  useEffect(() => {
    if (!showForm) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing || loading) return;
      requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showForm, loading, form, optionGroups, badges, commissionRate, commissionSalePrice, sellerCommissionRate, shipping]);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {/* 대량 등록: 엑셀 일괄 등록. 상품 등록 화면에서는 계정(역할)과 무관하게 항상 노출한다.
            (일반상품 탭 토글 flags.regNormal 과 무관 — 대량 등록은 별도 기능이므로 게이트하지 않음) */}
        <BulkProductRegister mode={mode} brands={brands} />
        <Button onClick={() => { resetForm(); setShowForm(true); }} icon={<Plus size={16} />} className="whitespace-nowrap">
          {isSeller ? formTitle : (<><span className="hidden sm:inline">{formTitle}</span><span className="sm:hidden">등록</span></>)}
        </Button>
      </div>

      {showForm && (
        <div className="fixed inset-0 z-[90] bg-black/40 flex items-start justify-center p-0 sm:p-4 overflow-y-auto">
          <div role="dialog" aria-modal="true" aria-label={formTitle} className="bg-white w-full sm:max-w-xl sm:rounded-2xl sm:shadow-2xl sm:my-6 min-h-[100dvh] sm:min-h-0 flex flex-col max-h-[100dvh] sm:max-h-[90dvh]">

            {/* Header */}
            <div className="flex-shrink-0 px-4 sm:px-6 pt-5 pb-3 border-b border-gray-100">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  {!isFirstStep && (
                    <button onClick={handlePrev} aria-label="이전 단계" className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-400 hover:text-gray-600 transition-all">
                      <Icon name="ChevronDown" size={18} className="rotate-90" />
                    </button>
                  )}
                  <div>
                    <h3 className="text-lg font-bold text-gray-900">{formTitle}</h3>
                    {isSeller && <p className="text-xs text-gray-500 mt-0.5">옵션·상세 설명까지 등록해요</p>}
                  </div>
                </div>
                <button onClick={requestClose} aria-label="닫기" className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-400 hover:text-gray-600 transition-all">
                  <X size={18} />
                </button>
              </div>

              {/* 위자드 스텝 인디케이터 */}
              {/* 막대는 모두 같은 높이의 한 줄, 단계명은 모든 화면에서 막대 아래. 현재 단계만 진한 노랑으로 강조 */}
              <div className="flex items-start gap-1.5 mb-1">
                {steps.map((step, idx) => {
                  const info = STEP_INFO[step];
                  const isActive = idx === currentStep;
                  const isCompleted = idx < currentStep;
                  return (
                    <button
                      key={step}
                      type="button"
                      onClick={() => idx <= currentStep && setCurrentStep(idx)}
                      aria-current={isActive ? "step" : undefined}
                      className="flex-1 min-w-0 flex flex-col items-center gap-1.5"
                    >
                      <div className={`w-full h-1 rounded-full transition-colors ${
                        isActive ? "bg-brand-500" : isCompleted ? "bg-brand-200" : "bg-gray-200"
                      }`} />
                      <span className={`text-[11px] leading-4 whitespace-nowrap truncate max-w-full transition-colors ${
                        isActive ? "text-gray-900 font-bold" : isCompleted ? "text-gray-500 font-medium" : "text-gray-400 font-medium"
                      }`}>{info.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto overscroll-contain">
              <div className="px-4 sm:px-6 py-5 space-y-5">
                {isSeller && (
                  <ProductGuideNote
                    id="seller-product-register"
                    title="여기서 등록하는 상품 = 내 상품(상세 등록)"
                    showTypeGuide={false}
                    rows={[
                      { label: "구매자에게", text: <>셀러샵 &lsquo;상품&rsquo; 탭(상품 관리의 &lsquo;셀러샵에 진열하기&rsquo;를 켠 경우)과 라이브 방송에 쓸 수 있어요.</> },
                      { label: "여기 없는 곳", text: <>주문서에는 나오지 않아요. 주문서에서 고를 상품은 주문 관리 &gt; [주문서 설정]에서 등록해요.</> },
                    ]}
                  />
                )}

                {/* STEP: 상품 유형 선택 */}
                {currentStepId === "type" && (
                  <div className="space-y-4 animate-fade-in">
                    <div>
                      <h4 className="text-sm font-bold text-gray-800 mb-1">상품 유형 선택</h4>
                      <p className="text-xs text-gray-400">등록할 상품의 유형을 선택하세요</p>
                    </div>
                    <div className="space-y-2.5">
                      {productTypeTabs.map(pt => (
                        <button
                          key={pt.id}
                          type="button"
                          onClick={() => { setProductType(pt.id); setCurrentStep(0); }}
                          className={`w-full flex items-center gap-3.5 px-4 py-4 rounded-2xl border-2 transition-all text-left ${
                            productType === pt.id
                              ? `border-gray-900 bg-gray-50 shadow-sm`
                              : "border-gray-100 bg-white hover:border-gray-200 hover:bg-gray-50/50"
                          }`}
                        >
                          <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${productType === pt.id ? pt.color : "bg-gray-100"}`}>
                            <pt.icon size={20} className={productType === pt.id ? "text-white" : "text-gray-400"} />
                          </div>
                          <div className="flex-1">
                            <span className={`text-sm font-bold ${productType === pt.id ? "text-gray-900" : "text-gray-500"}`}>{pt.label}</span>
                            <p className="text-[11px] text-gray-400 mt-0.5">{pt.desc}</p>
                          </div>
                          <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-all ${
                            productType === pt.id ? "border-gray-900 bg-gray-900" : "border-gray-200"
                          }`}>
                            {productType === pt.id && <Icon name="Check" size={12} className="text-white" />}
                          </div>
                        </button>
                      ))}
                    </div>
                    {isLive && (
                      <div className="bg-red-50 rounded-xl p-3.5 flex items-start gap-2">
                        <Icon name="Live" size={14} className="text-red-500 mt-0.5 flex-shrink-0" />
                        <div>
                          <p className="text-xs font-bold text-red-700">라이브커머스 상품</p>
                          <p className="text-[11px] text-red-600 mt-0.5">라이브 방송에서 판매할 수 있도록 등록됩니다.</p>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* STEP: 기본 정보 */}
                {currentStepId === "basic" && (
                  <div className="space-y-5 animate-fade-in">
                    {mode === "admin" && <><CampaignFields value={campaign} change={setCampaign}/><div className="grid gap-3 sm:grid-cols-2"><label className="text-sm">네이버 확인 최저가 (원)<input className="input-field" type="number" min="1" value={marketPrice.naverLowestPrice} onChange={e=>setMarketPrice({...marketPrice,naverLowestPrice:e.target.value})}/></label><label className="text-sm">쿠팡 확인 최저가 (원)<input className="input-field" type="number" min="1" value={marketPrice.coupangLowestPrice} onChange={e=>setMarketPrice({...marketPrice,coupangLowestPrice:e.target.value})}/></label></div></>}
                    <div>
                      <label className="text-xs font-semibold text-gray-700 mb-1.5 flex items-center gap-1.5"><Icon name="ProductName_icon" size={16} /> 상품명 <span className="text-red-500">*</span></label>
                      <input type="text" className="input-field text-sm" placeholder="상품명을 입력하세요" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
                    </div>

                    {/* 제공 방식 선택 — 브랜드/관리자 전용 */}
                    {sellerSetsPrice && (
                      <div>
                        <label className="text-xs font-semibold text-gray-700 mb-1.5 block">제공 방식 <span className="text-red-500">*</span></label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setPriceModel("SUPPLY")}
                            className={`text-left px-3 py-3 rounded-xl border-2 transition-all ${
                              priceModel === "SUPPLY" ? "border-gray-900 bg-gray-50" : "border-gray-100 bg-white hover:border-gray-200"
                            }`}
                          >
                            <span className={`text-xs font-bold ${priceModel === "SUPPLY" ? "text-gray-900" : "text-gray-500"}`}>공급가로 제공</span>
                            <p className="text-[10px] text-gray-400 mt-0.5 leading-tight">{isBrandOnly ? "판매가는 파트너가 설정" : "공급가 + 판매가 지정"}</p>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPriceModel("COMMISSION")}
                            className={`text-left px-3 py-3 rounded-xl border-2 transition-all ${
                              priceModel === "COMMISSION" ? "border-gray-900 bg-gray-50" : "border-gray-100 bg-white hover:border-gray-200"
                            }`}
                          >
                            <span className={`text-xs font-bold ${priceModel === "COMMISSION" ? "text-gray-900" : "text-gray-500"}`}>수수료로 제공</span>
                            <p className="text-[10px] text-gray-400 mt-0.5 leading-tight">판매가 + 수수료율 지정</p>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* 수수료 제공 시: 판매가(소비자 정가) + 셀러 수수료율 */}
                    {isCommissionModel && (
                      <div className="border border-brand-200 rounded-xl p-4 space-y-3.5 bg-brand-50/40">
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <label className="text-[11px] font-medium text-gray-700 mb-1 flex items-center gap-1"><Icon name="PriceTag_icon" size={14} /> 판매가 (소비자 정가) <span className="text-red-500">*</span></label>
                            <div className="relative">
                              <input type="number" min="0" className="input-field text-sm pr-8 !bg-white" placeholder="0"
                                value={commissionSalePrice} onChange={e => setCommissionSalePrice(e.target.value)} />
                              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">원</span>
                            </div>
                          </div>
                          <div>
                            <label className="text-[11px] font-medium text-gray-700 mb-1 block">셀러 수수료율</label>
                            <div className="relative">
                              <input type="number" min="0" max="100" step="0.1" className="input-field text-sm pr-8 !bg-white" placeholder="0"
                                value={sellerCommissionRate} onChange={e => setSellerCommissionRate(e.target.value)} />
                              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">%</span>
                            </div>
                          </div>
                        </div>
                        {commissionSalePrice && sellerCommissionRate && (
                          <p className="text-[10px] text-brand-600">
                            셀러 마진 예상: {Math.round((parseFloat(commissionSalePrice) || 0) * (parseFloat(sellerCommissionRate) || 0) / 100).toLocaleString()}원
                            (판매가 {Number(commissionSalePrice).toLocaleString()}원 × {sellerCommissionRate}%)
                          </p>
                        )}
                        <p className="text-[10px] text-gray-400">셀러는 지정된 판매가로만 판매하며, 마진은 수수료율로 자동 계산됩니다.</p>
                      </div>
                    )}

                    {/* 판매가 — 브랜드는 입력하지 않음(파트너가 설정). 관리자·파트너·셀러 직접 등록은 입력 */}
                    {sellerSetsPrice && (isBrandOnly || priceModel !== "SUPPLY") ? (
                      // 브랜드 공급가 제공 방식일 때만 "파트너가 설정" 안내 표시
                      isBrandOnly && priceModel === "SUPPLY" && (
                        <div>
                          <label className="text-xs font-semibold text-gray-700 mb-1.5 flex items-center gap-1.5"><Icon name="PriceTag_icon" size={16} /> 판매가</label>
                          <p className="text-sm text-gray-500 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2.5">
                            파트너가 설정
                          </p>
                        </div>
                      )
                    ) : (
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className="text-xs font-semibold text-gray-700 mb-1.5 flex items-center gap-1.5"><Icon name="PriceTag_icon" size={16} /> 판매가 <span className="text-red-500">*</span></label>
                          <div className="relative">
                            <input type="number" className="input-field text-sm pr-8" placeholder="0" value={form.basePrice} onChange={e => setForm({ ...form, basePrice: e.target.value })} />
                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">원</span>
                          </div>
                        </div>
                        <div>
                          <label className="text-xs font-semibold text-gray-700 mb-1.5 flex items-center gap-1.5"><Icon name="OriginalPrice_icon" size={16} /> 정가 <span className="text-gray-400">(선택)</span></label>
                          <div className="relative">
                            <input type="number" className="input-field text-sm pr-8" placeholder="0" value={form.comparePrice} onChange={e => setForm({ ...form, comparePrice: e.target.value })} />
                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">원</span>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* 공급가 / 파트너 마진 — 브랜드/관리자 전용 (구매자 비공개). 수수료 제공 방식에서는 숨김 */}
                    {showSupplyFields && priceModel === "SUPPLY" && (
                      <div className="border border-gray-200 rounded-xl p-4 space-y-3.5 bg-gray-50/50">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-gray-700 flex items-center gap-1.5">
                            <Icon name="Wallet" size={13} /> {isBrandOnly ? "공급가" : "공급가 · 파트너 마진"}
                          </label>
                          <span className="text-[10px] text-gray-400">권한자 전용 · 구매자 비공개</span>
                        </div>
                        <div className={isBrandOnly ? "" : "grid grid-cols-2 gap-4"}>
                          <div>
                            <label className="text-[11px] font-medium text-gray-500 mb-1 block">
                              공급가{isBrandOnly && <span className="text-red-500 ml-0.5">*</span>}
                            </label>
                            <div className="relative">
                              <input type="number" min="0" className="input-field text-sm pr-8 !bg-white" placeholder="0"
                                value={form.supplyPrice} onChange={e => setForm({ ...form, supplyPrice: e.target.value })} />
                              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">원</span>
                            </div>
                            {isBelowSupply() && (
                              <p className="text-[11px] text-red-500 mt-1">공급가가 판매가보다 커요. 이대로는 등록할 수 없어요.</p>
                            )}
                          </div>
                          {/* 파트너 마진 — 브랜드는 입력하지 않음 */}
                          {!isBrandOnly && (
                            <div>
                              <label className="text-[11px] font-medium text-gray-500 mb-1 block">
                                파트너 마진
                                {isPercentagePolicy && <span className="text-[10px] text-brand-500 ml-1">(자동계산)</span>}
                              </label>
                              <div className="relative">
                                {isPercentagePolicy ? (
                                  // 퍼센트 정책: 읽기전용, 실시간 산출값 표시
                                  <input type="number" readOnly className="input-field text-sm pr-8 !bg-gray-100 text-gray-600 cursor-not-allowed"
                                    value={computedMargin} />
                                ) : (
                                  // 직접입력(SUPPLY_BASE) 또는 정책 없음
                                  <input type="number" min="0" className="input-field text-sm pr-8 !bg-white" placeholder="0"
                                    value={form.middleAdminMargin} onChange={e => setForm({ ...form, middleAdminMargin: e.target.value })} />
                                )}
                                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">원</span>
                              </div>
                            </div>
                          )}
                        </div>
                        {isBrandOnly ? (
                          <p className="text-[10px] text-gray-400">
                            공급가만 입력하세요. 판매가와 마진은 파트너가 설정하며, 등록 후 파트너 승인 시 셀러에게 공개됩니다.
                          </p>
                        ) : isPercentagePolicy && activeMarginPolicy ? (
                          <p className="text-[10px] text-gray-500">
                            마진 정책: {MARGIN_BASE_LABEL[activeMarginPolicy.base]} × {activeMarginPolicy.rate}% (자동 산출, 수정 불가)
                          </p>
                        ) : (
                          <p className="text-[10px] text-gray-400">
                            공급가와 파트너 마진을 직접 입력하세요. 마진은 파트너 정산으로 지급됩니다.
                          </p>
                        )}
                      </div>
                    )}

                    <div>
                      <label className="text-xs font-semibold text-gray-700 mb-1.5 flex items-center gap-1.5"><Icon name="ProductCategory_icon" size={16} /> 카테고리</label>
                      <select className="input-field text-sm" value={form.categoryId} onChange={e => setForm({ ...form, categoryId: e.target.value })}>
                        <option value="">카테고리 선택</option>
                        {topCategories.map(cat => (
                          <optgroup key={cat.id} label={cat.name}>
                            <option value={cat.id}>{cat.name} (전체)</option>
                            {subCategories(cat.id).map(sub => <option key={sub.id} value={sub.id}>&nbsp;&nbsp;{sub.name}</option>)}
                          </optgroup>
                        ))}
                      </select>
                    </div>
                    {/* 브랜드 선택 — 관리자만 표시. 브랜드 계정(BRAND_ADMIN)은 본인이 브랜드이므로 숨기고 서버에서 세션 brandId를 자동 사용 */}
                    {mode === "admin" && (
                      <div>
                        <label className="text-xs font-semibold text-gray-700 mb-1.5 block">브랜드</label>
                        <select className="input-field text-sm" value={form.brandId} onChange={e => setForm({ ...form, brandId: e.target.value })}>
                          <option value="">브랜드 선택</option>{brands.map(b => <option key={b.id} value={b.id}>{b.brandName}</option>)}
                        </select>
                      </div>
                    )}
                    {/* 인플루언서 커미션 (관리자 전용 — 브랜드는 설정하지 않음) */}
                    {mode === "admin" && (
                      <div>
                        <label className="text-xs font-semibold text-gray-700 mb-1.5 block flex items-center gap-1">
                          <Icon name="Wallet" size={12} /> 인플루언서 커미션 (%)
                        </label>
                        <div className="relative">
                          <input type="number" className="input-field text-sm pr-8" placeholder="10" value={commissionRate} onChange={e => setCommissionRate(e.target.value)} min="0" max="100" step="0.1" />
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">%</span>
                        </div>
                        <p className="text-[10px] text-gray-400 mt-1">라이브 셀러가 이 상품을 판매할 때 적용되는 커미션 비율입니다</p>
                      </div>
                    )}
                    <div>
                      <label className="text-xs font-semibold text-gray-700 mb-1.5 flex items-center gap-1.5"><Icon name="ShortDescription_icon" size={16} /> 간단 설명</label>
                      <textarea className="input-field h-20 resize-none text-sm" placeholder="상품에 대한 간단한 설명을 입력하세요" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-gray-700 mb-2 flex items-center gap-1.5"><Icon name="ProductTag_icon" size={16} /> 배지</label>
                      <div className="flex flex-wrap gap-2">
                        {[{ v: "FREE_SHIPPING", l: "무료배송", c: "bg-blue-50 text-blue-600 border-blue-200", icon: "BadgeFreeShipping_icon" }, { v: "NEW", l: "신상품", c: "bg-emerald-50 text-emerald-600 border-emerald-200", icon: "BadgeNew_icon" },
                          { v: "BEST", l: "베스트", c: "bg-orange-50 text-orange-600 border-orange-200", icon: "BadgeBest_icon" }, { v: "HOT_DEAL", l: "특가", c: "bg-red-50 text-red-600 border-red-200", icon: "BadgeSale_icon" },
                          { v: "LIMITED", l: "한정판", c: "bg-purple-50 text-purple-600 border-purple-200", icon: "BadgeLimited_icon" }, { v: "HANDMADE", l: "핸드메이드", c: "bg-brand-50 text-brand-700 border-brand-200", icon: "BadgeRecommend_icon" },
                        ].map(b => (
                          <button key={b.v} type="button" onClick={() => setBadges(p => p.includes(b.v) ? p.filter(x => x !== b.v) : [...p, b.v])}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-all ${badges.includes(b.v) ? b.c + " border-current shadow-sm" : "bg-gray-50 text-gray-400 border-gray-200 hover:bg-gray-100"}`}>
                            <Icon name={b.icon} size={12} />
                            {badges.includes(b.v) && <Icon name="Check" size={12} className="mr-0.5 align-[-2px]" />}{b.l}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* 배송 설정 */}
                    <div className="border border-gray-200 rounded-xl p-4 space-y-3.5">
                      <label className="text-xs font-semibold text-gray-700 flex items-center gap-1.5">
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
                            <div className="relative">
                              <input type="number" min="0" className="input-field text-sm pr-8" placeholder="0"
                                value={shipping.fee} onChange={e => setShipping(s => ({ ...s, fee: e.target.value }))} />
                              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">원</span>
                            </div>
                          </div>
                          <div>
                            <label className="text-[11px] font-medium text-gray-500 mb-1 block">무료배송 기준금액 <span className="text-gray-300">(선택)</span></label>
                            <div className="relative">
                              <input type="number" min="0" className="input-field text-sm pr-8" placeholder="예: 50000"
                                value={shipping.freeThreshold} onChange={e => setShipping(s => ({ ...s, freeThreshold: e.target.value }))} />
                              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">원</span>
                            </div>
                          </div>
                        </div>
                      )}

                      <div>
                        <label className="text-[11px] font-medium text-gray-500 mb-1 block">도서산간 추가배송비 <span className="text-gray-300">(선택)</span></label>
                        <div className="relative max-w-[50%]">
                          <input type="number" min="0" className="input-field text-sm pr-8" placeholder="예: 3000"
                            value={shipping.remoteFee} onChange={e => setShipping(s => ({ ...s, remoteFee: e.target.value }))} />
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">원</span>
                        </div>
                      </div>

                      {!shipping.freeShipping && shipping.freeThreshold && (
                        <p className="text-[10px] text-gray-400">{Number(shipping.freeThreshold).toLocaleString()}원 이상 구매 시 무료배송으로 표시됩니다.</p>
                      )}
                    </div>
                  </div>
                )}

                {/* STEP: 상세 설명 */}
                {currentStepId === "detail" && (
                  <div className="space-y-5 animate-fade-in">
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <label className="text-xs font-semibold text-gray-700 flex items-center gap-1.5"><Icon name="DetailDescription_icon" size={16} /> 상세 콘텐츠 (HTML)</label>
                        <button type="button" onClick={() => setShowPreview(!showPreview)} className="text-[11px] text-brand-600 hover:text-brand-700 font-medium">
                          <Icon name="Eye" size={12} className="inline mr-0.5" />{showPreview ? "편집 모드" : "미리보기"}
                        </button>
                      </div>
                      <div className="flex items-center gap-1 mb-1 p-1.5 bg-gray-50 rounded-t-lg border border-b-0 border-gray-200">
                        {[{ t: "bold", i: <Bold size={14} />, tip: "굵게" }, { t: "italic", i: <Italic size={14} />, tip: "기울임" }, { t: "h3", i: <Heading size={14} />, tip: "소제목" }, { t: "list", i: <List size={14} />, tip: "목록" }].map(b => (
                          <button key={b.t} type="button" onClick={() => insertHtmlTag(b.t)} title={b.tip}
                            className="p-1.5 rounded-md hover:bg-gray-200 text-gray-500 hover:text-gray-700 transition-colors flex-shrink-0">{b.i}</button>
                        ))}
                        <div className="w-px h-5 bg-gray-200 mx-0.5" />
                        <input ref={detailImgRef} type="file" accept="image/*" className="hidden" onChange={handleDetailImageUpload} />
                        <button type="button" onClick={() => detailImgRef.current?.click()} title="이미지 삽입" disabled={detailImgUploading}
                          className="p-1.5 rounded-md hover:bg-gray-200 text-gray-500 hover:text-gray-700 transition-colors flex-shrink-0 flex items-center gap-1 text-[11px]">
                          {detailImgUploading ? <Loader2 size={14} className="animate-spin" /> : <Icon name="Upload" size={14} />}
                          이미지
                        </button>
                      </div>
                      {showPreview ? (
                        <div className="border border-gray-200 rounded-b-lg p-4 min-h-[200px] bg-white">
                          {form.detailContent ? <div className="prose prose-sm max-w-none text-sm" dangerouslySetInnerHTML={{ __html: sanitizeHtml(form.detailContent) }} /> : <p className="text-xs text-gray-400 text-center mt-16">미리보기 내용이 없습니다</p>}
                        </div>
                      ) : (
                        <textarea ref={detailRef} className="input-field h-48 resize-y font-mono text-xs rounded-t-none" placeholder="HTML 형식의 상세 정보를 입력하세요" value={form.detailContent} onChange={e => setForm({ ...form, detailContent: e.target.value })} />
                      )}
                    </div>
                  </div>
                )}

                {/* STEP: 이미지 / 옵션(재고) */}
                {currentStepId === "options" && (
                  <div className="space-y-5 animate-fade-in">
                    {/* 썸네일 이미지 */}
                    <div>
                      <label className="text-xs font-semibold text-gray-700 mb-1 flex items-center gap-1.5">
                        <Icon name="ProductThumbnail_icon" size={20} /> 썸네일 이미지 <span className="text-gray-400 font-normal">(대표 이미지, 1장)</span>
                      </label>
                      <p className="text-[11px] text-gray-400 mb-2">상품 목록·카드에서 보이는 대표 이미지입니다.</p>
                      <ImageUploader
                        images={form.thumbnail ? [form.thumbnail] : []}
                        onChange={(imgs) => setForm({ ...form, thumbnail: imgs[0] || "" })}
                        maxImages={1}
                      />
                    </div>

                    {/* 상세 이미지 */}
                    <div>
                      <label className="text-xs font-semibold text-gray-700 mb-1 flex items-center gap-1.5">
                        <Icon name="ProductGallery_icon" size={20} /> 상세 이미지 <span className="text-gray-400 font-normal">(갤러리, 최대 8장)</span>
                      </label>
                      <p className="text-[11px] text-gray-400 mb-2">상품 상세페이지 상단 갤러리에 표시됩니다.</p>
                      <ImageUploader
                        images={form.images}
                        onChange={(imgs) => setForm({ ...form, images: imgs })}
                        maxImages={8}
                      />
                    </div>

                    {/* 재고 (옵션 없을 때) */}
                    {form.variants.length === 0 && (
                      <div>
                        <label className="text-xs font-semibold text-gray-700 mb-1.5 block flex items-center gap-1">
                          <Icon name="Package" size={13} /> 재고 수량
                        </label>
                        <div className="relative max-w-[50%]">
                          <input
                            type="number"
                            min="0"
                            className="input-field text-sm pr-8"
                            placeholder="0"
                            value={form.stock}
                            onChange={e => setForm({ ...form, stock: e.target.value })}
                          />
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">개</span>
                        </div>
                        <p className="text-[10px] text-gray-400 mt-1">옵션을 추가하면 옵션별 재고로 관리됩니다.</p>
                      </div>
                    )}

                    {/* 옵션 (다차원 그룹 or 단순) */}
                    <div>
                      <label className="text-xs font-semibold text-gray-700 flex items-center gap-1 mb-2">
                        <Icon name="ProductOption_icon" size={16} /> 상품 옵션
                        <span className="text-gray-400 font-normal ml-1">(색상, 사이즈 등)</span>
                      </label>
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

                    {/* 셀러 판매 승인 받기 (브랜드·파트너·최고관리자) */}
                    {mode !== "seller" && (
                      <ProductSellerApprovalField value={requireSellerApproval} onChange={setRequireSellerApproval} />
                    )}

                    {/* 폐쇄몰에도 올리기 — 최고관리자(K 라이브 박스는 브랜드도). 쓸 수 없는 계정이면 칸이 보이지 않음 */}
                    {(mode === "admin" || mode === "brand") && (
                      <ProductMallLinkField
                        key={showForm ? "open" : "closed"}
                        defaultListPrice={(priceModel === "COMMISSION" ? commissionSalePrice : form.basePrice) || form.supplyPrice || ""}
                        defaultSupplyPrice={form.supplyPrice || ""}
                        defaultShippingFee={shipping.freeShipping ? "0" : (shipping.fee || "0")}
                        isBrand={mode === "brand"}
                        onChange={setMallLink}
                      />
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="flex-shrink-0 px-4 sm:px-6 py-4 border-t border-gray-100">
              <div className="flex gap-2">
                {currentStep > 0 && (
                  <Button variant="secondary" size="lg" onClick={() => setCurrentStep(s => s - 1)} className="flex-1">
                    ← 이전
                  </Button>
                )}
                {currentStep < steps.length - 1 ? (
                  <Button size="lg" onClick={handleNext} className="flex-1">
                    다음 →
                  </Button>
                ) : (
                  <Button size="lg" onClick={handleSubmit} loading={loading} className="flex-1">
                    {loading ? "등록 중..." : "상품 등록"}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
    
      )}
    </>
  );
}
