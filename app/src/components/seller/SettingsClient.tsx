"use client";
import { CREW_LABEL } from "@/lib/accountLabels";

import { Icon } from '@/components/shared/Icon';
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {Store, Save, Briefcase, Phone, FileText, Share2, Lock, Bell, CreditCard, Eye, EyeOff} from 'lucide-react';
import { PAY_METHOD_DEFS, DEFAULT_PAY_METHODS, type PayMethod } from "@/lib/payMethods";
import { PageHeader } from "@/components/ui/PageHeader";
import { Tabs } from "@/components/ui/Tabs";
import { Switch } from "@/components/ui/Switch";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ErrorState, LoadingState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { getApprovalStatus } from "@/lib/statusLabels";
import SafeImage from "@/components/shared/SafeImage";
import { resolveSellerAvatar, preferredProfileImage } from "@/lib/defaults";

type Section = "seller" | "business" | "contact" | "settlement" | "payment" | "sns" | "password" | "notifications";

export default function SettingsClient() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // 처음 불러오기 실패 — 빈 폼으로 저장하면 기존 정보가 지워질 수 있어 폼 대신 오류 화면을 보여준다
  const [loadError, setLoadError] = useState("");
  const toast = useToast();
  const [activeSection, setActiveSection] = useState<Section>("seller");

  const [form, setForm] = useState({
    shopName: "",
    shopDescription: "",
    shopLogo: "",
    shopBanner: "",
    businessRegistrationNo: "",
    representativeName: "",
    businessAddress: "",
    businessType: "non_business",
    businessCategory: "",
    telecomSalesLicenseNo: "",
    csHours: "",
    instagramUrl: "",
    youtubeUrl: "",
    tiktokUrl: "",
    facebookUrl: "",
    twitterUrl: "",
    userName: "",
    userPhone: "",
    bankName: "",
    bankAccount: "",
    bankHolder: "",
  });

  const [isApproved, setIsApproved] = useState(false);
  const [userEmail, setUserEmail] = useState("");
  const [profileAvatar, setProfileAvatar] = useState<string | null>(null);

  // 비밀번호 변경
  const [pwForm, setPwForm] = useState({ current: "", next: "", confirm: "" });
  const [showPw, setShowPw] = useState({ current: false, next: false, confirm: false });
  const [pwSaving, setPwSaving] = useState(false);

  // 알림 설정 — 아직 서버 저장 기능이 없어 "준비 중"으로만 표시 (토글/저장 비활성)
  const notifications = { order: true, inquiry: true, settlement: true, marketing: false };

  // 필수 입력 누락 표시 (샵 이름)
  const [shopNameError, setShopNameError] = useState(false);

  // 구매자 결제창에 노출할 결제수단
  const [payMethods, setPayMethods] = useState<PayMethod[]>(DEFAULT_PAY_METHODS);
  const [paySaving, setPaySaving] = useState(false);
  const [foreignReady, setForeignReady] = useState(false);
  const [payMsg, setPayMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const res = await fetch("/api/seller/settings");
        if (!res.ok) {
          setLoadError("셀러 정보를 불러올 수 없습니다.");
          setLoading(false);
          return;
        }
        const data = await res.json();
        const s = data.seller;
        setProfileAvatar(resolveSellerAvatar(s.user?.id || s.user?.email || "", preferredProfileImage(null, s.user?.avatar, s.user?.image)));
        setForm({
          shopName: s.shopName || "",
          shopDescription: s.shopDescription || "",
          shopLogo: s.shopLogo || "",
          shopBanner: s.shopBanner || "",
          businessRegistrationNo: s.businessRegistrationNo || "",
          representativeName: s.representativeName || "",
          businessAddress: s.businessAddress || "",
          businessType: s.businessType || "non_business",
          businessCategory: s.businessCategory || "",
          telecomSalesLicenseNo: s.telecomSalesLicenseNo || "",
          csHours: s.csHours || "",
          instagramUrl: s.instagramUrl || "",
          youtubeUrl: s.youtubeUrl || "",
          tiktokUrl: s.tiktokUrl || "",
          facebookUrl: s.facebookUrl || "",
          twitterUrl: s.twitterUrl || "",
          userName: s.user?.name || "",
          userPhone: s.user?.phone || "",
          bankName: s.user?.bankName || "",
          bankAccount: s.user?.bankAccount || "",
          bankHolder: s.user?.bankHolder || "",
        });
        setIsApproved(s.isApproved);
        setUserEmail(s.user?.email || "");
      } catch {
        setLoadError("셀러 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.");
      }
      setLoading(false);
    };
    fetchData();
    fetch("/api/seller/payment-methods")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.enabledPayMethods)) setPayMethods(d.enabledPayMethods);
        setForeignReady(d?.foreignReady === true);
      })
      .catch(() => {});
  }, []);

  const handleSave = async () => {
    if (!form.shopName) {
      // 다른 섹션에서 저장해도 누락된 입력이 보이도록 해당 섹션으로 이동
      setActiveSection("seller");
      setShopNameError(true);
      toast.error("샵 이름을 입력해 주세요.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/seller/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (res.ok) {
        toast.success("저장되었습니다");
        // 사이드바 셀러명 즉시 반영 (서버 컴포넌트 재렌더)
        router.refresh();
      } else {
        const data = await res.json().catch(() => ({}));
        if (data.error === "셀러명은 필수입니다") {
          setActiveSection("seller");
          setShopNameError(true);
        }
        toast.error(data.error === "셀러명은 필수입니다" ? "샵 이름을 입력해 주세요." : data.error || "저장하지 못했어요.");
      }
    } catch {
      toast.error("저장 중 오류가 발생했어요. 잠시 후 다시 시도해 주세요.");
    }
    setSaving(false);
  };

  const handlePasswordSave = async () => {
    if (!pwForm.current || !pwForm.next || !pwForm.confirm) {
      toast.error("비밀번호 칸을 모두 입력해 주세요.");
      return;
    }
    if (pwForm.next !== pwForm.confirm) {
      toast.error("새 비밀번호가 일치하지 않습니다.");
      return;
    }
    if (pwForm.next.length < 6) {
      toast.error("새 비밀번호는 6자 이상이어야 합니다.");
      return;
    }
    setPwSaving(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: pwForm.current, newPassword: pwForm.next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "비밀번호를 변경하지 못했어요.");
      toast.success("비밀번호가 변경되었습니다");
      setPwForm({ current: "", next: "", confirm: "" });
    } catch (e: any) {
      toast.error(e?.message || "비밀번호를 변경하지 못했어요.");
    }
    setPwSaving(false);
  };

  const togglePayMethod = (m: PayMethod) => {
    setPayMethods((prev) => (prev.includes(m) ? prev.filter((v) => v !== m) : [...prev, m]));
  };

  const handlePaySave = async () => {
    if (payMethods.length === 0) {
      toast.error("결제수단을 하나 이상 켜 주세요.");
      return;
    }
    setPaySaving(true);
    try {
      const res = await fetch("/api/seller/payment-methods", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabledPayMethods: payMethods }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "저장하지 못했어요.");
      setPayMethods(data.enabledPayMethods);
      toast.success("저장되었습니다");
    } catch (e: any) {
      toast.error(e?.message || "저장하지 못했어요.");
    }
    setPaySaving(false);
  };

  if (loading) {
    return <LoadingState className="min-h-[50vh]" label="셀러 정보를 불러오는 중..." />;
  }
  if (loadError) {
    return (
      <div className="animate-fade-in">
        <PageHeader title="설정" />
        <ErrorState message={loadError} onRetry={() => window.location.reload()} />
      </div>
    );
  }

  const sections: { key: Section; label: string; icon: typeof Store; comingSoon?: boolean }[] = [
    { key: "seller" as const, label: "셀러 정보", icon: Store },
    { key: "business" as const, label: "사업자 정보", icon: Briefcase },
    { key: "contact" as const, label: "담당자 연락처", icon: Phone },
    { key: "settlement" as const, label: "정산 계좌", icon: FileText },
    { key: "payment" as const, label: "결제수단", icon: CreditCard },
    { key: "sns" as const, label: "SNS 계정", icon: Share2 },
    { key: "password" as const, label: "비밀번호", icon: Lock },
    // 알림 설정 탭은 저장 기능이 없어 숨김(2026-10-29 대표 결정). 실제 동작하는 알림톡 스위치는 주문 관리 화면 상단에 있다.
    // { key: "notifications" as const, label: "알림 설정", icon: Bell, comingSoon: true },
  ];

  const snsFields: { key: keyof typeof form; label: string; placeholder: string }[] = [
    { key: "instagramUrl", label: "인스타그램", placeholder: "https://instagram.com/아이디" },
    { key: "youtubeUrl", label: "유튜브", placeholder: "https://youtube.com/@채널" },
    { key: "tiktokUrl", label: "틱톡", placeholder: "https://tiktok.com/@아이디" },
    { key: "facebookUrl", label: "페이스북", placeholder: "https://facebook.com/페이지" },
    { key: "twitterUrl", label: "X (트위터)", placeholder: "https://x.com/아이디" },
  ];

  const notiList = [
    { key: "order" as const, label: "주문 알림", desc: "새 주문 및 주문 상태 변경" },
    { key: "inquiry" as const, label: "문의 알림", desc: `${CREW_LABEL}/구매자 문의 수신` },
    { key: "settlement" as const, label: "정산 알림", desc: "정산 처리 및 지급 완료" },
    { key: "marketing" as const, label: "마케팅 알림", desc: "이벤트, 프로모션 소식" },
  ];

  const showBottomSave = ["seller", "business", "contact", "settlement", "sns"].includes(activeSection);

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="설정"
        description="셀러 정보를 관리하고 수정합니다"
        titleAddon={<StatusBadge {...getApprovalStatus(isApproved)} />}
      />

      {/* 섹션 탭 — 공용 밑줄형 Tabs */}
      <Tabs
        className="mb-5"
        ariaLabel="설정 항목"
        value={activeSection}
        onChange={setActiveSection}
        items={sections.map((s) => ({
          key: s.key,
          label: s.label,
          icon: <s.icon size={15} />,
          badge: s.comingSoon ? <StatusBadge tone="neutral">준비 중</StatusBadge> : undefined,
        }))}
      />

      {/* Form Content */}
      <div className="bg-white rounded-xl border border-gray-100 p-5">
        {activeSection === "seller" && (
          <div className="space-y-5">
            <div className="text-sm font-semibold text-gray-900 mb-1 flex items-center gap-2">
              <Icon name="Store" size={16} className="text-brand-500" /> 셀러 기본 정보
            </div>

            {/* Shop Name */}
            <div className="flex items-center gap-4 rounded-xl bg-blue-50/50 p-4">
              <SafeImage src={form.shopLogo || profileAvatar} alt="셀러 프로필" width={64} height={64} className="h-16 w-16 rounded-full object-cover"/>
              <div><p className="text-sm font-medium text-gray-800">나의 셀러 프로필</p><p className="mt-1 text-xs leading-relaxed text-gray-500">가입 시 배정된 캐릭터가 유지됩니다.<br/>직접 등록한 프로필 사진이나 샵 로고를 우선 표시합니다.</p></div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">샵 이름 <span className="text-red-500">*</span></label>
              <input type="text" className={`input-field text-sm ${shopNameError ? "border-red-400 focus:border-red-500" : ""}`} value={form.shopName}
                aria-invalid={shopNameError || undefined}
                onChange={e => { setForm({ ...form, shopName: e.target.value }); if (e.target.value) setShopNameError(false); }} placeholder="샵 이름" />
              {shopNameError && <p className="text-[11px] text-red-500 mt-1">샵 이름을 입력해주세요</p>}
            </div>

            {/* Description */}
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">샵 소개</label>
              <textarea className="input-field h-28 resize-none text-sm" value={form.shopDescription} maxLength={500}
                onChange={e => setForm({ ...form, shopDescription: e.target.value })} placeholder="샵을 소개해주세요..." />
              <p className="text-[11px] text-gray-400 mt-1">{form.shopDescription.length}/500자</p>
            </div>
            <p className="text-[11px] text-gray-400">샵 이름·소개는 샵 관리 &gt; 기본 정보에서도 수정할 수 있습니다.</p>
          </div>
        )}

        {activeSection === "business" && (
          <div className="space-y-5">
            <div className="text-sm font-semibold text-gray-900 mb-1 flex items-center gap-2">
              <Briefcase size={16} className="text-brand-500" /> 사업자 정보
            </div>
            <div className="bg-blue-50 rounded-xl p-3">
              <p className="text-[11px] text-blue-700 flex items-center gap-1.5">
                <Icon name="Certified" size={12} /> 사업자 정보는 정산 및 세금계산서 발행에 사용됩니다
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">사업자 유형</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className={`p-3 rounded-xl border text-left transition-all ${
                    form.businessType === "non_business"
                      ? "border-brand-500 bg-brand-50"
                      : "border-gray-200 hover:border-gray-300"
                  }`}
                  onClick={() => setForm({ ...form, businessType: "non_business" })}
                >
                  <p className="text-sm font-medium">개인 (비사업자)</p>
                  <p className="text-[10px] text-gray-400 mt-0.5">사업자등록 없이 판매</p>
                </button>
                <button
                  type="button"
                  className={`p-3 rounded-xl border text-left transition-all ${
                    form.businessType === "business"
                      ? "border-brand-500 bg-brand-50"
                      : "border-gray-200 hover:border-gray-300"
                  }`}
                  onClick={() => setForm({ ...form, businessType: "business" })}
                >
                  <p className="text-sm font-medium">사업자</p>
                  <p className="text-[10px] text-gray-400 mt-0.5">사업자등록 보유</p>
                </button>
              </div>
              <p className="text-[10.5px] text-gray-500 mt-2 leading-relaxed">
                {form.businessType === "business"
                  ? "출금 시 원천징수 없이 정산액 전액이 지급되며, 아래 상호·사업자등록번호 기준으로 세금계산서가 발행됩니다."
                  : "출금 시 소득세법에 따라 정산액의 3.3%(소득세 3% + 지방소득세 0.3%)가 원천징수됩니다."}
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">사업자등록번호</label>
              <input type="text" className="input-field text-sm" value={form.businessRegistrationNo}
                onChange={e => setForm({ ...form, businessRegistrationNo: e.target.value })} placeholder="000-00-00000" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">통신판매업신고번호</label>
              <input type="text" className="input-field text-sm" value={form.telecomSalesLicenseNo}
                onChange={e => setForm({ ...form, telecomSalesLicenseNo: e.target.value })} placeholder="0000-지역-0000" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">대표자명</label>
              <input type="text" className="input-field text-sm" value={form.representativeName}
                onChange={e => setForm({ ...form, representativeName: e.target.value })} placeholder="대표자 이름" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">사업장 주소</label>
              <input type="text" className="input-field text-sm" value={form.businessAddress}
                onChange={e => setForm({ ...form, businessAddress: e.target.value })} placeholder="사업장 주소" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">업태 / 업종</label>
              <input type="text" className="input-field text-sm" value={form.businessCategory}
                onChange={e => setForm({ ...form, businessCategory: e.target.value })} placeholder="예: 소매 / 화장품" />
            </div>
          </div>
        )}

        {activeSection === "contact" && (
          <div className="space-y-5">
            <div className="text-sm font-semibold text-gray-900 mb-1 flex items-center gap-2">
              <Icon name="Phone" size={16} className="text-brand-500" /> 담당자 연락처
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">담당자 이름</label>
              <input type="text" className="input-field text-sm" value={form.userName}
                onChange={e => setForm({ ...form, userName: e.target.value })} placeholder="담당자 이름" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">계정 이메일</label>
              <div className="px-3 py-2.5 bg-gray-50 rounded-xl border border-gray-200 text-sm text-gray-500">
                {userEmail}
              </div>
              <p className="text-[10px] text-gray-400 mt-1">계정 이메일은 변경할 수 없습니다</p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">고객센터 전화번호</label>
              <input type="tel" className="input-field text-sm" value={form.userPhone}
                onChange={e => setForm({ ...form, userPhone: e.target.value })} placeholder="예: 010-0000-0000 또는 070-000-0000" />
              <p className="text-[10.5px] text-gray-500 mt-1.5 leading-relaxed">
                <b className="text-gray-700">구매자에게 공개되는 번호</b>입니다. 내 셀러샵·라이브 화면 하단에 전화 버튼으로 크게 표시되어
                주문·배송·환불 문의 전화가 이 번호로 옵니다. 주문 접수 알림톡도 이 번호로 받습니다.
                비워 두면 구매자에게 전화 안내가 나가지 않습니다.
              </p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">고객센터 운영시간 <span className="text-gray-400 font-normal">(선택)</span></label>
              <input type="text" className="input-field text-sm" value={form.csHours}
                onChange={e => setForm({ ...form, csHours: e.target.value })} placeholder="예: 평일 10:00~18:00 (점심 12~13시, 주말·공휴일 휴무)" />
              <p className="text-[10px] text-gray-400 mt-1">전화 버튼 아래에 그대로 표시됩니다.</p>
            </div>
          </div>
        )}

        {activeSection === "settlement" && (
          <div className="space-y-5">
            <div className="text-sm font-semibold text-gray-900 mb-1 flex items-center gap-2">
              <Icon name="File" size={16} className="text-brand-500" /> 정산 계좌
            </div>
            <div className="bg-blue-50 rounded-xl p-3">
              <p className="text-[11px] text-blue-700">
                정산 대금을 받을 계좌입니다. 계좌 입금 주문서에 표시되어 구매자가 입금할 수 있습니다.
              </p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">은행명</label>
              <input type="text" className="input-field text-sm" value={form.bankName}
                onChange={e => setForm({ ...form, bankName: e.target.value })} placeholder="예: 국민은행" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">계좌번호</label>
              <input type="text" className="input-field text-sm" value={form.bankAccount}
                onChange={e => setForm({ ...form, bankAccount: e.target.value })} placeholder="'-' 포함 또는 숫자만" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">예금주</label>
              <input type="text" className="input-field text-sm" value={form.bankHolder}
                onChange={e => setForm({ ...form, bankHolder: e.target.value })} placeholder="예금주명" />
            </div>
          </div>
        )}

        {activeSection === "payment" && (
          <div className="space-y-5">
            <div className="text-sm font-semibold text-gray-900 mb-1 flex items-center gap-2">
              <CreditCard size={16} className="text-brand-500" /> 결제수단
            </div>
            <div className="bg-blue-50 rounded-xl p-3">
              <p className="text-[11px] text-blue-700">
                구매자 결제 화면에 노출할 결제수단을 선택하세요. 최소 1개는 켜져 있어야 합니다.
              </p>
            </div>

            <div className="space-y-2">
              {PAY_METHOD_DEFS.map((m) => {
                const usable = m.available && (!m.foreign || foreignReady);
                const on = usable && payMethods.includes(m.value);
                return (
                  <div
                    key={m.value}
                    className={`flex items-center justify-between p-3 rounded-xl border transition-colors ${
                      usable ? "border-gray-100 hover:border-gray-200" : "border-gray-100 bg-gray-50"
                    }`}
                  >
                    <div>
                      <p className={`text-[13px] font-medium flex items-center gap-1.5 ${usable ? "text-gray-800" : "text-gray-400"}`}>
                        {m.label}
                        {!usable && (
                          <StatusBadge tone="neutral">준비 중</StatusBadge>
                        )}
                      </p>
                      <p className="text-[10px] text-gray-400">{m.description}</p>
                    </div>
                    <Switch
                      checked={on}
                      onChange={() => togglePayMethod(m.value)}
                      label={`${m.label} 사용`}
                      disabled={!usable}
                      className="flex-shrink-0"
                    />
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end">
              <Button size="lg" onClick={handlePaySave} loading={paySaving} icon={<Save size={16} />}>
                {paySaving ? "저장 중..." : "저장"}
              </Button>
            </div>
          </div>
        )}

        {activeSection === "sns" && (
          <div className="space-y-5">
            <div className="text-sm font-semibold text-gray-900 mb-1 flex items-center gap-2">
              <Icon name="Share" size={16} className="text-brand-500" /> SNS 계정
            </div>
            <div className="bg-blue-50 rounded-xl p-3">
              <p className="text-[11px] text-blue-700">
                운영 중인 SNS 채널 링크를 등록하세요. 샵 페이지에 노출됩니다.
                <br />샵 관리 &gt; 기본 정보에서도 수정할 수 있습니다.
              </p>
            </div>
            {snsFields.map(f => (
              <div key={f.key}>
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">{f.label}</label>
                <input type="url" className="input-field text-sm" value={form[f.key] as string}
                  onChange={e => setForm({ ...form, [f.key]: e.target.value })} placeholder={f.placeholder} />
              </div>
            ))}
          </div>
        )}

        {activeSection === "password" && (
          <div className="space-y-5">
            <div className="text-sm font-semibold text-gray-900 mb-1 flex items-center gap-2">
              <Icon name="Lock" size={16} className="text-brand-500" /> 비밀번호 변경
            </div>

            {(["current", "next", "confirm"] as const).map((field) => {
              const labels = { current: "현재 비밀번호", next: "새 비밀번호", confirm: "새 비밀번호 확인" };
              const placeholders = { current: "현재 비밀번호 입력", next: "6자 이상 입력", confirm: "새 비밀번호 재입력" };
              return (
                <div key={field}>
                  <label className="block text-xs font-semibold text-gray-700 mb-1.5">{labels[field]}</label>
                  <div className="relative">
                    <input
                      type={showPw[field] ? "text" : "password"}
                      className="input-field text-sm pr-9"
                      value={pwForm[field]}
                      onChange={(e) => setPwForm((p) => ({ ...p, [field]: e.target.value }))}
                      placeholder={placeholders[field]}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPw((p) => ({ ...p, [field]: !p[field] }))}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                      aria-label={showPw[field] ? `${labels[field]} 숨기기` : `${labels[field]} 보기`}
                      aria-pressed={showPw[field]}
                    >
                      {showPw[field] ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>
              );
            })}

            <div className="flex justify-end">
              <Button size="lg" onClick={handlePasswordSave} loading={pwSaving} icon={<Lock size={16} />}>
                {pwSaving ? "변경 중..." : "비밀번호 변경"}
              </Button>
            </div>
          </div>
        )}

        {activeSection === "notifications" && (
          <div className="space-y-5">
            <div className="text-sm font-semibold text-gray-900 mb-1 flex items-center gap-2">
              <Icon name="Notification" size={16} className="text-brand-500" /> 알림 설정
            </div>

            <div className="bg-gray-50 rounded-xl p-3 border border-gray-100">
              <p className="text-[12px] text-gray-600 flex items-center gap-1.5">
                <Bell size={13} className="text-gray-400" /> 준비 중인 기능입니다. 지금은 알림 설정을 변경할 수 없어요.
              </p>
            </div>

            <div className="space-y-2 opacity-60" aria-disabled="true">
              {notiList.map((n) => (
                <div key={n.key} className="flex items-center justify-between p-3 rounded-xl border border-gray-100 bg-gray-50">
                  <div>
                    <p className="text-[13px] font-medium text-gray-700">{n.label}</p>
                    <p className="text-[11px] text-gray-400">{n.desc}</p>
                  </div>
                  <Switch
                    checked={notifications[n.key]}
                    onChange={() => {}}
                    label={`${n.label} (준비 중)`}
                    disabled
                    className="flex-shrink-0"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Save Button (프로필 성격 섹션에만 노출) */}
        {showBottomSave && (
          <div className="mt-6 flex justify-end">
            <Button size="lg" onClick={handleSave} loading={saving} icon={<Save size={16} />}>
              {saving ? "저장 중..." : "저장"}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
