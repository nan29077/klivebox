"use client";
// 에이전시 관리 · 에이전시 월 정산 (최고관리자, 2026-11-24 회의 반영)
//  - 에이전시는 로그인하지 않는다. 최고관리자가 등록하고 코드를 발급한다.
//  - 셀러가 가입할 때 에이전시 코드를 넣으면 그 에이전시 소속(꼬리표)이 된다.
//  - 에이전시 수수료 = 소속 셀러 매출 × 수수료율(본 사이트·몰 각각, 기본 2%). 지급은 시스템 밖에서 하고 '입금 완료'만 기록한다.
//  - 2026-11-28: 에이전시 직접 가입 신청(승인 대기) 승인·반려, 대리 등록 에이전시에 로그인 계정 연결, 저장이 안 될 때 이유 표시
import { Fragment, useCallback, useEffect, useState } from "react";
import { useAppDialog } from "@/components/shared/AppDialog";
import { MonthStepper } from "@/components/shared/DateRangeBar";
import { AGENCY_LABEL, MALL_NAME, SELLER_SERVICE_NAME } from "@/lib/accountLabels";
import LiveHostLimit from "@/components/admin/LiveHostLimit";

const ACCENT = "#0050c8";
const won = (v: number) => `${Math.round(v || 0).toLocaleString("ko-KR")}원`;
const btn = "rounded-lg px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50";
// 저장·추가 버튼: 연한 톤(앱 버튼 색 통일 2026-11-24)
const SOFT = "bg-[#e8f1ff] text-[#0050c8] ring-1 ring-inset ring-[#c9dcfb] hover:bg-[#d9e8ff]";
const input = "h-9 w-full rounded-lg border border-gray-300 px-2.5 text-sm";
const SETTLE: Record<string, string> = { INVOICE: "계산서 발행", DONATION: "기부 처리", OTHER: "기타" };
const lastMonth = () => {
  const d = new Date(Date.now() + 9 * 3600_000);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
};

type Agency = {
  id: string;
  name: string;
  code: string;
  managerName: string | null;
  phone: string | null;
  email: string | null;
  settleMethod: "INVOICE" | "DONATION" | "OTHER";
  bankName: string | null;
  accountMasked: string | null;
  accountHolder: string | null;
  sellerdaRate: number | null;
  mallRate: number | null;
  isActive: boolean;
  memo: string | null;
  sellerCount: number;
  /** 2026-12-04 파트너 소속 에이전시면 소속 파트너 이름 */
  partnerName?: string | null;
};
type AccountRow = { agencyId: string; userId: string; status: "PENDING" | "APPROVED" | "REJECTED"; rejectReason: string | null; appliedAt: string; decidedAt: string | null; loginEmail: string | null; loginName: string | null; occupation?: string | null; bizNumber?: string | null; partnerApprover?: string | null; agency: Agency };
type ListResp = { ready: boolean; loginReady?: boolean; readonlyPreview?: boolean; mainChannel: boolean; mainTag?: boolean; thisMonth: string; defaults: { sellerdaRate: number; mallRate: number; sellerdaBase?: "SALE" | "SUPPLY" }; agencies: Agency[]; accounts?: AccountRow[]; error?: string };

async function api(body?: any) {
  const r = await fetch("/api/admin/agencies", body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "처리하지 못했어요.");
  return j;
}

