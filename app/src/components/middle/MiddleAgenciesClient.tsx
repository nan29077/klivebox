"use client";
// 파트너 › 에이전시 관리 (2026-12-04, K 라이브 박스)
//  - 우리(파트너)가 직접 등록하는 소속 에이전시. 등록하면 바로 활동, 에이전시 코드가 나온다.
//  - 로그인 아이디(이메일)·비밀번호를 에이전시에 전달하면, 에이전시는 그걸로 로그인해 기존 에이전시 화면을 그대로 쓴다.
//  - 셀러가 이 에이전시 코드로 가입하면 우리 소속 + 그 에이전시 소속 셀러가 된다(우리 상품도 판매 가능).
//  - 에이전시 수수료 = 판매가(결제한 상품 금액) × % — 우리 몫에서 K 라이브 박스가 떼어 에이전시에 지급(우리 몫까지만).
//  - 2026-12-08 에이전시가 여러 파트너에 소속될 수 있다: 우리 파트너 코드로 소속을 요청한 에이전시(가입 신청 포함)를 승인·반려하고,
//    승인하면 '우리 소속 셀러 가입 코드'가 따로 나온다. 다른 파트너가 등록한 에이전시는 수수료·연결 쉬게 하기만 바꿀 수 있다.
import { useCallback, useEffect, useState } from "react";
import { useAppDialog } from "@/components/shared/AppDialog";

type Row = {
  agency: { id: string; name: string; code: string; managerName: string | null; phone: string | null; isActive: boolean };
  linkId: string;
  rate: number;
  status: "PENDING" | "APPROVED" | "REJECTED" | "PAUSED";
  joinCode: string | null;
  owned: boolean;
  origin: string;
  accountPending: boolean;
  accountStatus?: string | null;
  loginEmail: string | null;
  sellerCount: number;
  activeSellerCount: number;
  otherPartners: number;
  requestedAt: string;
  rejectReason: string | null;
  intro: string | null;
};
type Data = { ready: boolean; maxRate: number; agencies: Row[] };

const SOFT = "rounded-lg bg-[#e8f1ff] px-3.5 py-2 text-sm font-semibold text-[#0050c8] ring-1 ring-inset ring-[#c9dcfb] hover:bg-[#d9e8ff] disabled:opacity-50";
const STRONG = "rounded-lg bg-[#0050c8] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0046b0] disabled:opacity-50";
const inputBase = "rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-[#0050c8] focus:outline-none";
const input = `w-full ${inputBase}`;
// 수수료·비밀번호처럼 짧은 칸 — w-full 과 섞이면 폭이 한 줄 전체로 늘어나서 따로 둔다 (2026-12-05)
const inputSm = `${inputBase} shrink-0`;
const pct = (n: number) => `${Number.isInteger(n) ? n : Number(n.toFixed(2))}%`;

