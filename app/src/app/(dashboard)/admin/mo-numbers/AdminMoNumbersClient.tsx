"use client";

import { useEffect, useState } from "react";
import { Loader2, Search, Check, Wand2, MessageSquare, RotateCcw, X, ToggleLeft, ToggleRight } from "lucide-react";

interface SellerRow {
  id: string;
  sellerName: string;
  sellerEmail: string;
  shopName: string;
  slug: string;
  /** 셀러 고유번호 4자리 */
  moCode: string | null;
  /** 대표번호까지 합친 전체 번호 (1588-1234-0007) */
  moNumber: string | null;
  moEnabled: boolean;
}


/**
 * 응답을 안전하게 JSON 으로 읽는다.
 *
 * 서버가 500 을 내면 본문이 비어 있거나 HTML 이라 res.json() 이
 * "Unexpected end of JSON input" 같은 알 수 없는 오류를 던진다.
 * 사용자에게는 무엇이 잘못됐는지 알 수 있는 문구를 보여준다.
 */
async function readJson(res: Response): Promise<any> {
  const text = await res.text().catch(() => "");
  if (!text.trim()) {
    throw new Error(
      res.ok
        ? "서버가 빈 응답을 보냈습니다. 잠시 후 다시 시도해 주세요."
        : `서버 오류가 발생했습니다 (${res.status}). 개발자 도구 콘솔이나 서버 로그를 확인해 주세요.`,
    );
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(
      `서버 응답을 읽지 못했습니다 (${res.status}). 서버 로그를 확인해 주세요.`,
    );
  }
}

