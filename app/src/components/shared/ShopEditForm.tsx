"use client";

import { roomFetch } from "@/lib/live/roomClient";
import { Icon } from '@/components/shared/Icon';
import { useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import {Save, X} from 'lucide-react';
import { InstagramIcon, YoutubeIcon } from "@/components/shared/SnsIcons";
import ImageUploader from "@/components/shared/ImageUploader";
import ShopImagePicker from "@/components/shared/ShopImagePicker";
import Link from "next/link";
import { Button, buttonClass } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";

interface ShopData {
  slug: string;
  shopName: string;
  category: string | null;
  mood: string | null;
  shopDescription: string | null;
  instagramUrl: string | null;
  youtubeUrl: string | null;
  tiktokUrl: string | null;
  facebookUrl: string | null;
  twitterUrl: string | null;
  youtubeChannelId?: string | null;
  shopLogo?: string | null;
  shopBanner?: string | null;
  shopMargin?: string | null;
}

const CATEGORY_OPTIONS = [
  "패션", "뷰티", "라이프스타일", "홈리빙", "푸드", "디지털/가전",
  "액세서리", "키즈/베이비", "스포츠/아웃도어", "반려동물", "건강/웰빙",
  "여행", "도서/문구", "핸드메이드", "빈티지", "기타",
];

const MOOD_OPTIONS = [
  "미니멀", "캐주얼", "모던", "러블리", "내추럴", "빈티지",
  "트렌디", "클래식", "스트릿", "럭셔리", "유니크", "에스닉",
  "심플", "로맨틱", "시크", "기타",
];

export default function ShopEditForm({ initial, previewMarginOnly = false }: { initial: ShopData; previewMarginOnly?: boolean }) {
  const router = useRouter();
  const [form, setForm] = useState({
    shopName: initial.shopName || "",
    category: initial.category || "",
    mood: initial.mood || "",
    shopDescription: initial.shopDescription || "",
    instagramUrl: initial.instagramUrl || "",
    youtubeUrl: initial.youtubeUrl || "",
    tiktokUrl: initial.tiktokUrl || "",
    facebookUrl: initial.facebookUrl || "",
    twitterUrl: initial.twitterUrl || "",
    youtubeChannelId: initial.youtubeChannelId || "",
    shopLogo: initial.shopLogo || "",
    shopBanner: initial.shopBanner || "",
    shopMargin: initial.shopMargin || "",
  });
  const [saving, setSaving] = useState(false);
  const [bannerUploading, setBannerUploading] = useState(false);
  const [marginUploading, setMarginUploading] = useState(false);
  const imagesUploading = bannerUploading || marginUploading;
  const toast = useToast();

  const handleChange = useCallback((field: string, value: string) => {
    setForm(prev => ({ ...prev, [field]: value }));
  }, []);

  const handleSave = useCallback(async () => {
    if (saving || imagesUploading) return;
    if (!previewMarginOnly && !form.shopName.trim()) {
      toast.error("샵 이름을 입력해 주세요.");
      return;
    }
    setSaving(true);
    try {
      const res = await roomFetch("/api/seller/shop", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(previewMarginOnly ? { shopMargin: form.shopMargin } : form),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) throw new Error(data.error || "저장에 실패했습니다.");
      toast.success(data.preview ? "미리보기 서버에 저장했습니다." : "저장되었습니다");
      // 사이드바 샵이름 즉시 반영 (서버 컴포넌트 재렌더)
      router.refresh();
    } catch (e: any) {
      toast.error(e.message || "저장에 실패했습니다.");
    } finally {
      setSaving(false);
    }
  }, [form, imagesUploading, previewMarginOnly, router, saving, toast]);

  if (previewMarginOnly) {
    return (
      <div className="space-y-4 rounded-xl border border-gray-100 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-gray-600">PC 여백 이미지는 미리보기 서버에 저장됩니다.</p>
          <Link href={`/shop/${initial.slug}`} className={buttonClass("secondary", "sm")}>샵 바로가기</Link>
        </div>
        <ShopImagePicker kind="margin" value={form.shopMargin}
          onChange={(src) => handleChange("shopMargin", src)} onUploadingChange={setMarginUploading}
          disabled={saving || imagesUploading} />
        <div className="flex justify-end">
          <Button size="lg" onClick={handleSave} loading={saving} disabled={imagesUploading} icon={<Save size={16} />}>
            여백 이미지 저장
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      {/* 제목 줄 (페이지 제목 "샵 관리"는 상위 탭 컴포넌트에 있음). 저장 버튼은 폼 맨 아래 — 설정 화면과 같은 위치 */}
      <div className="flex items-center justify-between gap-2 mb-4">
        <h2 className="text-base font-bold text-gray-900">기본 정보</h2>
        <Link
          href={`/shop/${initial.slug}`}
          className={buttonClass("secondary", "sm")}
        >
          <Icon name="ArrowRight" size={13} strokeWidth={1.5} />
          샵 바로가기
        </Link>
      </div>

      {/* Form Fields */}
      <div className="space-y-4">
        {/* 샵 이미지 */}
        <div className="bg-white rounded-xl border border-gray-100 p-5 space-y-5">
          <h3 className="text-sm font-bold text-gray-900">샵 이미지</h3>

          {/* 샵 로고 */}
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">샵 로고 (프로필 이미지)</label>
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-xl bg-gray-100 overflow-hidden flex-shrink-0 border border-gray-200">
                {form.shopLogo ? (
                  <img src={form.shopLogo} alt="샵 로고" className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-gray-300">
                    <Icon name="Camera" size={20} />
                  </div>
                )}
              </div>
              <div className="flex-1">
                <ImageUploader
                  images={form.shopLogo ? [form.shopLogo] : []}
                  onChange={(urls) => setForm((p) => ({ ...p, shopLogo: urls[0] || "" }))}
                  maxImages={1}
                  compact
                />
                {form.shopLogo && (
                  <button
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, shopLogo: "" }))}
                    className="mt-1 text-[10px] text-gray-400 hover:text-red-500 flex items-center gap-0.5"
                  >
                    <X size={10} /> 이미지 제거
                  </button>
                )}
                <p className="text-[10px] text-gray-400 mt-1">권장: 200x200px, JPG/PNG</p>
                <p className="text-[10px] text-blue-500 mt-0.5">셀러샵 상단 헤더 및 프로필 원형 이미지로 표시됩니다.</p>
              </div>
            </div>
          </div>

          <ShopImagePicker
            kind="banner"
            value={form.shopBanner}
            onChange={(src) => handleChange("shopBanner", src)}
            onUploadingChange={setBannerUploading}
            disabled={saving || imagesUploading}
          />
          <ShopImagePicker
            kind="margin"
            value={form.shopMargin}
            onChange={(src) => handleChange("shopMargin", src)}
            onUploadingChange={setMarginUploading}
            disabled={saving || imagesUploading}
          />
        </div>

        <div className="bg-white rounded-xl border border-gray-100 p-5 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">샵 이름 <span className="text-red-500">*</span></label>
            <input
              type="text"
              className="input-field"
              value={form.shopName}
              onChange={e => handleChange("shopName", e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">샵 ID</label>
            <input type="text" className="input-field bg-gray-50 text-gray-500" defaultValue={initial.slug} readOnly />
            <p className="text-[10px] text-gray-400 mt-1">샵 주소: /shop/{initial.slug}</p>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">카테고리</label>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORY_OPTIONS.map(cat => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => handleChange("category", form.category === cat ? "" : cat)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition-all ${
                    form.category === cat
                      ? "bg-gray-900 text-white border-gray-900 tone-on"
                      : "bg-white text-gray-500 border-gray-200 hover:border-gray-300 hover:bg-gray-50"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">무드/컨셉</label>
            <div className="flex flex-wrap gap-1.5">
              {MOOD_OPTIONS.map(m => (
                <button
                  key={m}
                  type="button"
                  onClick={() => handleChange("mood", form.mood === m ? "" : m)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition-all ${
                    form.mood === m
                      ? "bg-gray-900 text-white border-gray-900 tone-on"
                      : "bg-white text-gray-500 border-gray-200 hover:border-gray-300 hover:bg-gray-50"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">샵 소개</label>
            <textarea
              className="input-field h-24 resize-none"
              value={form.shopDescription}
              onChange={e => handleChange("shopDescription", e.target.value)}
              placeholder="샵에 대한 소개를 작성해주세요"
            />
          </div>
          <p className="text-[11px] text-gray-400">샵 이름·소개·SNS 링크는 설정 &gt; 셀러 정보에서도 수정할 수 있습니다.</p>
        </div>

        {/* Social Media */}
        <div className="bg-white rounded-xl border border-gray-100 p-5 space-y-4">
          <h3 className="text-sm font-bold text-gray-900">소셜 미디어</h3>
          <div className="flex items-center gap-3">
            <InstagramIcon size={20} className="flex-shrink-0" />
            <input
              type="text" className="input-field flex-1"
              value={form.instagramUrl}
              onChange={e => handleChange("instagramUrl", e.target.value)}
              placeholder="https://instagram.com/..."
            />
          </div>
          <div className="flex items-center gap-3">
            <YoutubeIcon size={20} className="flex-shrink-0" />
            <input
              type="text" className="input-field flex-1"
              value={form.youtubeUrl}
              onChange={e => handleChange("youtubeUrl", e.target.value)}
              placeholder="https://youtube.com/..."
            />
          </div>
          <div className="flex items-start gap-3">
            <div className="w-5 h-5 flex-shrink-0 mt-2.5 flex items-center justify-center">
              <svg viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4 text-red-500">
                <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
              </svg>
            </div>
            <div className="flex-1 space-y-1">
              <input
                type="text" className="input-field w-full"
                value={(form as any).youtubeChannelId || ""}
                onChange={e => handleChange("youtubeChannelId", e.target.value)}
                placeholder="YouTube 채널 ID (예: UCxxxxxxxx 또는 @채널핸들)"
              />
              <p className="text-[11px] text-gray-400">내 유튜브 채널에서 진행 중인 라이브를 자동으로 찾을 때 사용해요. 라이브를 만들 때 이 채널이 기본으로 선택됩니다.</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <svg className="w-5 h-5 text-gray-400 flex-shrink-0" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.88-2.88 2.89 2.89 0 0 1 2.88-2.88c.28 0 .54.04.79.1v-3.5a6.37 6.37 0 0 0-.79-.05A6.34 6.34 0 0 0 3.16 15.2a6.34 6.34 0 0 0 6.33 6.34 6.34 6.34 0 0 0 6.33-6.34V8.96a8.27 8.27 0 0 0 4.77 1.52V7.03a4.84 4.84 0 0 1-1-.34Z" />
            </svg>
            <input
              type="text" className="input-field flex-1"
              value={form.tiktokUrl}
              onChange={e => handleChange("tiktokUrl", e.target.value)}
              placeholder="https://tiktok.com/@..."
            />
          </div>
          <div className="flex items-center gap-3">
            <svg className="w-5 h-5 text-gray-400 flex-shrink-0" viewBox="0 0 24 24" fill="currentColor">
              <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
            </svg>
            <input
              type="text" className="input-field flex-1"
              value={form.facebookUrl}
              onChange={e => handleChange("facebookUrl", e.target.value)}
              placeholder="https://facebook.com/..."
            />
          </div>
          <div className="flex items-center gap-3">
            <svg className="w-5 h-5 text-gray-400 flex-shrink-0" viewBox="0 0 24 24" fill="currentColor">
              <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
            </svg>
            <input
              type="text" className="input-field flex-1"
              value={form.twitterUrl}
              onChange={e => handleChange("twitterUrl", e.target.value)}
              placeholder="https://x.com/..."
            />
          </div>
        </div>
      </div>

      {/* 저장 — 하단 오른쪽 (설정 화면과 같은 위치) */}
      <div className="flex justify-end mt-4">
        <Button size="lg" onClick={handleSave} loading={saving} disabled={imagesUploading} icon={<Save size={16} strokeWidth={1.5} />}>
          {saving ? "저장 중..." : "저장"}
        </Button>
      </div>
    </>
  );
}