async function call(method: string, body?: unknown) {
  const r = await fetch("/api/middle/agencies", body ? { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "처리하지 못했어요.");
  return j;
}

export default function MiddleAgenciesClient() {
  const { appAlert, appConfirm } = useAppDialog();
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: "", managerName: "", phone: "", email: "", password: "", rate: "3" });
  const [edit, setEdit] = useState<Record<string, string>>({});
  const load = useCallback(async () => {
    try {
      setD(await call("GET"));
      setErr("");
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      await appAlert("복사했어요.");
    } catch {
      await appAlert(text);
    }
  };

  const create = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await call("POST", form);
      await appAlert(`등록했어요. 에이전시 코드: ${r.agency.code}\n로그인 아이디: ${r.loginEmail}\n정한 비밀번호와 함께 에이전시에 전달해 주세요.`);
      setForm({ name: "", managerName: "", phone: "", email: "", password: "", rate: form.rate });
      await load();
    } catch (e) {
      await appAlert((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  // 성공하면 true — 실패하면 입력한 값을 지우지 않고 그대로 둔다 (2026-12-05)
  const patch = async (agencyId: string, body: Record<string, unknown>, done?: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    try {
      const j = await call("PATCH", { agencyId, ...body });
      setD((cur) => (cur ? { ...cur, agencies: j.agencies } : cur));
      if (done) await appAlert(done);
      return true;
    } catch (e) {
      await appAlert((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const clearEdit = (key: string) => setEdit((cur) => ({ ...cur, [key]: "" }));

  if (err) return <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{err}</p>;
  if (!d) return <p className="py-10 text-center text-sm text-gray-500">불러오는 중…</p>;
  const pending = d.agencies.filter((r) => r.status === "PENDING");
  const active = d.agencies.filter((r) => r.status === "APPROVED" || r.status === "PAUSED");
  const rejected = d.agencies.filter((r) => r.status === "REJECTED");

  return (
    <div className="mx-auto max-w-4xl space-y-5" data-testid="middle-agencies">
      <div>
        <h1 className="text-xl font-bold text-gray-900">에이전시 관리</h1>
        <p className="mt-1 text-sm leading-relaxed text-gray-600">
          우리 소속 에이전시를 직접 등록하거나, 우리 파트너 코드로 소속을 요청한 에이전시를 승인해요. 셀러가 '우리 소속 셀러 가입 코드'로 가입하면 우리 소속 + 그 에이전시 소속 셀러가 돼요.
        </p>
        <ul className="mt-2 space-y-1 text-[12px] text-gray-500">
          <li>· 에이전시는 여러 파트너에 소속될 수 있어요. 파트너마다 셀러 가입 코드와 수수료가 따로예요(우리 코드로 가입한 셀러 판매분만 우리 몫에서 지급).</li>
          <li>· 에이전시 수수료 = 판매가(구매자가 결제한 상품 금액) × 정한 % — 우리 몫에서 K 라이브 박스가 떼어 에이전시에 지급해요(우리 몫까지만).</li>
          <li>· 정한 로그인 아이디(이메일)·비밀번호를 에이전시에 알려 주세요. 에이전시는 기존 에이전시 화면과 똑같이 써요.</li>
          <li>· 수수료를 바꾸면 바꾼 뒤 주문부터 적용돼요(지난 주문은 그대로).</li>
        </ul>
      </div>

      {!d.ready && (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-[13px] text-amber-800" data-testid="agencies-not-ready">
          아직 등록 준비가 안 됐어요(서버 DB 작업 전). 준비되면 바로 등록할 수 있어요.
        </p>
      )}

      {pending.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-5" data-testid="agency-pending">
          <p className="text-sm font-bold text-gray-900">승인 대기 {pending.length}곳</p>
          <p className="mt-1 text-[12px] text-gray-600">우리 파트너 코드로 소속을 요청했어요. 수수료(판매가 기준 %)를 정해 승인하면 우리 소속 셀러 가입 코드가 만들어져요. 에이전시 가입 신청과 함께 온 요청은 승인하면 가입도 함께 승인돼요.</p>
          <ul className="mt-3 divide-y divide-amber-100">
            {pending.map((r) => {
              const rateKey = `appr:${r.agency.id}`;
              const whyKey = `why:${r.agency.id}`;
              return (
                <li key={r.linkId} className="py-3" data-testid="agency-pending-row">
                  <p className="text-sm font-semibold text-gray-900">
                    {r.agency.name}
                    {r.accountPending && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">에이전시 가입 신청 함께</span>}
                    {r.otherPartners > 0 && <span className="ml-2 rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-semibold text-gray-600">다른 파트너 {r.otherPartners}곳 소속</span>}
                  </p>
                  <p className="mt-0.5 text-[12px] text-gray-500">
                    담당 {r.agency.managerName ?? "-"} {r.agency.phone ?? ""} · 로그인 {r.loginEmail ?? "-"} · 요청 {new Date(r.requestedAt).toLocaleDateString("ko-KR")}
                  </p>
                  {r.intro && <p className="mt-0.5 text-[12px] text-gray-500">소개: {r.intro}</p>}
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px] text-gray-600">
                    <span className="whitespace-nowrap">수수료</span>
                    <input className={`${inputSm} w-20 py-1 text-right`} inputMode="decimal" placeholder="3" value={edit[rateKey] ?? ""} onChange={(e) => setEdit((cur) => ({ ...cur, [rateKey]: e.target.value }))} data-testid="agency-approve-rate" />%
                    <button
                      className={STRONG}
                      data-strong=""
                      disabled={busy || !(edit[rateKey] ?? "").trim()}
                      onClick={async () => {
                        if (await patch(r.agency.id, { action: "APPROVE", rate: edit[rateKey] }, "승인했어요. 목록에서 우리 소속 셀러 가입 코드를 확인해 에이전시에 알려 주세요.")) clearEdit(rateKey);
                      }}
                      data-testid="agency-approve"
                    >
                      승인
                    </button>
                    <input className={`${inputSm} w-48 py-1`} placeholder="반려 사유" value={edit[whyKey] ?? ""} onChange={(e) => setEdit((cur) => ({ ...cur, [whyKey]: e.target.value }))} />
                    <button className={SOFT} disabled={busy || !(edit[whyKey] ?? "").trim()} onClick={async () => { if (await patch(r.agency.id, { action: "REJECT", reason: edit[whyKey] }, "반려했어요.")) clearEdit(whyKey); }}>
                      반려
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="rounded-2xl border border-gray-200 bg-white p-5">
        <p className="text-sm font-bold text-gray-900">새 에이전시 등록</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <input className={input} placeholder="에이전시 이름" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} data-testid="agency-new-name" />
          <input className={input} placeholder="담당자 이름" value={form.managerName} onChange={(e) => setForm({ ...form, managerName: e.target.value })} />
          <input className={input} placeholder="담당자 휴대폰 (01012345678)" inputMode="numeric" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <input className={input} placeholder="로그인 아이디(이메일)" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} data-testid="agency-new-email" />
          <input className={input} placeholder="비밀번호(8자 이상)" type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          <label className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-gray-700">
            <span className="whitespace-nowrap">에이전시 수수료</span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <input className={`${inputSm} w-20 text-right`} inputMode="decimal" value={form.rate} onChange={(e) => setForm({ ...form, rate: e.target.value })} data-testid="agency-new-rate" />%
            </span>
            <span className="whitespace-nowrap text-[12px] text-gray-500">판매가 기준, 0~{d.maxRate}%</span>
          </label>
        </div>
        <div className="mt-3 flex justify-end">
          <button className={STRONG} disabled={busy || !d.ready} onClick={create} data-strong="" data-testid="agency-new-submit">
            등록하기
          </button>
        </div>
      </div>

      <div className="rounded-2xl border border-gray-200 bg-white p-5">
        <p className="text-sm font-bold text-gray-900">우리 소속 에이전시 {active.length}곳</p>
        {active.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-gray-500">아직 소속 에이전시가 없어요.</p>
        ) : (
          <ul className="mt-3 divide-y divide-gray-100">
            {active.map((r) => {
              const code = r.joinCode ?? r.agency.code;
              const link = `${origin}/auth/register?for=business&role=SELLER&agency=${code}`;
              const rateKey = `rate:${r.agency.id}`;
              const pwKey = `pw:${r.agency.id}`;
              return (
                <li key={r.agency.id} className="py-3" data-testid="agency-row">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gray-900">
                        {r.agency.name}{" "}
                        <span className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${r.accountStatus === "PENDING" ? "bg-amber-50 text-amber-700" : r.accountStatus === "REJECTED" ? "bg-rose-50 text-rose-600" : r.agency.isActive && r.status === "APPROVED" ? "bg-emerald-50 text-emerald-700" : "bg-gray-100 text-gray-500"}`} data-testid="agency-state-badge">{r.accountStatus === "PENDING" ? "가입 승인 대기" : r.accountStatus === "REJECTED" ? "가입 반려" : !r.agency.isActive ? "쉬는 중" : r.status === "PAUSED" ? "우리 연결 쉬는 중" : "활동 중"}</span>
                        <span className="ml-1 rounded-full bg-gray-50 px-2 py-0.5 text-[10px] font-semibold text-gray-500 ring-1 ring-inset ring-gray-200">{r.owned ? "우리가 등록" : "소속 요청 승인"}</span>
                        {r.otherPartners > 0 && <span className="ml-1 rounded-full bg-gray-50 px-2 py-0.5 text-[10px] font-semibold text-gray-500 ring-1 ring-inset ring-gray-200">다른 파트너 {r.otherPartners}곳에도 소속</span>}
                      </p>
                      <p className="mt-0.5 text-[12px] text-gray-500">
                        우리 소속 셀러 가입 코드 <b className="text-gray-800">{code}</b> · 로그인 {r.loginEmail ?? "-"} · 담당 {r.agency.managerName ?? "-"} {r.agency.phone ?? ""}
                      </p>
                      <p className="text-[12px] text-gray-500">
                        우리 소속 셀러 {r.sellerCount}명(활동 {r.activeSellerCount}명) · 수수료 <b className="text-[#0050c8]">{pct(r.rate)}</b>(판매가 기준)
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button className={SOFT} onClick={() => copy(code)}>코드 복사</button>
                      <button className={SOFT} onClick={() => copy(link)}>셀러 가입 링크 복사</button>
                      {r.owned ? (
                        <button
                          className={SOFT}
                          disabled={busy}
                          onClick={async () => {
                            if (await appConfirm({ title: r.agency.isActive ? "쉬게 하기" : "다시 활동", message: r.agency.isActive ? "쉬는 동안 에이전시는 로그인 화면을 쓸 수 없고 새 셀러 가입에도 코드를 쓸 수 없어요." : "다시 활동하게 할까요?", confirmText: "확인" }))
                              patch(r.agency.id, { isActive: !r.agency.isActive });
                          }}
                        >
                          {r.agency.isActive ? "쉬게 하기" : "다시 활동"}
                        </button>
                      ) : (
                        <button
                          className={SOFT}
                          disabled={busy}
                          onClick={async () => {
                            const on = r.status !== "APPROVED";
                            if (await appConfirm({ title: on ? "연결 다시 켜기" : "우리 연결 쉬게 하기", message: on ? "다시 우리 소속으로 활동하게 할까요?" : "쉬는 동안 우리 소속 셀러 가입 코드를 쓸 수 없고, 새 주문에는 우리 몫 에이전시 수수료가 붙지 않아요(지난 주문은 그대로).", confirmText: "확인" }))
                              patch(r.agency.id, { linkActive: on });
                          }}
                        >
                          {r.status === "APPROVED" ? "우리 연결 쉬게 하기" : "연결 다시 켜기"}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-[12px] text-gray-600">
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      <span className="whitespace-nowrap">수수료</span>
                      <input className={`${inputSm} w-20 py-1 text-right`} inputMode="decimal" placeholder={String(r.rate)} value={edit[rateKey] ?? ""} onChange={(e) => setEdit((cur) => ({ ...cur, [rateKey]: e.target.value }))} data-testid="agency-rate-input" />%
                      <button className={SOFT} disabled={busy || !(edit[rateKey] ?? "").trim()} onClick={async () => { if (await patch(r.agency.id, { rate: edit[rateKey] }, "수수료를 바꿨어요. 바꾼 뒤 주문부터 적용돼요.")) clearEdit(rateKey); }}>
                        수수료 저장
                      </button>
                    </span>
                    {r.owned && <span className="inline-flex flex-wrap items-center gap-1.5">
                      <span className="whitespace-nowrap">새 비밀번호</span>
                      <input className={`${inputSm} w-36 py-1`} type="password" autoComplete="new-password" placeholder="8자 이상" value={edit[pwKey] ?? ""} onChange={(e) => setEdit((cur) => ({ ...cur, [pwKey]: e.target.value }))} data-testid="agency-pw-input" />
                      <button className={SOFT} disabled={busy || (edit[pwKey] ?? "").length < 8} onClick={async () => { if (await patch(r.agency.id, { newPassword: edit[pwKey] }, "비밀번호를 바꿨어요. 에이전시에 새 비밀번호를 알려 주세요.")) clearEdit(pwKey); }}>
                        비밀번호 바꾸기
                      </button>
                    </span>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {rejected.length > 0 && (
        <div className="rounded-2xl border border-gray-200 bg-white p-5">
          <p className="text-sm font-bold text-gray-900">반려한 요청 {rejected.length}곳</p>
          <ul className="mt-2 space-y-1 text-[12px] text-gray-500">
            {rejected.map((r) => (
              <li key={r.linkId}>
                {r.agency.name} · 사유: {r.rejectReason ?? "-"}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
