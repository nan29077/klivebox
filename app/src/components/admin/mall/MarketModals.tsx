"use client";

// 쿠팡·네이버 최저가 조회·입력 창 (2026-11-23, 2026-11-24 공용으로 분리)
// - 폐쇄몰 상품 관리(ProductsTab)와 최고관리자 › 상품 관리(라이브 커머스 상품)에서 함께 쓴다
import { useEffect, useState } from "react";
import { Btn, ErrorNote, Field, inputCls, Modal, won } from "./shared";

type MarketSide = { price: number; url: string | null; title: string | null; mallName?: string | null; source: string | null; checkedAt: string | null; pending?: boolean };
export type MarketView = { coupang: MarketSide | null; naver: MarketSide | null; lowest: number | null; sample?: boolean };
export const MARKET_SRC: Record<string, string> = { API: "공식 API", AI: "AI 조회", MANUAL: "직접 입력", SAMPLE: "예시", PENDING_API: "공식 API · 확인 대기", PENDING_AI: "AI 조회 · 확인 대기" };

type Cand = { price: number; url: string; title: string; mallName?: string | null; reason?: string };
async function marketApi(method: "GET" | "POST" | "PUT", body?: unknown, query = "") {
  const r = await fetch("/api/admin/mall/market-prices" + query, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "처리하지 못했어요.");
  return d;
}
const ymdhm = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Seoul" }) : "");