export default function AdminMoNumbersClient() {
  const [rows, setRows] = useState<SellerRow[]>([]);
  const [representative, setRepresentative] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // ── 기본 MT 감사 문구 편집 상태 ──
  const [defaultTemplateDraft, setDefaultTemplateDraft] = useState("");
  const [defaultTemplateIsCustom, setDefaultTemplateIsCustom] = useState(false);
  const [defaultTemplateSaving, setDefaultTemplateSaving] = useState(false);
  const [defaultTemplateLoading, setDefaultTemplateLoading] = useState(true);

  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(null), 2600);
  };

  // ── 기본 MT 감사 문구 로드 ──
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch("/api/admin/system-settings", { cache: "no-store" });
        const data = await readJson(res);
        if (!res.ok) throw new Error(data.error || "불러오지 못했습니다.");
        if (!alive) return;
        setDefaultTemplateDraft(data.mtDefaultTemplate ?? "");
        setDefaultTemplateIsCustom(!!data.isCustom);
      } catch (e: any) {
        flash(e.message);
      } finally {
        if (alive) setDefaultTemplateLoading(false);
      }
    })();
    return () => { alive = false; };
  }, []);

  const saveDefaultTemplate = async (value: string) => {
    setDefaultTemplateSaving(true);
    try {
      const res = await fetch("/api/admin/system-settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mtDefaultTemplate: value }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(data.error || "저장에 실패했습니다.");
      setDefaultTemplateDraft(data.mtDefaultTemplate ?? "");
      setDefaultTemplateIsCustom(!!data.isCustom);
      flash("기본 MT 감사 문구가 저장되었습니다.");
    } catch (e: any) {
      flash(e.message);
    } finally {
      setDefaultTemplateSaving(false);
    }
  };

  const load = async (keyword = "") => {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/mo-numbers?q=${encodeURIComponent(keyword)}`, {
        cache: "no-store",
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(data.error || "불러오지 못했습니다.");
      setRows(data.sellers || []);
      setRepresentative(data.representativeNumber ?? null);
      setDrafts(
        Object.fromEntries((data.sellers || []).map((s: SellerRow) => [s.id, s.moCode ?? ""])),
      );
    } catch (e: any) {
      flash(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const [togglingId, setTogglingId] = useState<string | null>(null);

  /** payload 를 그대로 PATCH — 직접 입력 저장과 자동 발급이 같은 경로를 쓴다 */
  const patch = async (seller: SellerRow, payload: Record<string, unknown>) => {
    setSavingId(seller.id);
    try {
      const res = await fetch("/api/admin/mo-numbers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sellerId: seller.id, ...payload }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(data.error || "저장에 실패했습니다.");
      setRows((prev) =>
        prev.map((r) =>
          r.id === seller.id
            ? { ...r, moCode: data.moCode, moNumber: data.moNumber, moEnabled: data.moEnabled ?? r.moEnabled }
            : r,
        ),
      );
      setDrafts((prev) => ({ ...prev, [seller.id]: data.moCode ?? "" }));
      setSavedId(seller.id);
      setTimeout(() => setSavedId((cur) => (cur === seller.id ? null : cur)), 2000);
    } catch (e: any) {
      flash(e.message);
    } finally {
      setSavingId(null);
    }
  };

  /** moEnabled 토글 전용 — moCode 변경 없이 활성/비활성만 바꾼다 */
  const toggleEnabled = async (seller: SellerRow) => {
    setTogglingId(seller.id);
    try {
      const res = await fetch("/api/admin/mo-numbers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sellerId: seller.id, moEnabled: !seller.moEnabled }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(data.error || "저장에 실패했습니다.");
      setRows((prev) =>
        prev.map((r) =>
          r.id === seller.id ? { ...r, moEnabled: data.moEnabled } : r,
        ),
      );
      flash(data.moEnabled ? "MO 수신 활성화" : "MO 수신 비활성화");
    } catch (e: any) {
      flash(e.message);
    } finally {
      setTogglingId(null);
    }
  };

  const assigned = rows.filter((r) => r.moCode).length;
  const repDisplay =
    representative && representative.length === 8
      ? `${representative.slice(0, 4)}-${representative.slice(4)}`
      : representative;

  return (
    <div>
      <h1 className="text-xl font-extrabold text-gray-900">평생번호 배정</h1>
      <p className="text-[13px] text-gray-500 mt-1 leading-relaxed">
        대표번호 뒤에 붙는 <b>셀러 고유번호 4자리</b>를 배정합니다. 한 번호는 한 셀러만 씁니다.
      </p>

      {/* ── 기본 MT 감사 문구 편집 ── */}
      <div className="mt-5 rounded-2xl border border-gray-200 bg-white p-5">
        <div className="flex items-center gap-2 mb-1">
          <MessageSquare size={16} strokeWidth={1.7} className="text-brand-600 shrink-0" />
          <p className="text-[13px] font-bold text-gray-800">기본 MT 감사 문구</p>
          {defaultTemplateIsCustom && (
            <span className="ml-1 px-2 py-0.5 rounded-full bg-brand-100 text-brand-700 text-[10.5px] font-bold">커스텀 적용 중</span>
          )}
        </div>
        <p className="text-[12px] text-gray-500 leading-relaxed mb-3">
          셀러가 문구를 직접 설정하지 않았을 때 발송되는 기본 문구입니다.{" "}
          <b>셀러 설정 → 이 문구 → 코드 내장 기본값</b> 순으로 우선 적용됩니다.
          빈 값으로 저장하면 코드 기본값으로 초기화됩니다.
        </p>
        {defaultTemplateLoading ? (
          <div className="flex items-center gap-2 text-gray-400 text-[12px]">
            <Loader2 size={14} className="animate-spin" /> 불러오는 중...
          </div>
        ) : (
          <>
            <textarea
              value={defaultTemplateDraft}
              onChange={(e) => setDefaultTemplateDraft(e.target.value)}
              rows={4}
              placeholder={"{{셀러명}}입니다. 문자 주셔서 감사합니다!\n아래에서 바로 주문서를 작성하실 수 있어요.\n{{주문서}}"}
              className="w-full rounded-xl border border-gray-200 p-3 text-[13px] leading-relaxed focus:outline-none focus:border-brand-400 focus:ring-1 focus:ring-brand-200"
            />
            <p className="text-[11.5px] text-gray-400 mt-1.5 leading-relaxed">
              {"{{셀러명}}"}, {"{{셀러샵}}"}, {"{{주문서}}"} 변수를 그대로 쓸 수 있습니다.
            </p>
            <div className="flex items-center gap-2 mt-3">
              <button
                onClick={() => saveDefaultTemplate(defaultTemplateDraft)}
                disabled={defaultTemplateSaving}
                className="h-10 px-5 rounded-full bg-brand-500 hover:bg-brand-600 disabled:opacity-60 text-white text-[13px] font-bold transition-colors inline-flex items-center gap-2"
              >
                {defaultTemplateSaving ? <Loader2 size={14} className="animate-spin" /> : null}
                저장
              </button>
              {defaultTemplateIsCustom && (
                <button
                  onClick={() => saveDefaultTemplate("")}
                  disabled={defaultTemplateSaving}
                  title="커스텀 문구를 삭제하고 코드 기본값으로 초기화합니다"
                  className="h-10 px-4 rounded-full border border-gray-200 bg-white hover:bg-gray-50 disabled:opacity-60 text-gray-500 text-[12.5px] font-bold transition-colors inline-flex items-center gap-1.5"
                >
                  <RotateCcw size={13} strokeWidth={1.7} /> 초기화
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {/* 대표번호 안내 */}
      <div
        className={`mt-4 rounded-2xl border p-4 ${
          repDisplay ? "border-brand-200 bg-brand-50" : "border-gray-200 bg-gray-50"
        }`}
      >
        <p className="text-[12px] font-bold text-gray-500">공통 대표번호</p>
        {repDisplay ? (
          <>
            <p className="text-[22px] font-extrabold text-gray-900 tabular-nums tracking-tight mt-0.5">
              {repDisplay}-<span className="text-brand-600">0000</span>
            </p>
            <p className="text-[12px] text-gray-500 mt-1">
              뒤 네 자리(주황색)가 셀러마다 달라집니다.
            </p>
          </>
        ) : (
          <p className="text-[13px] text-gray-600 mt-1 leading-relaxed">
            대표번호가 아직 설정되지 않았습니다. 번호가 확정되면{" "}
            <code className="bg-white border border-gray-200 rounded px-1.5 py-0.5 text-[12px]">
              MO_REPRESENTATIVE_NUMBER
            </code>{" "}
            에 넣어 주세요. 지금도 고유번호는 미리 배정해 둘 수 있습니다.
          </p>
        )}
      </div>

      <div className="flex items-center gap-x-2 gap-y-2.5 mt-5 flex-wrap">
        {/* 모바일: 검색칸+버튼 한 줄, 배정 현황은 다음 줄 — 입력칸이 줄어들 수 있어야 안내문구가 잘리지 않는다 */}
        <div className="flex items-center gap-2 min-w-0 flex-1 basis-full sm:basis-auto">
          <div className="flex items-center gap-2 rounded-full border border-gray-200 bg-white px-3.5 sm:px-4 h-10 sm:h-11 flex-1 min-w-0">
            <Search size={15} className="text-gray-400 shrink-0" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && load(q)}
              placeholder="셀러·이메일·샵 이름 검색"
              className="flex-1 min-w-0 w-full bg-transparent text-[13px] sm:text-[13.5px] outline-none text-ellipsis placeholder:text-gray-400"
            />
          </div>
          <button
            onClick={() => load(q)}
            className="shrink-0 h-10 sm:h-11 px-3.5 sm:px-5 rounded-full bg-gray-900 hover:bg-gray-800 text-white text-[12.5px] sm:text-[13px] font-bold whitespace-nowrap transition-colors"
          >
            검색
          </button>
        </div>
        <span className="text-[12.5px] text-gray-500 ml-auto">
          배정 <b className="text-brand-600">{assigned}</b> / 전체 {rows.length}
        </span>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20 text-gray-400">
          <Loader2 size={22} className="animate-spin" />
        </div>
      ) : rows.length === 0 ? (
        <p className="py-20 text-center text-sm text-gray-400">셀러가 없습니다.</p>
      ) : (
        <div className="mt-4 rounded-2xl border border-gray-200 bg-white overflow-hidden">
          <ul className="divide-y divide-gray-100">
            {rows.map((s) => (
              <li key={s.id} className="px-4 py-3.5 flex items-center gap-3 flex-wrap">
                <div className="min-w-0 flex-1 basis-full sm:basis-0">
                  <p className="text-[14.5px] font-bold text-gray-900 truncate">{s.sellerName}</p>
                  <p className="text-[12px] text-gray-500 truncate">
                    {s.sellerEmail}
                    {s.sellerEmail && s.shopName ? " · " : ""}
                    <span className="text-gray-400">{s.shopName}</span>
                  </p>
                  {s.moNumber && (
                    <p className="text-[12px] text-brand-700 font-semibold tabular-nums mt-0.5">
                      {s.moNumber}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  {repDisplay && (
                    <span className="text-[13px] text-gray-400 tabular-nums whitespace-nowrap">
                      {repDisplay}-
                    </span>
                  )}
                  <input
                    value={drafts[s.id] ?? ""}
                    onChange={(e) =>
                      setDrafts((prev) => ({
                        ...prev,
                        [s.id]: e.target.value.replace(/[^0-9]/g, "").slice(0, 4),
                      }))
                    }
                    onKeyDown={(e) => e.key === "Enter" && patch(s, { moCode: drafts[s.id] || null })}
                    placeholder="0000"
                    inputMode="numeric"
                    maxLength={4}
                    className="w-20 h-10 px-3 rounded-xl border border-gray-200 text-[14px] font-bold tabular-nums text-center focus:outline-none focus:border-brand-400 focus:ring-1 focus:ring-brand-200"
                  />
                </div>

                <button
                  onClick={() => patch(s, { auto: true })}
                  disabled={savingId === s.id}
                  title="비어 있는 번호를 자동으로 배정합니다"
                  className="h-10 px-3 rounded-full border border-gray-200 bg-white hover:bg-brand-50 hover:border-brand-300 disabled:opacity-60 text-gray-600 text-[12.5px] font-bold transition-colors inline-flex items-center gap-1.5"
                >
                  <Wand2 size={13} /> 자동
                </button>

                <button
                  onClick={() => patch(s, { moCode: (drafts[s.id] ?? "").trim() || null })}
                  disabled={savingId === s.id}
                  className="h-10 px-4 rounded-full bg-brand-500 hover:bg-brand-600 disabled:opacity-60 text-white text-[12.5px] font-bold transition-colors inline-flex items-center gap-1.5"
                >
                  {savingId === s.id ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : savedId === s.id ? (
                    <Check size={13} />
                  ) : null}
                  {savedId === s.id ? "저장됨" : "저장"}
                </button>

                {/* 해제 버튼 — 번호가 배정된 경우에만 표시 */}
                {s.moCode && (
                  <button
                    onClick={() => patch(s, { moCode: null })}
                    disabled={savingId === s.id}
                    title="평생번호 배정을 해제합니다"
                    className="h-10 px-3 rounded-full border border-red-200 bg-white hover:bg-red-50 hover:border-red-300 disabled:opacity-60 text-red-500 text-[12.5px] font-bold transition-colors inline-flex items-center gap-1"
                  >
                    <X size={13} /> 해제
                  </button>
                )}

                {/* moEnabled 토글 */}
                <button
                  onClick={() => toggleEnabled(s)}
                  disabled={togglingId === s.id || !s.moCode}
                  title={s.moCode ? (s.moEnabled ? "MO 수신 비활성화" : "MO 수신 활성화") : "번호를 먼저 배정하세요"}
                  className="h-10 px-3 rounded-full border border-gray-200 bg-white hover:bg-gray-50 disabled:opacity-40 text-gray-500 transition-colors inline-flex items-center gap-1.5"
                >
                  {togglingId === s.id ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : s.moEnabled ? (
                    <ToggleRight size={18} className="text-green-500" />
                  ) : (
                    <ToggleLeft size={18} className="text-gray-400" />
                  )}
                  <span className={`text-[12px] font-bold ${s.moEnabled ? "text-green-600" : "text-gray-400"}`}>
                    {s.moEnabled ? "활성" : "비활성"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {toast && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-[70]">
          <div className="bg-gray-900 text-white text-[13px] font-medium px-5 py-3 rounded-full shadow-xl">
            {toast}
          </div>
        </div>
      )}
    </div>
  );
}
