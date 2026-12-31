"use client";

import { Icon } from "@/components/shared/Icon";
import { useEffect, useMemo, useState } from "react";
import { formatPrice } from "@/lib/utils";
import { TAX_TYPE_LABELS, TAX_TYPE_TOOLTIPS } from "@/lib/taxAdmin";

interface SellerRow {
  id: string;
  shopName: string;
  email: string;
  businessRegistrationNo: string;
  taxType: string;
  taxInvoiceEmail: string;
  totalSales: number;
  commissionRate: number;
  annualConfirmedAmount: number;
  isAlert: boolean;
}

const TAX_TYPES = ["GENERAL", "SIMPLIFIED", "EXEMPT", "INDIVIDUAL"];

export default function SellerTaxTypesTab() {
  const [rows, setRows] = useState<SellerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [migrated, setMigrated] = useState(true);
  const [filter, setFilter] = useState("ALL");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Record<string, Partial<SellerRow>>>({});
  const [saving, setSaving] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    fetch("/api/admin/tax/sellers")
      .then((r) => r.json())
      .then((d) => {
        setRows(d.sellers || []);
        setMigrated(d.migrated !== false);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = useMemo(() => {
    return rows.filter((r) => {
      if (filter !== "ALL" && r.taxType !== filter) return false;
      if (q && !r.shopName.includes(q) && !r.businessRegistrationNo.includes(q)) return false;
      return true;
    });
  }, [rows, filter, q]);

  const save = async (sellerId: string) => {
    const patch = editing[sellerId];
    if (!patch) return;
    setSaving(sellerId);
    try {
      const res = await fetch("/api/admin/tax/sellers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sellerId, ...patch }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setEditing((e) => {
        const next = { ...e };
        delete next[sellerId];
        return next;
      });
      load();
    } catch (e: any) {
      alert(e.message || "저장 실패");
    } finally {
      setSaving(null);
    }
  };

  const sendNotice = async (sellerId: string) => {
    if (!confirm("사업자등록 안내 메일 발송 이력을 기록할까요? (실제 발송은 모의 처리됩니다)")) return;
    const res = await fetch("/api/admin/tax/non-business", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sellerId }),
    });
    const data = await res.json();
    alert(data.message || data.error);
  };

  return (
    <div>
      {!migrated && (
        <div className="mb-4 rounded-lg bg-brand-50 border border-brand-200 text-brand-800 text-xs px-3 py-2">
          DB 스키마 마이그레이션이 아직 적용되지 않아 과세유형은 임시로 "비사업자"로만 표시됩니다. `npx prisma migrate dev`(또는 검토 후 db push) 실행이 필요합니다.
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-2 mb-4">
        <div className="flex gap-1.5 flex-wrap">
          {["ALL", ...TAX_TYPES].map((t) => (
            <button
              key={t}
              onClick={() => setFilter(t)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-full border transition-colors ${
                filter === t ? "bg-brand-600 text-white border-brand-600 tone-on" : "bg-white text-gray-600 border-gray-200"
              }`}
            >
              {t === "ALL" ? "전체" : TAX_TYPE_LABELS[t]}
            </button>
          ))}
        </div>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="셀러명·사업자번호 검색"
          className="ml-auto px-3 py-1.5 text-xs border border-gray-200 rounded-lg w-full sm:w-56"
        />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
        {TAX_TYPES.map((t) => (
          <div key={t} className="bg-white rounded-lg border border-gray-100 p-2.5">
            <p className="text-[11px] font-bold text-gray-900">{TAX_TYPE_LABELS[t]}</p>
            <p className="text-[10px] text-gray-500 leading-snug mt-0.5">{TAX_TYPE_TOOLTIPS[t]}</p>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-xl border border-gray-100 overflow-x-auto">
        <table className="[&_th]:whitespace-nowrap w-full text-[13px]">
          <thead>
            <tr className="border-b border-gray-100 text-gray-500 text-xs">
              <th className="text-left px-3 py-2.5 font-medium">셀러명</th>
              <th className="text-left px-3 py-2.5 font-medium">사업자번호</th>
              <th className="text-left px-3 py-2.5 font-medium">과세유형</th>
              <th className="text-left px-3 py-2.5 font-medium">세금계산서 이메일</th>
              <th className="text-right px-3 py-2.5 font-medium">수수료율</th>
              <th className="text-right px-3 py-2.5 font-medium">누적판매액</th>
              <th className="text-center px-3 py-2.5 font-medium">경보</th>
              <th className="text-center px-3 py-2.5 font-medium">관리</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={8} className="text-center py-8 text-gray-400">
                  불러오는 중…
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="text-center py-8 text-gray-400">
                  대상 셀러가 없습니다.
                </td>
              </tr>
            ) : (
              filtered.map((r) => {
                const patch = editing[r.id] || {};
                const dirty = Object.keys(patch).length > 0;
                const currentType = (patch.taxType ?? r.taxType) as string;
                const isIndividual = currentType === "INDIVIDUAL";
                return (
                  <tr key={r.id} className={`border-b border-gray-50 last:border-0 ${isIndividual ? "bg-red-50/40" : ""}`}>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <p className="font-medium text-gray-900">{r.shopName}</p>
                        {isIndividual && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-red-100 text-red-600">미설정</span>
                        )}
                      </div>
                      <p className="text-[11px] text-gray-400">{r.email}</p>
                    </td>
                    <td className="px-3 py-2.5">
                      <input
                        defaultValue={r.businessRegistrationNo}
                        onChange={(e) => setEditing((s) => ({ ...s, [r.id]: { ...s[r.id], businessRegistrationNo: e.target.value } }))}
                        placeholder="000-00-00000"
                        className="w-32 px-2 py-1 text-xs border border-gray-200 rounded-md"
                      />
                    </td>
                    <td className="px-3 py-2.5">
                      <select
                        defaultValue={r.taxType}
                        onChange={(e) => setEditing((s) => ({ ...s, [r.id]: { ...s[r.id], taxType: e.target.value } }))}
                        className={`px-2 py-1 text-xs border rounded-md ${isIndividual ? "border-red-300 bg-red-50 text-red-700 font-semibold" : "border-gray-200"}`}
                      >
                        {TAX_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {TAX_TYPE_LABELS[t]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2.5">
                      <input
                        defaultValue={r.taxInvoiceEmail}
                        onChange={(e) => setEditing((s) => ({ ...s, [r.id]: { ...s[r.id], taxInvoiceEmail: e.target.value } }))}
                        placeholder="tax@example.com"
                        className="w-40 px-2 py-1 text-xs border border-gray-200 rounded-md"
                      />
                    </td>
                    <td className="px-3 py-2.5 text-right text-gray-700">{r.commissionRate}%</td>
                    <td className="px-3 py-2.5 text-right text-gray-700">{formatPrice(r.totalSales)}</td>
                    <td className="px-3 py-2.5 text-center">
                      {r.isAlert ? (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700"><Icon name="Warning" size={11} className="mr-1 align-text-bottom" />초과</span>
                      ) : (
                        <span className="text-[11px] text-gray-300">-</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          onClick={() => save(r.id)}
                          disabled={!dirty || saving === r.id}
                          className={`text-[11px] font-semibold px-2.5 py-1 rounded-md ${
                            dirty ? "bg-brand-600 text-white tone-on" : "bg-gray-100 text-gray-400"
                          }`}
                        >
                          {saving === r.id ? "저장중" : "저장"}
                        </button>
                        {r.taxType === "INDIVIDUAL" && (
                          <button onClick={() => sendNotice(r.id)} className="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-white border border-gray-200 text-gray-600">
                            안내발송
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
