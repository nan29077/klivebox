"use client";

import { roomFetch } from "@/lib/live/roomClient";
import { Icon } from '@/components/shared/Icon';
import { useState } from "react";
import { useRouter } from "next/navigation";
import {Hash, Loader2, Save} from 'lucide-react';
import { useAppDialog } from "@/components/shared/AppDialog";
import SafeImage from "@/components/shared/SafeImage";
import { DEFAULT_PRODUCT_IMAGE } from "@/lib/defaults";

interface ProductRow {
  id: string; // SellerShopProduct id
  name: string;
  thumbnail: string | null;
  shopNumber: number | null;
}

interface Props {
  initialDirectExpose: boolean;
  initialNumbering: boolean;
  products: ProductRow[];
}

export default function ShopExposeManager({ initialDirectExpose, initialNumbering, products }: Props) {
  const router = useRouter();
  const { appAlert } = useAppDialog();
  const [directExpose, setDirectExpose] = useState(initialDirectExpose);
  const [numbering, setNumbering] = useState(initialNumbering);
  const [savingToggle, setSavingToggle] = useState<string | null>(null);
  const [numbers, setNumbers] = useState<Record<string, string>>(
    Object.fromEntries(products.map((p) => [p.id, p.shopNumber != null ? String(p.shopNumber) : ""])),
  );
  const [numSaving, setNumSaving] = useState(false);
  const [numSaved, setNumSaved] = useState(false);

  // 중복 번호 검출 (입력값 기준)
  const counts: Record<string, number> = {};
  for (const v of Object.values(numbers)) {
    const t = v.trim();
    if (t) counts[t] = (counts[t] || 0) + 1;
  }
  const dupValues = Object.entries(counts).filter(([, c]) => c > 1).map(([v]) => v);
  const hasDup = dupValues.length > 0;

  // 실패 시 revert() 로 화면 상태를 이전 값으로 되돌리고 안내한다.
  const saveToggle = async (patch: { shopDirectExpose?: boolean; shopNumbering?: boolean }, key: string, revert: () => void) => {
    setSavingToggle(key);
    try {
      const res = await roomFetch("/api/seller/shop-expose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "설정을 저장하지 못했습니다. 잠시 후 다시 시도해주세요.");
      }
      router.refresh();
    } catch (e: any) {
      revert();
      appAlert({ type: "error", message: e?.message || "설정을 저장하지 못했습니다. 잠시 후 다시 시도해주세요." });
    } finally {
      setSavingToggle(null);
    }
  };

  const toggleDirect = () => {
    const prevDirect = directExpose;
    const prevNumbering = numbering;
    const next = !directExpose;
    setDirectExpose(next);
    if (!next) setNumbering(false);
    saveToggle({ shopDirectExpose: next, ...(next ? {} : { shopNumbering: false }) }, "direct", () => {
      setDirectExpose(prevDirect);
      setNumbering(prevNumbering);
    });
  };
  const toggleNumbering = () => {
    const prevNumbering = numbering;
    const next = !numbering;
    setNumbering(next);
    saveToggle({ shopNumbering: next }, "num", () => setNumbering(prevNumbering));
  };

  const saveNumbers = async () => {
    if (hasDup) return;
    setNumSaving(true);
    setNumSaved(false);
    try {
      const payload = {
        numbers: products.map((p) => ({ id: p.id, shopNumber: numbers[p.id]?.trim() ? Number(numbers[p.id]) : null })),
      };
      const res = await roomFetch("/api/seller/shop-expose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) { setNumSaved(true); router.refresh(); }
      else {
        const data = await res.json().catch(() => ({}));
        appAlert({ type: "error", message: data.error || "번호를 저장하지 못했습니다. 잠시 후 다시 시도해주세요." });
      }
    } catch {
      appAlert({ type: "error", message: "번호를 저장하지 못했습니다. 잠시 후 다시 시도해주세요." });
    } finally {
      setNumSaving(false);
    }
  };

  return (
    <div className="bg-white rounded-xl border border-gray-100 p-4 mb-5">
      {/* 샵에 바로 노출하기 */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-brand-50 flex items-center justify-center flex-shrink-0">
            <Icon name="Store" size={17} className="text-brand-600" />
          </div>
          <div>
            <p className="text-sm font-bold text-gray-900">셀러샵에 진열하기</p>
            <p className="text-[11px] text-gray-500 mt-0.5 leading-relaxed">
              켜면 등록·신청한 판매중 상품이 라이브 없이도 셀러샵 &lsquo;상품&rsquo; 탭에 보여요.<br />
              끄면 라이브 방송에 연결한 상품만 셀러샵에 보여요.<br />
              대상: 맨 위 [내 상품 등록]·상품 신청으로 올린 상품. 간편 상품(마이샵 진열용)은 아래 &lsquo;간편 상품&rsquo; 탭에서 따로 정해요.
            </p>
          </div>
        </div>
        <Toggle on={directExpose} loading={savingToggle === "direct"} onClick={toggleDirect} label="셀러샵에 진열하기" />
      </div>

      {/* 상품 번호 매기기 (바로 노출 ON일 때만) */}
      {directExpose && (
        <div className="mt-4 pt-4 border-t border-gray-50">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-brand-50 flex items-center justify-center flex-shrink-0">
                <Hash size={17} className="text-brand-600" />
              </div>
              <div>
                <p className="text-sm font-bold text-gray-900">상품 번호 매기기</p>
                <p className="text-[11px] text-gray-500 mt-0.5 leading-relaxed">
                  ON: 판매중 상품에 번호를 매겨 라이브 셀러샵에 번호와 함께 노출합니다. (중복 번호 불가)
                </p>
              </div>
            </div>
            <Toggle on={numbering} loading={savingToggle === "num"} onClick={toggleNumbering} label="상품 번호 매기기" />
          </div>

          {/* 번호 입력 */}
          {numbering && (
            <div className="mt-3">
              {hasDup && (
                <div className="flex items-center gap-1.5 text-[11px] text-red-600 bg-red-50 rounded-lg px-3 py-2 mb-2">
                  <Icon name="Warning" size={13} /> 중복된 번호({dupValues.join(", ")})가 있습니다. 번호를 다르게 입력하세요.
                </div>
              )}
              <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                {products.length === 0 ? (
                  <p className="text-[11px] text-gray-400 text-center py-3">판매중인 상품이 없습니다.</p>
                ) : products.map((p) => {
                  const v = numbers[p.id] ?? "";
                  const isDup = v.trim() !== "" && counts[v.trim()] > 1;
                  return (
                    <div key={p.id} className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-lg overflow-hidden bg-gray-100 flex-shrink-0">
                        <SafeImage src={p.thumbnail} placeholder={DEFAULT_PRODUCT_IMAGE} alt={p.name} width={36} height={36} fallbackText={p.name.charAt(0)} />
                      </div>
                      <p className="flex-1 min-w-0 text-[12px] text-gray-700 truncate">{p.name}</p>
                      <input
                        type="number"
                        min={1}
                        inputMode="numeric"
                        value={v}
                        onChange={(e) => { setNumSaved(false); setNumbers((prev) => ({ ...prev, [p.id]: e.target.value })); }}
                        placeholder="번호"
                        className={`w-16 text-center text-sm rounded-lg border px-2 py-1.5 focus:outline-none focus:ring-2 ${isDup ? "border-red-300 ring-red-100 bg-red-50" : "border-gray-200 focus:ring-brand-200"}`}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center gap-2 mt-3">
                <button
                  onClick={saveNumbers}
                  disabled={numSaving || hasDup}
                  className="inline-flex items-center gap-1.5 text-[12px] font-bold text-white bg-brand-600 hover:bg-brand-700 px-4 py-2 rounded-lg disabled:opacity-40"
                >
                  {numSaving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} 번호 저장
                </button>
                {numSaved && <span className="inline-flex items-center gap-1 text-xs text-emerald-600"><Icon name="Check" size={13} /> 저장됨</span>}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Toggle({ on, loading, onClick, label }: { on: boolean; loading: boolean; onClick: () => void; label?: string }) {
  if (loading) return <Loader2 size={18} className="animate-spin text-gray-400 flex-shrink-0" />;
  return (
    <button
      type="button"
      onClick={onClick}
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={`relative w-11 h-6 rounded-full transition-colors flex-shrink-0 ${on ? "bg-brand-500" : "bg-gray-300"}`}
    >
      <span
        className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform"
        style={{ transform: on ? "translateX(20px)" : "translateX(0)" }}
      />
    </button>
  );
}