export default function AgencyConsole({ view, onChanged }: { view: "manage" | "settle"; onChanged?: () => void }) {
  const [d, setD] = useState<ListResp | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    try {
      setD(await api());
      setErr("");
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  if (err) return <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{err}</p>;
  if (!d) return <p className="py-10 text-center text-sm text-gray-500">불러오는 중…</p>;
  if (!d.ready)
    return (
      <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800" data-testid="agency-not-ready">
        {AGENCY_LABEL} 표가 아직 DB 에 없어요. 배포 안내의 추가 SQL(에이전시 표 3개)을 먼저 실행해 주세요.
      </p>
    );
  return (
    <>
      {d.readonlyPreview && (
        <p className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800" data-testid="agency-readonly">
          지금은 <b>읽기 전용 미리보기</b>(운영 DB 보호 모드)예요. 화면은 볼 수 있지만 {AGENCY_LABEL} 등록·수정·승인은 저장되지 않아요. 저장은 실서버 또는 개발 DB 에 연결된 서버에서 해 주세요.
        </p>
      )}
      {view === "manage" ? <Manage d={d} reload={async () => { await load(); onChanged?.(); }} /> : <Settle d={d} />}
    </>
  );
}

function Manage({ d, reload }: { d: ListResp; reload: () => Promise<void> }) {
  const { appAlert, appConfirm, appPrompt } = useAppDialog();
  const accounts = d.accounts ?? [];
  const accountOf = new Map(accounts.map((a) => [a.agencyId, a]));
  const applications = accounts.filter((a) => a.status !== "APPROVED");
  const [edit, setEdit] = useState<Partial<Agency> & { accountNumber?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [def, setDef] = useState({ sellerdaRate: String(d.defaults.sellerdaRate), mallRate: String(d.defaults.mallRate), sellerdaBase: d.defaults.sellerdaBase ?? "SALE" });
  const run = async (body: any, ok?: string) => {
    setBusy(true);
    try {
      const j = await api(body);
      if (ok) await appAlert(ok);
      await reload();
      return j;
    } catch (e) {
      await appAlert((e as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  };
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      await appAlert("복사했어요.");
    } catch {
      await appAlert(text);
    }
  };
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <section className="space-y-4" data-testid="agency-manage">
      {!d.loginReady && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800" data-testid="agency-login-not-ready">
          {AGENCY_LABEL} 직접 가입·로그인 표가 아직 DB 에 없어요. 배포 안내의 추가 SQL(izbeau_agency_login_20261128.sql)을 실행하면 가입 신청·로그인이 켜져요. 대리 등록은 지금도 쓸 수 있어요.
        </p>
      )}
      {applications.length > 0 && (
        <div className="rounded-xl border border-rose-200 bg-white p-4" data-testid="agency-applications">
          <h2 className="text-sm font-bold text-gray-900">
            {AGENCY_LABEL} 가입 신청 <span className="ml-1 rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] text-white">{applications.filter((a) => a.status === "PENDING").length}</span>
          </h2>
          <p className="mt-1 text-xs text-gray-500">{AGENCY_LABEL}가 K 라이브 박스에서 직접 가입 신청했어요. 승인하면 코드가 켜지고 {AGENCY_LABEL} 화면에 로그인할 수 있어요. 반려하면 사유를 보고 고쳐서 다시 신청해요.</p>
          <ul className="mt-3 divide-y divide-gray-100">
            {applications.map((a) => (
              <li key={a.agencyId} className="flex flex-wrap items-start gap-2 py-2.5" data-testid="agency-application">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-gray-900">
                    {a.agency.name}
                    <span className={`ml-1.5 rounded px-1.5 py-0.5 text-[10px] font-semibold ${a.status === "PENDING" ? "bg-amber-100 text-amber-800" : "bg-gray-200 text-gray-600"}`}>{a.status === "PENDING" ? "승인 대기" : "반려"}</span>
                  </p>
                  <p className="text-xs text-gray-500">{[a.agency.managerName, a.agency.phone, a.loginEmail].filter(Boolean).join(" · ")}</p>
                  <p className="text-xs text-gray-600" data-testid="agency-app-occupation">하는 일: <b>{a.occupation ?? "-"}</b> · 사업자 {a.bizNumber ?? "-"}</p>
                  <p className="text-[11px] text-gray-400">신청 {new Date(a.appliedAt).toLocaleString("ko-KR")}{a.agency.memo ? ` · ${a.agency.memo}` : ""}</p>
                  {a.status === "REJECTED" && a.rejectReason && <p className="mt-0.5 text-[11px] text-rose-600">반려 사유: {a.rejectReason}</p>}
                  {a.status === "PENDING" && a.partnerApprover && (
                    <p className="mt-0.5 rounded bg-indigo-50 px-1.5 py-0.5 text-[11px] text-indigo-700" data-testid="agency-app-partner-wait">
                      파트너 코드로 신청했어요 — <b>{a.partnerApprover}</b> 파트너가 승인하면 자동으로 켜져요. (여기서 승인하면 계정만 켜지고, 파트너 연결은 파트너 승인 전까지 대기예요)
                    </p>
                  )}
                </div>
                <div className="flex gap-1.5">
                  <button className={`${btn} ${SOFT}`} disabled={busy} onClick={async () => (await appConfirm(`${a.agency.name} 가입을 승인할까요?\n승인하면 코드(${a.agency.code})가 켜지고 ${AGENCY_LABEL} 화면을 쓸 수 있어요.`)) && run({ action: "approveApply", agencyId: a.agencyId }, "승인했어요.")} data-testid="agency-approve">
                    승인
                  </button>
                  {a.status === "PENDING" && (
                    <button
                      className={`${btn} border border-gray-300 text-gray-700`}
                      disabled={busy}
                      onClick={async () => {
                        const reason = await appPrompt({ title: "반려 사유", message: `${a.agency.name} — 신청한 분이 보는 사유예요.`, placeholder: "예) 사업자 정보 확인이 필요해요", required: true });
                        if (reason && reason.trim()) await run({ action: "rejectApply", agencyId: a.agencyId, reason }, "반려했어요.");
                      }}
                      data-testid="agency-reject"
                    >
                      반려
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="rounded-xl border border-gray-200 bg-white p-4">
        <h2 className="text-sm font-bold text-gray-900">기본 {AGENCY_LABEL} 수수료</h2>
        <p className="mt-1 text-xs text-gray-500">
          {AGENCY_LABEL}마다 따로 정하지 않으면 이 값을 써요. 소속 셀러 매출 × 수수료로 달마다 계산해요.
          {d.mainChannel && d.defaults.sellerdaBase !== undefined && ` ${AGENCY_LABEL} 수수료는 본사가 내요(${SELLER_SERVICE_NAME}가 대신 지급하고 본사 정산에서 빼요). ${SELLER_SERVICE_NAME} 판매분은 본사 공급 상품만 계산해요(파트너 직접 소싱·셀러 직접 상품 제외).`}
        </p>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          {d.mainChannel && (
            <label className="text-xs text-gray-600">
              {SELLER_SERVICE_NAME}(라이브 판매) %
              <input className={`${input} w-28`} inputMode="decimal" value={def.sellerdaRate} onChange={(e) => setDef((v) => ({ ...v, sellerdaRate: e.target.value }))} data-testid="def-sellerda" />
            </label>
          )}
          {d.mainChannel && d.defaults.sellerdaBase !== undefined && (
            <label className="text-xs text-gray-600">
              {SELLER_SERVICE_NAME} 기준
              <select className={`${input} w-32`} value={def.sellerdaBase} onChange={(e) => setDef((v) => ({ ...v, sellerdaBase: e.target.value === "SUPPLY" ? "SUPPLY" : "SALE" }))} data-testid="def-sellerda-base">
                <option value="SALE">판매가 기준</option>
                <option value="SUPPLY">공급가 기준</option>
              </select>
            </label>
          )}
          <label className="text-xs text-gray-600">
            {MALL_NAME} %
            <input className={`${input} w-28`} inputMode="decimal" value={def.mallRate} onChange={(e) => setDef((v) => ({ ...v, mallRate: e.target.value }))} data-testid="def-mall" />
          </label>
          <button className={`${btn} ${SOFT}`} disabled={busy} onClick={() => run({ action: "defaults", ...(d.mainChannel ? { sellerdaRate: def.sellerdaRate, ...(d.defaults.sellerdaBase !== undefined ? { sellerdaBase: def.sellerdaBase } : {}) } : {}), mallRate: def.mallRate }, "기본 수수료를 저장했어요.")} data-testid="def-save">
            저장
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-gray-900">{AGENCY_LABEL} {d.agencies.length - applications.length}곳</h2>
        <div className="flex gap-1.5">
          <button
            className={`${btn} border border-gray-300 text-gray-700`}
            disabled={busy}
            onClick={async () => {
              if (!(await appConfirm(`예전 파트너(중간관리자) 계정을 ${AGENCY_LABEL}로 옮길까요?\n파트너마다 같은 이름의 ${AGENCY_LABEL}를 만들고, 그 파트너 바로 아래 셀러에게 ${AGENCY_LABEL} 꼬리표를 붙여요. 여러 번 눌러도 중복으로 만들지 않아요. 파트너 계정·데이터는 지우지 않아요.`))) return;
              const j = await run({ action: "import" });
              if (j) await appAlert(`파트너 ${j.partners}곳 확인 · 새 ${AGENCY_LABEL} ${j.created}곳 · 셀러 ${j.linked}명 연결했어요.`);
            }}
            data-testid="agency-import"
          >
            예전 파트너 가져오기
          </button>
          <button className={`${btn} ${SOFT}`} onClick={() => setEdit({ settleMethod: "INVOICE", isActive: true })} data-testid="agency-new">
            {AGENCY_LABEL} 등록
          </button>
        </div>
      </div>

      {edit && (
        <form
          className="space-y-3 rounded-xl border border-gray-200 bg-white p-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const j = await run({ action: "save", ...edit, id: edit.id ?? undefined }, edit.id ? "저장했어요." : `${AGENCY_LABEL}를 등록했어요. 코드를 셀러에게 알려 주세요.`);
            if (j) setEdit(null);
          }}
          data-testid="agency-form"
        >
          <h3 className="text-sm font-bold text-gray-900">{edit.id ? `${edit.name} 수정` : `새 ${AGENCY_LABEL}`}</h3>
          <div className="grid gap-2 md:grid-cols-3">
            <label className="text-xs text-gray-600">이름 *<input className={input} value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="예) 대한인플루언서협회" required /></label>
            <label className="text-xs text-gray-600">담당자<input className={input} value={edit.managerName ?? ""} onChange={(e) => setEdit({ ...edit, managerName: e.target.value })} /></label>
            <label className="text-xs text-gray-600">연락처<input className={input} inputMode="numeric" value={edit.phone ?? ""} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></label>
            <label className="text-xs text-gray-600">이메일<input className={input} type="email" value={edit.email ?? ""} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></label>
            <label className="text-xs text-gray-600">
              정산 방식
              <select className={input} value={edit.settleMethod ?? "INVOICE"} onChange={(e) => setEdit({ ...edit, settleMethod: e.target.value as Agency["settleMethod"] })}>
                <option value="INVOICE">계산서 발행</option>
                <option value="DONATION">기부 처리(공공기관 등)</option>
                <option value="OTHER">기타</option>
              </select>
            </label>
            <label className="flex items-end gap-2 pb-2 text-xs text-gray-700">
              <input type="checkbox" checked={edit.isActive !== false} onChange={(e) => setEdit({ ...edit, isActive: e.target.checked })} /> 사용 중(끄면 새 가입에 코드를 못 써요)
            </label>
            {d.mainChannel && (
              <label className="text-xs text-gray-600">{SELLER_SERVICE_NAME} 수수료 % (비우면 기본 {d.defaults.sellerdaRate}%)<input className={input} inputMode="decimal" value={edit.sellerdaRate ?? ""} onChange={(e) => setEdit({ ...edit, sellerdaRate: e.target.value as any })} /></label>
            )}
            <label className="text-xs text-gray-600">{MALL_NAME} 수수료 % (비우면 기본 {d.defaults.mallRate}%)<input className={input} inputMode="decimal" value={edit.mallRate ?? ""} onChange={(e) => setEdit({ ...edit, mallRate: e.target.value as any })} /></label>
            <span />
            <label className="text-xs text-gray-600">은행<input className={input} value={edit.bankName ?? ""} onChange={(e) => setEdit({ ...edit, bankName: e.target.value })} /></label>
            <label className="text-xs text-gray-600">계좌번호 {edit.accountMasked ? `(지금 ${edit.accountMasked} — 바꿀 때만 입력)` : ""}<input className={input} inputMode="numeric" value={edit.accountNumber ?? ""} onChange={(e) => setEdit({ ...edit, accountNumber: e.target.value })} /></label>
            <label className="text-xs text-gray-600">예금주<input className={input} value={edit.accountHolder ?? ""} onChange={(e) => setEdit({ ...edit, accountHolder: e.target.value })} /></label>
            <label className="text-xs text-gray-600 md:col-span-3">메모<input className={input} value={edit.memo ?? ""} onChange={(e) => setEdit({ ...edit, memo: e.target.value })} /></label>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className={`${btn} border border-gray-300 text-gray-700`} onClick={() => setEdit(null)}>취소</button>
            <button type="submit" className={`${btn} ${SOFT}`} disabled={busy} data-testid="agency-submit">저장</button>
          </div>
        </form>
      )}

      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="bg-gray-50 text-left text-xs text-gray-500">
            <tr>
              <th className="px-3 py-2">{AGENCY_LABEL}</th>
              <th className="px-3 py-2">가입 코드</th>
              <th className="px-3 py-2">소속 셀러</th>
              <th className="px-3 py-2">수수료</th>
              <th className="px-3 py-2">정산</th>
              <th className="px-3 py-2">로그인</th>
              <th className="px-3 py-2">관리</th>
            </tr>
          </thead>
          <tbody>
            {d.agencies.filter((a) => accountOf.get(a.id)?.status !== "PENDING" && accountOf.get(a.id)?.status !== "REJECTED").map((a) => (
              <tr key={a.id} className={`border-t border-gray-100 align-top ${a.isActive ? "" : "bg-gray-50 text-gray-400"}`} data-testid="agency-row">
                <td className="px-3 py-2.5">
                  <p className="font-semibold text-gray-900">{a.name}{!a.isActive && <span className="ml-1 rounded bg-gray-200 px-1.5 py-0.5 text-[10px] text-gray-600">쉬는 중</span>}{a.partnerName && <span className="ml-1 rounded bg-violet-50 px-1.5 py-0.5 text-[10px] text-violet-700" data-testid="agency-partner-badge">파트너 소속 · {a.partnerName}</span>}</p>
                  <p className="text-xs text-gray-500">{[a.managerName, a.phone, a.email].filter(Boolean).join(" · ") || "-"}</p>
                </td>
                <td className="px-3 py-2.5">
                  <b className="font-mono text-sm" style={{ color: ACCENT }}>{a.code}</b>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <button className={`${btn} border border-gray-300 text-gray-700`} onClick={() => copy(a.code)}>코드 복사</button>
                    <button className={`${btn} border border-gray-300 text-gray-700`} onClick={() => copy(`${origin}/mall/signup?mode=account&code=${a.code}`)}>{MALL_NAME} 가입 링크</button>
                    {(d.mainTag || d.mainChannel) && <button className={`${btn} border border-gray-300 text-gray-700`} onClick={() => copy(`${origin}/auth/register?for=business&role=SELLER&agency=${a.code}`)}>{SELLER_SERVICE_NAME} 셀러 가입 링크</button>}
                  </div>
                </td>
                <td className="px-3 py-2.5 text-xs">
                  {a.sellerCount}명
                  {/* 2026-12-08 K 라이브 박스: 에이전시 라이브 채널 동시 방송 수 */}
                  <div className="mt-1"><LiveHostLimit hostType="AGENCY" hostId={a.id} /></div>
                </td>
                <td className="px-3 py-2.5 text-xs">
                  {d.mainChannel && <p>{SELLER_SERVICE_NAME} {a.sellerdaRate ?? d.defaults.sellerdaRate}%{a.sellerdaRate == null ? " (기본)" : ""}</p>}
                  <p>{MALL_NAME} {a.mallRate ?? d.defaults.mallRate}%{a.mallRate == null ? " (기본)" : ""}</p>
                </td>
                <td className="px-3 py-2.5 text-xs">
                  <p>{SETTLE[a.settleMethod]}</p>
                  <p className={a.accountMasked ? "text-gray-500" : "text-amber-700"}>{a.accountMasked ? `${a.bankName ?? ""} ${a.accountMasked} ${a.accountHolder ?? ""}` : "계좌 없음"}</p>
                </td>
                <td className="px-3 py-2.5 text-xs">
                  {accountOf.get(a.id) ? (
                    <p className="text-emerald-700" data-testid="agency-login-linked">연결됨<br /><span className="text-gray-500">{accountOf.get(a.id)?.loginEmail}</span>{accountOf.get(a.id)?.occupation ? <><br /><span className="text-gray-500">하는 일: {accountOf.get(a.id)?.occupation}</span></> : null}{accountOf.get(a.id)?.bizNumber ? <><br /><span className="text-gray-500">사업자 {accountOf.get(a.id)?.bizNumber}</span></> : null}</p>
                  ) : d.loginReady ? (
                    <button
                      className={`${btn} border border-gray-300 text-gray-700`}
                      disabled={busy}
                      onClick={async () => {
                        const email = await appPrompt({ title: "로그인 계정 연결", message: `${a.name}이(가) ${AGENCY_LABEL} 화면에 로그인할 이메일이에요. 새 이메일이면 임시 비밀번호를 만들어 드려요(첫 로그인 때 바꿔요).`, placeholder: a.email || "agency@example.com", required: true });
                        if (!email || !email.trim()) return;
                        const j = await run({ action: "linkLogin", agencyId: a.id, email });
                        if (j) await appAlert(j.tempPassword ? `로그인 계정을 만들었어요.\n아이디: ${j.email}\n임시 비밀번호: ${j.tempPassword}\n\n${AGENCY_LABEL}에게 전달해 주세요. 첫 로그인 때 새 비밀번호로 바꿔요.` : `이미 있는 계정(${j.email})을 연결했어요.`);
                      }}
                      data-testid="agency-link-login"
                    >
                      로그인 계정 연결
                    </button>
                  ) : (
                    <span className="text-gray-400">로그인 없음</span>
                  )}
                </td>
                <td className="px-3 py-2.5">
                  <div className="flex flex-wrap gap-1">
                    <button className={`${btn} border border-gray-300 text-gray-700`} onClick={() => setEdit({ ...a, accountNumber: "" })} data-testid="agency-edit">수정</button>
                    <button
                      className={`${btn} border border-gray-300 text-gray-700`}
                      disabled={busy}
                      onClick={async () => (await appConfirm(`${a.name} 코드를 새로 만들까요? 지금 코드(${a.code})는 더 이상 쓸 수 없어요. 이미 소속된 셀러는 그대로예요.`)) && run({ action: "regenerate", id: a.id }, "새 코드를 만들었어요.")}
                    >
                      코드 다시 발급
                    </button>
                    <button className={`${btn} border border-gray-300 text-gray-700`} disabled={busy} onClick={() => run({ action: "save", ...a, accountNumber: undefined, isActive: !a.isActive })}>
                      {a.isActive ? "쉬게 하기" : "다시 사용"}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {d.agencies.length === 0 && <p className="py-8 text-center text-sm text-gray-500">아직 {AGENCY_LABEL}가 없어요. ‘{AGENCY_LABEL} 등록’을 눌러 주세요.</p>}
      </div>
      <p className="text-xs text-gray-500">
        셀러의 {AGENCY_LABEL}는 ‘셀러 관리’ 탭에서도 바꿀 수 있어요. {AGENCY_LABEL} 소속은 최고관리자만 바꿔요.
        {/* 2026-11-25 몰 가입 셀러·본 사이트 가입 셀러 모두 꼬리표를 붙일 수 있다 */}
        {" "}
        {MALL_NAME}에서 가입한 셀러와 {SELLER_SERVICE_NAME}에서 가입한 셀러 모두 {AGENCY_LABEL}를 붙일 수 있어요
        {d.mainChannel ? ` (수수료: ${SELLER_SERVICE_NAME} 매출 + ${MALL_NAME} 매출).` : ` (수수료는 ${MALL_NAME} 매출만 계산해요).`} {MALL_NAME} 매출은 카드 결제 수수료를 뺀 금액 기준이에요.
      </p>
    </section>
  );
}

type Seller = { userId: string; name: string; email: string | null; occupation: string | null; isTest: boolean; mallSales: number; mainSales: number };
type Row = Agency & { mainRecovered: number; mallRecovered: number; mainRemaining: number; mallRemaining: number; mallSales: number; mainSales: number; mallClawback?: number; mainClawback?: number; mallRateApplied: number; mainRateApplied: number; mallFee: number; mainFee: number; totalFee: number; payouts: { channel: string; amount: number; paidAt: string; memo: string | null }[]; sellers?: Seller[] };
type Report = { month: string; mainChannel: boolean; rows: Row[]; unassigned: number; ready: boolean };

function Settle({ d }: { d: ListResp }) {
  const { appAlert, appConfirm, appPrompt } = useAppDialog();
  const [month, setMonth] = useState(lastMonth());
  const [rep, setRep] = useState<Report | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    setRep(null);
    try {
      const r = await fetch(`/api/admin/agencies?report=${month}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "불러오지 못했어요.");
      setRep(j);
      setErr("");
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [month]);
  useEffect(() => {
    load();
  }, [load]);
  const isPast = month < d.thisMonth;
  const paid = (r: Row, ch: string) => r.payouts.find((p) => p.channel === ch);
  const mark = async (r: Row, ch: "SELLERDA" | "MALL") => {
    const amount = ch === "MALL" ? r.mallFee : r.mainFee;
    if (!(await appConfirm(amount === 0 ? `${r.name} ${month} 수수료를 환불액과 상계하고 지급액 0원으로 확정할까요?` : `${r.name} ${month} ${ch === "MALL" ? MALL_NAME : SELLER_SERVICE_NAME} 수수료 ${won(amount)}을 입금 완료로 표시할까요?\n실제 입금(계산서·기부 등)은 따로 처리해 주세요.`))) return;
    const memo = await appPrompt({ message: "메모(선택) — 예) 계산서 번호, 입금일", placeholder: "" });
    setBusy(true);
    try {
      await api({ action: "paid", agencyId: r.id, month, channel: ch, memo: memo ?? "" });
      await load();
    } catch (e) {
      await appAlert((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const unmark = async (r: Row, ch: string) => {
    if (!(await appConfirm(`${r.name} ${month} 정산 확정 표시를 취소할까요?`))) return;
    setBusy(true);
    try {
      await api({ action: "unpaid", agencyId: r.id, month, channel: ch });
      await load();
    } catch (e) {
      await appAlert((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const csv = () => {
    if (!rep) return;
    const head = [AGENCY_LABEL, "코드", "소속 셀러", ...(rep.mainChannel ? [`${SELLER_SERVICE_NAME} 매출`, `${SELLER_SERVICE_NAME} 현재 설정 요율`, `${SELLER_SERVICE_NAME} 수수료`] : []), `${MALL_NAME} 매출`, `${MALL_NAME} 현재 설정 요율`, `${MALL_NAME} 수수료`, "합계", "정산 방식", "입금"];
    const rows = rep.rows.map((r) => [r.name, r.code, r.sellerCount, ...(rep.mainChannel ? [Math.round(r.mainSales), r.mainRateApplied, r.mainFee] : []), Math.round(r.mallSales), r.mallRateApplied, r.mallFee, r.totalFee, SETTLE[r.settleMethod], r.payouts.length ? "입금 완료" : "미입금"]);
    const esc = (v: unknown) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const blob = new Blob(["﻿" + [head, ...rows].map((x) => x.map(esc).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${AGENCY_LABEL}_정산_${month}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const total = rep ? rep.rows.reduce((a, r) => a + r.totalFee, 0) : 0;

  return (
    <section className="space-y-3" data-testid="agency-settle">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 bg-white p-2.5 text-sm">
        <span className="pl-1 font-semibold text-gray-700">정산 월</span>
        <MonthStepper value={month} max={d.thisMonth} onChange={setMonth} />
        <button className={`${btn} border border-gray-300 text-gray-700`} onClick={csv} disabled={!rep}>엑셀(CSV) 받기</button>
        {rep && <span className="ml-auto text-xs text-gray-600">{AGENCY_LABEL} 수수료 합계 <b style={{ color: ACCENT }}>{won(total)}</b></span>}
      </div>
      <p className="text-xs leading-relaxed text-gray-500">
        매출 기준: 결제 완료 주문(그달 결제일), 취소·환불·반품 제외, 부분취소·배송비 차감{rep?.mainChannel ? ` · ${SELLER_SERVICE_NAME} = 본사 공급 상품의 라이브 판매(카드 주문서·셀러 직접 상품·파트너 직접 소싱 상품 제외)` : ""} · {MALL_NAME} = 셀러 쿠폰·코드로 들어온 크루 구매(할인 후 상품 금액). 테스트 계정 셀러는 빼요.
        {!isPast && " 이번 달은 아직 매출이 바뀌어서 입금 완료 표시는 다음 달부터 할 수 있어요."}
      </p>
      {err && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{err}</p>}
      {!rep && !err && <p className="py-8 text-center text-sm text-gray-500">불러오는 중…</p>}
      {rep && (
        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="bg-gray-50 text-left text-xs text-gray-500">
              <tr>
                <th className="px-3 py-2">{AGENCY_LABEL}</th>
                <th className="px-3 py-2">소속 셀러</th>
                {rep.mainChannel && <th className="px-3 py-2">{SELLER_SERVICE_NAME} 매출 → 수수료</th>}
                <th className="px-3 py-2">{MALL_NAME} 매출 → 수수료</th>
                <th className="px-3 py-2">합계</th>
                <th className="px-3 py-2">입금</th>
              </tr>
            </thead>
            <tbody>
              {rep.rows.map((r) => (
                <Fragment key={r.id}>
                  <tr className="border-t border-gray-100 align-top" data-testid="settle-row">
                    <td className="px-3 py-2.5">
                      <button className="text-left font-semibold text-gray-900 hover:underline" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}>
                        {open === r.id ? "▾" : "▸"} {r.name}
                      </button>
                      {(r as { partnerName?: string | null }).partnerName && (
                        <p className="text-[11px] text-violet-700">파트너 소속 · {(r as { partnerName?: string | null }).partnerName} — 소속 파트너 정산 몫에서 지급(출금 요청 화면에서 처리)</p>
                      )}
                      <p className="text-xs text-gray-500">{SETTLE[r.settleMethod]} · {r.accountMasked ? `${r.bankName ?? ""} ${r.accountMasked}` : "계좌 없음"}</p>
                    </td>
                    <td className="px-3 py-2.5 text-xs">{r.sellerCount}명</td>
                    {rep.mainChannel && (
                      <td className="px-3 py-2.5 text-xs">
                        매출 {won(r.mainSales)} · 지급 <b>{won(r.mainFee)}</b>
                        {r.mainRecovered > 0 && <small className="block">환불 수수료 상계 {won(r.mainRecovered)}</small>}
                        {r.mainRemaining > 0 && <small className="block">다음 정산 차감 예정 {won(r.mainRemaining)}</small>}
                      </td>
                    )}
                    <td className="px-3 py-2.5 text-xs">
                      매출 {won(r.mallSales)} · 지급 <b>{won(r.mallFee)}</b>
                        {r.mallRecovered > 0 && <small className="block">환불 수수료 상계 {won(r.mallRecovered)}</small>}
                        {r.mallRemaining > 0 && <small className="block">다음 정산 차감 예정 {won(r.mallRemaining)}</small>}
                    </td>
                    <td className="px-3 py-2.5 text-sm font-bold" style={{ color: ACCENT }}>{won(r.totalFee)}</td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-col gap-1">
                        {(rep.mainChannel ? (["SELLERDA", "MALL"] as const) : (["MALL"] as const)).map((ch) => {
                          const p = paid(r, ch);
                          const amount = ch === "MALL" ? r.mallFee : r.mainFee;
                          const label = ch === "MALL" ? MALL_NAME : SELLER_SERVICE_NAME;
                          return p ? (
                            <span key={ch} className="flex flex-wrap items-center gap-1 text-xs text-emerald-700">
                              ✓ {label} {won(p.amount)} 입금 완료 ({new Date(p.paidAt).toLocaleDateString("ko-KR")}){p.memo ? ` · ${p.memo}` : ""}
                              {p.amount !== amount && <span className="text-amber-700">(지금 계산 {won(amount)})</span>}
                              <button className="text-[11px] text-gray-500 underline" disabled={busy} onClick={() => unmark(r, ch)}>취소</button>
                            </span>
                          ) : (
                            <button key={ch} className={`${btn} border border-gray-300 text-gray-700`} disabled={busy || !isPast || (amount <= 0 && !(ch === "MALL" ? r.mallRecovered : r.mainRecovered))} onClick={() => mark(r, ch)} data-testid={`paid-${ch}`}>
                              {label} {amount ? "입금 완료" : "상계 확정"}
                            </button>
                          );
                        })}
                      </div>
                    </td>
                  </tr>
                  {open === r.id && (
                    <tr className="bg-gray-50/60">
                      <td colSpan={rep.mainChannel ? 6 : 5} className="px-3 py-2">
                        {(r.sellers ?? []).length === 0 ? (
                          <p className="py-2 text-xs text-gray-500">소속 셀러가 없어요.</p>
                        ) : (
                          <table className="w-full text-xs">
                            <thead className="text-gray-500"><tr><th className="py-1 text-left font-medium">셀러</th><th className="text-left font-medium">직업군</th>{rep.mainChannel && <th className="text-right font-medium">{SELLER_SERVICE_NAME} 매출</th>}<th className="text-right font-medium">{MALL_NAME} 매출</th></tr></thead>
                            <tbody>
                              {(r.sellers ?? []).map((s) => (
                                <tr key={s.userId} className="border-t border-gray-100">
                                  <td className="py-1">{s.name || s.email}{s.isTest && <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] text-amber-800">테스트(제외)</span>}</td>
                                  <td>{s.occupation ?? "-"}</td>
                                  {rep.mainChannel && <td className="text-right">{won(s.mainSales)}</td>}
                                  <td className="text-right">{won(s.mallSales)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
          {rep.rows.length === 0 && <p className="py-8 text-center text-sm text-gray-500">등록된 {AGENCY_LABEL}가 없어요.</p>}
        </div>
      )}
      {rep && <p className="text-[11px] text-gray-400">{AGENCY_LABEL} 없이 가입한 셀러 약 {rep.unassigned}명은 정산 대상이 아니에요.</p>}
    </section>
  );
}