export type MarketTarget = {
  id: string;
  name: string;
  market?: MarketView | null;
  /** 최저가보다 낮아야 하는 가격들(낮은 것부터). 예) 폐쇄몰: 라이브 특가 < 회원가 / 라이브 커머스: 판매가 */
  chain: { label: string; price: number | null }[];
};
export function MarketModal({ p, onClose, onSaved }: { p: MarketTarget; onClose: () => void; onSaved: () => void }) {
  const m = p.market?.sample ? null : p.market; // 예시 값은 저장 칸에 채우지 않는다
  const [kw, setKw] = useState("");
  const [cp, setCp] = useState({ price: m?.coupang?.price ? String(m.coupang.price) : "", url: m?.coupang?.url ?? "", title: m?.coupang?.title ?? "", source: m?.coupang?.source ?? "MANUAL" });
  const [nv, setNv] = useState({ price: m?.naver?.price ? String(m.naver.price) : "", url: m?.naver?.url ?? "", title: m?.naver?.title ?? "", mallName: m?.naver?.mallName ?? "", source: m?.naver?.source ?? "MANUAL" });
  const [cands, setCands] = useState<{ target: "coupang" | "naver"; keyword: string; source: string; items: Cand[]; excluded: Cand[] } | null>(null);
  const [showEx, setShowEx] = useState(false);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [status, setStatus] = useState<{ naverConfigured: boolean; aiConfigured: boolean; coupangConfigured?: boolean } | null>(null);
  useEffect(() => {
    marketApi("GET", undefined, `?ids=${encodeURIComponent(p.id)}`)
      .then((d) => {
        setStatus(d.status);
        setKw(d.prices?.[p.id]?.searchKeyword ?? "");
      })
      .catch(() => setStatus({ naverConfigured: false, aiConfigured: false }));
  }, [p.id]);
  const look = async (target: "coupang" | "naver", via: "api" | "ai") => {
    setBusy(target + via);
    setErr("");
    setCands(null);
    try {
      if (kw.trim()) await marketApi("PUT", { productId: p.id, searchKeyword: kw.trim() });
      const d = await marketApi("POST", { action: "lookup", productId: p.id, target, via });
      setCands({ target, keyword: d.keyword, source: d.source, items: d.candidates ?? [], excluded: d.excluded ?? [] });
      setShowEx(false);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const pick = (c: Cand) => {
    if (!cands) return;
    if (cands.target === "coupang") setCp({ price: String(c.price), url: c.url, title: c.title, source: cands.source });
    else setNv({ price: String(c.price), url: c.url, title: c.title, mallName: c.mallName ?? "", source: cands.source });
  };
  const save = async () => {
    setBusy("save");
    setErr("");
    try {
      await marketApi("PUT", {
        productId: p.id,
        searchKeyword: kw,
        coupang: cp.price.trim() ? { price: cp.price, url: cp.url, title: cp.title, source: cp.source } : null,
        naver: nv.price.trim() ? { price: nv.price, url: nv.url, title: nv.title, mallName: nv.mallName, source: nv.source } : null,
      });
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const lowest = Math.min(...[Number(cp.price) || Infinity, Number(nv.price) || Infinity]);
  const chain = p.chain.filter((c) => c.price != null && c.price > 0) as { label: string; price: number }[];
  const top = chain.length ? chain[chain.length - 1].price : 0;
  const ordered = chain.every((c, i) => i === 0 || chain[i - 1].price < c.price);
  const inRange = Number.isFinite(lowest) ? top > 0 && top < lowest && ordered : null;
  const side = (label: string, v: { price: string; url: string; source: string }, set: (x: any) => void, at: string | null | undefined, extra?: React.ReactNode) => (
    <div className="rounded-xl border border-gray-200 p-3">
      <p className="mb-2 flex items-center justify-between text-sm font-bold text-gray-900">
        {label} 최저가 <span className="text-[11px] font-normal text-gray-500">{MARKET_SRC[v.source] ?? ""}{at ? ` · ${ymdhm(at)}` : ""}</span>
      </p>
      <div className="grid gap-2 md:grid-cols-[140px_1fr]">
        <input className={inputCls} inputMode="numeric" placeholder="가격(원)" value={v.price} onChange={(e) => set({ ...v, price: e.target.value.replace(/[^0-9]/g, ""), source: "MANUAL" })} data-testid={`market-${label}-price`} />
        <input className={inputCls} placeholder="상품 링크(https://…)" value={v.url} onChange={(e) => set({ ...v, url: e.target.value, source: "MANUAL" })} />
      </div>
      {extra}
    </div>
  );
  return (
    <Modal title={`쿠팡·네이버 최저가 · ${p.name}`} onClose={onClose} wide>
      <div className="space-y-3 text-sm">
        <div className="rounded-xl bg-gray-50 px-4 py-3 text-xs leading-relaxed text-gray-700">
          {p.chain.map((c) => (
            <span key={c.label}>
              {c.label} <b>{c.price != null && c.price > 0 ? won(c.price) : "없음"}</b> &lt;{" "}
            </span>
          ))}
          최저가 <b>{Number.isFinite(lowest) ? won(lowest) : "미입력"}</b>
          {inRange === false && <span className="ml-1 font-semibold text-[#c2185b]">— 범위를 벗어났어요. 가격을 고쳐 주세요.</span>}
          {inRange === true && <span className="ml-1 font-semibold text-[#0050c8]">— 좋아요</span>}
          <span className="mt-1 block text-gray-500">상품가만 비교해요(배송비 제외). 저장하면 고객 화면에 조회 날짜와 함께 바로 보여요.</span>
          {(m?.coupang?.pending || m?.naver?.pending) && (
            <span className="mt-1 block font-semibold text-[#c2185b]">일괄 조회로 찾은 &lsquo;확인 대기&rsquo; 값이 있어요. 같은 상품(용량·구성)인지 링크로 확인한 뒤 저장해야 고객에게 보여요.</span>
          )}
        </div>
        <Field label="검색어" hint="비우면 '브랜드 + 상품명'으로 찾아요. 용량·구성을 넣으면 더 정확해요">
          <input className={inputCls} value={kw} onChange={(e) => setKw(e.target.value)} placeholder="예) 본사 리페어 펩타이드 앰플 50ml" />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Btn variant="ghost" onClick={() => look("naver", "api")} disabled={!!busy || status?.naverConfigured === false} title={status?.naverConfigured === false ? "최저가 설정에서 네이버 API 키를 등록해 주세요" : undefined}>{busy === "naverapi" ? "조회 중…" : "네이버 쇼핑 API 조회"}</Btn>
          <Btn variant="ghost" onClick={() => look("naver", "ai")} disabled={!!busy || status?.aiConfigured === false}>{busy === "naverai" ? "조회 중…" : "네이버 AI 조회"}</Btn>
          {status?.coupangConfigured && <Btn variant="ghost" onClick={() => look("coupang", "api")} disabled={!!busy}>{busy === "coupangapi" ? "조회 중…" : "쿠팡 파트너스 API 조회"}</Btn>}
          <Btn variant="ghost" onClick={() => look("coupang", "ai")} disabled={!!busy || status?.aiConfigured === false} title={status?.aiConfigured === false ? "권한 설정 › AI 설정에서 OpenAI 키를 등록해 주세요" : undefined}>{busy === "coupangai" ? "조회 중…" : "쿠팡 AI 조회"}</Btn>
        </div>
        {status && (!status.naverConfigured || !status.aiConfigured) && (
          <p className="text-xs text-gray-500">
            {!status.naverConfigured && "네이버 쇼핑 API 키가 없어요(목록 위 '최저가 설정'). "}
            {!status.aiConfigured && "OpenAI 키가 없어요(권한 설정 › AI 설정). "}직접 입력은 언제든 할 수 있어요.
          </p>
        )}
        {cands && (
          <div className="rounded-xl border border-[#cfe0ff] bg-[#f5f9ff] p-3" data-testid="market-candidates">
            <p className="mb-2 text-xs font-semibold text-gray-700">
              {cands.target === "coupang" ? "쿠팡" : "네이버"} 후보 · 검색어 &lsquo;{cands.keyword}&rsquo; · {MARKET_SRC[cands.source]} — 같은 상품(용량·구성)인지 확인하고 골라 주세요
            </p>
            {cands.items.length === 0 ? (
              <p className="text-xs text-gray-500">찾은 상품이 없어요. 검색어를 바꾸거나 직접 입력해 주세요.</p>
            ) : (
              <ul className="space-y-1.5">
                {cands.items.map((c, i) => (
                  <li key={i} className="flex items-center gap-2 text-xs">
                    <b className="w-20 shrink-0 text-right text-gray-900">{won(c.price)}</b>
                    <a href={c.url} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate text-gray-700 hover:underline">{c.mallName ? `[${c.mallName}] ` : ""}{c.title}</a>
                    <Btn variant="ghost" onClick={() => pick(c)}>이걸로</Btn>
                  </li>
                ))}
              </ul>
            )}
            {cands.excluded.length > 0 && (
              <div className="mt-2 border-t border-[#cfe0ff] pt-2" data-testid="market-excluded">
                <button type="button" className="text-[11px] font-semibold text-gray-600 underline" onClick={() => setShowEx((v) => !v)}>
                  걸러낸 후보 {cands.excluded.length}개 {showEx ? "숨기기" : "보기"} (묶음·용량 다름·리셀러 의심 저가 등)
                </button>
                {showEx && (
                  <ul className="mt-1.5 space-y-1.5">
                    {cands.excluded.map((c, i) => (
                      <li key={i} className="flex items-center gap-2 text-xs text-gray-500">
                        <b className="w-20 shrink-0 text-right">{won(c.price)}</b>
                        <a href={c.url} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate hover:underline">{c.mallName ? `[${c.mallName}] ` : ""}{c.title}</a>
                        <span className="shrink-0 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">{c.reason}</span>
                        <Btn variant="ghost" onClick={() => pick(c)}>그래도 이걸로</Btn>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}
        {side("쿠팡", cp, setCp, m?.coupang?.checkedAt)}
        {side("네이버", nv, setNv, m?.naver?.checkedAt, nv.mallName ? <p className="mt-1 text-[11px] text-gray-500">판매처 {nv.mallName}</p> : null)}
        <ErrorNote error={err} />
        <div className="flex justify-end gap-2">
          <Btn variant="ghost" onClick={onClose}>닫기</Btn>
          <Btn onClick={save} disabled={!!busy} data-testid="market-save">{busy === "save" ? "저장 중…" : "저장"}</Btn>
        </div>
      </div>
    </Modal>
  );
}

export function MarketSetupModal({ onClose }: { onClose: () => void }) {
  const [status, setStatus] = useState<{ naverConfigured: boolean; naverFromDb: boolean; aiConfigured: boolean; aiModel: string; coupangConfigured?: boolean; outlierRatio?: number } | null>(null);
  const [id, setId] = useState("");
  const [secret, setSecret] = useState("");
  const [cpAccess, setCpAccess] = useState("");
  const [cpSecret, setCpSecret] = useState("");
  const [ratio, setRatio] = useState("");
  const run = async (body: any, ok: string) => {
    setErr("");
    setMsg("");
    try {
      const d = await marketApi("POST", body);
      setStatus(d.status);
      setMsg(ok);
      return true;
    } catch (e) {
      setErr((e as Error).message);
      return false;
    }
  };
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => {
    marketApi("GET").then((d) => setStatus(d.status)).catch((e) => setErr((e as Error).message));
  }, []);
  const save = async () => {
    setErr("");
    setMsg("");
    try {
      const d = await marketApi("POST", { action: "naverKeys", clientId: id, clientSecret: secret });
      setStatus(d.status);
      setId("");
      setSecret("");
      setMsg("네이버 쇼핑 검색 API 키를 저장했어요.");
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <Modal title="쿠팡·네이버 최저가 설정" onClose={onClose}>
      <div className="space-y-3 text-sm">
        <ul className="space-y-1 rounded-xl bg-gray-50 p-3 text-xs text-gray-700">
          <li>네이버 쇼핑 검색 API: <b className={status?.naverConfigured ? "text-[#0050c8]" : "text-[#c2185b]"}>{status ? (status.naverConfigured ? `연결됨${status.naverFromDb ? "" : "(서버 환경변수)"}` : "키 없음") : "확인 중…"}</b></li>
          <li>쿠팡 파트너스 API: <b className={status?.coupangConfigured ? "text-[#0050c8]" : "text-gray-500"}>{status ? (status.coupangConfigured ? "연결됨 — 쿠팡은 API 로 조회" : "키 없음 — 쿠팡은 AI 웹 검색으로 조회") : "확인 중…"}</b></li>
          <li>이상 저가 기준: <b>후보 중간값보다 {status?.outlierRatio ?? 40}% 넘게 싸면 제외</b> (묶음·용량 다름·샘플·해외직구도 자동 제외, 최종 확인은 사람)</li>
          <li>OpenAI(쿠팡·보조 조회): <b className={status?.aiConfigured ? "text-[#0050c8]" : "text-[#c2185b]"}>{status ? (status.aiConfigured ? `연결됨 · ${status.aiModel}` : "키 없음 — 권한 설정 › AI 설정에서 등록") : "확인 중…"}</b></li>
        </ul>
        <p className="text-xs leading-relaxed text-gray-600">
          네이버 개발자센터(developers.naver.com)에서 애플리케이션을 등록하고 &lsquo;검색&rsquo; API 를 선택하면 Client ID·Secret 을 받을 수 있어요(무료, 하루 25,000회). 키는 암호화해서 저장해요.
        </p>
        <Field label="네이버 Client ID"><input className={inputCls} value={id} onChange={(e) => setId(e.target.value)} autoComplete="off" /></Field>
        <Field label="네이버 Client Secret"><input className={inputCls} type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="new-password" /></Field>
        <div className="space-y-2 rounded-xl border border-gray-200 p-3">
          <p className="text-xs font-bold text-gray-900">쿠팡 파트너스 API (승인 후 입력)</p>
          <p className="text-[11px] leading-relaxed text-gray-500">쿠팡 파트너스(partners.coupang.com) 승인 뒤 받은 Access Key·Secret Key 를 넣으면 쿠팡 최저가를 공식 API 로 조회해요. 비워 두고 저장하면 지우고 AI 조회로 돌아가요. 파트너스 링크를 고객 화면에 쓸 때는 쿠팡이 정한 안내 문구 표시가 필요할 수 있어요.</p>
          <Field label="Access Key"><input className={inputCls} value={cpAccess} onChange={(e) => setCpAccess(e.target.value)} autoComplete="off" /></Field>
          <Field label="Secret Key"><input className={inputCls} type="password" value={cpSecret} onChange={(e) => setCpSecret(e.target.value)} autoComplete="new-password" /></Field>
          <div className="flex justify-end"><Btn variant="ghost" onClick={async () => (await run({ action: "coupangKeys", accessKey: cpAccess, secretKey: cpSecret }, cpAccess || cpSecret ? "쿠팡 파트너스 키를 저장했어요." : "쿠팡 파트너스 키를 지웠어요.")) && (setCpAccess(""), setCpSecret(""))}>쿠팡 키 저장</Btn></div>
        </div>
        <div className="flex flex-wrap items-end gap-2 rounded-xl border border-gray-200 p-3">
          <Field label="이상 저가 기준(%)" hint="후보 가격 중간값보다 이만큼 넘게 싸면 리셀러 의심으로 빼요(10~90)">
            <input className={`${inputCls} w-28`} inputMode="numeric" placeholder={String(status?.outlierRatio ?? 40)} value={ratio} onChange={(e) => setRatio(e.target.value.replace(/[^0-9]/g, ""))} />
          </Field>
          <Btn variant="ghost" onClick={async () => (await run({ action: "outlierRatio", ratio }, "이상 저가 기준을 저장했어요.")) && setRatio("")} disabled={!ratio}>기준 저장</Btn>
        </div>
        {msg && <p className="text-xs font-semibold text-[#0050c8]">{msg}</p>}
        <ErrorNote error={err} />
        <div className="flex justify-end gap-2">
          <Btn variant="ghost" onClick={onClose}>닫기</Btn>
          <Btn onClick={save} disabled={!id.trim() || !secret.trim()}>키 저장</Btn>
        </div>
      </div>
    </Modal>
  );
}
