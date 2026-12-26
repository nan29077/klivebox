"use client";
// 구매 회원 가입 단계 (2026-11-28, K 라이브 박스): ① 셀러 선택(필수, 1명 = 구독·메인 셀러) → ② 배송지 확인 → ③ 가입 완료
//  - 셀러 링크·샵에서 들어오면 그 셀러가 미리 선택된다(바꿀 수 있음).
//  - 메인 셀러가 없는 기존 구매 회원도 로그인하면 이 화면을 한 번 거친다(건너뛰기 없음).
//  - 배송지: 간편로그인(카카오)에 저장된 주소가 있으면 불러와 "이 주소를 배송지로 쓸게요"라고 묻는다(셀러샵 가입과 같은 방식).
//    없으면 입력 화면(지금 건너뛰고 첫 주문 때 입력해도 됨). 이미 배송지가 있으면 이 단계는 넘어간다.
//  - 2026-12-15 셀러 링크(라이브 방송·셀러샵·추천 링크)로 들어온 구매자는 셀러 선택 없이 그 셀러로 자동 구독(팬 가입)하고
//    배송지 확인(바로 입력 또는 '다음에 하기')만 거쳐 보던 화면으로 돌아간다. 그 셀러를 구독할 수 없으면 지금처럼 직접 고른다.
//  - 구독만으로는 할인이 없다 — 구독한 셀러가 보내는 쿠폰·추천 링크로 들어와야 특별가(안내 문구로 분명히 알린다).
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Home, MapPin, Phone, Search, User } from "lucide-react";
import BrandLogo from "@/components/shared/BrandLogo";
import SellerPicker, { type PickSeller } from "@/components/buyer/SellerPicker";
import { useAppDialog } from "@/components/shared/AppDialog";

type Shop = { id: string; shopName: string; slug: string };
type Onb = { loggedIn: boolean; providers?: string[]; role?: string; isAgency?: boolean; needsSeller?: boolean; ready?: boolean; entrySeller?: Shop | null; mySeller?: Shop | null };
type Addr = { name: string; phone: string; zipCode: string; address1: string; address2: string };
// 사이트 안 주소만(바깥 주소로 튕기지 않게): "/"로 시작, "//"·역슬래시·줄바꿈 없음
const safeNext = (v: string | null | undefined) => (v && /^\/(?![\/\\])[^\\\r\n]*$/.test(v) && !v.startsWith("/welcome") ? v : null);
const fmtPhone = (v: string) => {
  const d = v.replace(/\D/g, "").slice(0, 11);
  if (d.length < 4) return d;
  if (d.length < 8) return `${d.slice(0, 3)}-${d.slice(3)}`;
  return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
};

export default function WelcomeFlow({ sellerRef, next }: { sellerRef: string | null; next: string | null }) {
  const router = useRouter();
  const { appAlert } = useAppDialog();
  const [onb, setOnb] = useState<Onb | null>(null);
  const [step, setStep] = useState<"seller" | "address" | "done">("seller");
  const [busy, setBusy] = useState(false);
  const [chosen, setChosen] = useState<{ shopName: string; slug: string } | null>(null);
  // 셀러 링크로 들어와 자동 구독한 경우: 배송지 단계 뒤 완료 화면 없이 보던 화면으로 돌아간다
  const [auto, setAuto] = useState(false);
  const [joining, setJoining] = useState<string | null>(null);
  const goNext = safeNext(next);

  useEffect(() => {
    (async () => {
      const q = sellerRef ? `?${new URLSearchParams({ ref: sellerRef })}` : "";
      const r: Onb = await fetch(`/api/me/onboarding${q}`, { cache: "no-store" }).then((x) => x.json()).catch(() => ({ loggedIn: false }));
      if (!r.loggedIn) {
        const back = `/welcome?${new URLSearchParams({ ...(sellerRef ? { seller: sellerRef } : {}), ...(goNext ? { next: goNext } : {}) })}`;
        router.replace(`/auth/login?callbackUrl=${encodeURIComponent(back)}`);
        return;
      }
      if (r.isAgency) return router.replace("/agency");
      if (r.role !== "BUYER") return router.replace(goNext ?? "/");
      // 이미 메인 셀러가 있으면(또는 구독 기능 준비 전이면) 가입 단계를 다시 하지 않는다
      if (!r.needsSeller) return router.replace(goNext ?? "/");
      // 셀러 링크로 들어왔으면 셀러 선택 없이 그 셀러로 자동 구독
      if (r.entrySeller) {
        setJoining(r.entrySeller.shopName);
        const ok = await fetch("/api/subscription", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sellerId: r.entrySeller.id }) })
          .then((x) => x.ok)
          .catch(() => false);
        setJoining(null);
        if (ok) {
          setChosen({ shopName: r.entrySeller.shopName, slug: r.entrySeller.slug });
          setAuto(true);
          setStep("address");
        }
      }
      setOnb(r);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!onb)
    return (
      <div className="flex min-h-[60vh] items-center justify-center text-sm text-gray-400" data-testid={joining ? "welcome-auto-joining" : undefined}>
        {joining ? `${joining} 셀러 팬으로 가입하고 있어요…` : "잠시만 기다려 주세요…"}
      </div>
    );

  return (
    <div className="min-h-screen bg-white">
      <header className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
        <BrandLogo className="h-7 w-auto" />
        <Steps step={step} />
      </header>
      <main className="mx-auto max-w-6xl px-4">
        {step === "seller" && (
          <SellerPicker
            title="원하는 셀러를 선택해 가입하세요"
            subtitle={
              <>
                메인 셀러는 <b className="text-gray-800">1명</b>만 고를 수 있고, 가입한 뒤에도 바꿀 수 있어요.
                <br className="hidden sm:block" /> 구독한 셀러가 보내는 쿠폰·추천 링크로 들어오면 특별가로 살 수 있어요.
              </>
            }
            initialRef={sellerRef}
            busy={busy}
            confirmLabel={(s) => (s ? `${s.shopName} 셀러로 가입하기` : "셀러를 선택해 주세요")}
            onConfirm={async (s: PickSeller) => {
              setBusy(true);
              try {
                const r = await fetch("/api/subscription", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sellerId: s.id }) });
                const j = await r.json().catch(() => ({}));
                if (!r.ok) throw new Error(j.error || "구독하지 못했어요. 잠시 후 다시 시도해 주세요.");
                setChosen({ shopName: s.shopName, slug: s.slug });
                setStep("address");
                window.scrollTo({ top: 0 });
              } catch (e) {
                await appAlert((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          />
        )}
        {step === "address" && (
          <AddressStep
            shopName={chosen?.shopName ?? ""}
            providers={onb.providers ?? []}
            onDone={() => (auto ? router.replace(goNext ?? (chosen ? `/shop/${chosen.slug}` : "/")) : setStep("done"))}
          />
        )}
        {step === "done" && (
          <section className="mx-auto max-w-md py-10 text-center" data-testid="welcome-done">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-brand-50"><Check className="h-8 w-8 text-brand-600" /></div>
            <h1 className="mt-4 text-[22px] font-bold text-gray-900">가입을 마쳤어요</h1>
            <p className="mt-2 text-sm leading-relaxed text-gray-600">
              <b className="text-gray-900">{chosen?.shopName}</b> 셀러를 구독했어요.
              <br />
              셀러가 보내는 쿠폰·추천 링크로 들어오면 특별가로 살 수 있어요.
            </p>
            <div className="mt-6 grid gap-2">
              <button onClick={() => router.replace(goNext ?? (chosen ? `/shop/${chosen.slug}` : "/"))} className="h-[52px] rounded-2xl bg-gray-900 text-[15px] font-bold text-white" data-strong data-testid="welcome-start">
                {goNext ? "계속하기" : `${chosen?.shopName ?? "셀러"} 샵 가기`}
              </button>
              <button onClick={() => router.replace("/my")} className="h-12 rounded-2xl bg-gray-100 text-sm font-semibold text-gray-700">마이페이지</button>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

function Steps({ step }: { step: "seller" | "address" | "done" }) {
  const idx = step === "seller" ? 0 : step === "address" ? 1 : 2;
  return (
    <ol className="flex items-center gap-1.5 text-[11px] font-semibold" aria-label="가입 단계">
      {["셀러 선택", "배송지", "완료"].map((l, i) => (
        <li key={l} className={`flex items-center gap-1 rounded-full px-2 py-1 ${i === idx ? "bg-gray-900 text-white" : i < idx ? "bg-brand-50 text-brand-700" : "bg-gray-100 text-gray-400"}`}>
          {i < idx ? <Check className="h-3 w-3" /> : <span>{i + 1}</span>}
          <span className={i === idx ? "" : "hidden sm:inline"}>{l}</span>
        </li>
      ))}
    </ol>
  );
}

function AddressStep({ shopName, providers, onDone }: { shopName: string; providers: string[]; onDone: () => void }) {
  const [mode, setMode] = useState<"loading" | "confirm" | "form">("loading");
  const [form, setForm] = useState<Addr>({ name: "", phone: "", zipCode: "", address1: "", address2: "" });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  // 카카오 간편로그인 계정이면 "카카오에 저장된 주소", 이메일 가입 때 직접 적은 주소면 "가입할 때 입력한 주소"
  const source = providers.includes("kakao") ? "카카오에 저장된 주소" : providers.length ? "간편로그인에 저장된 주소" : "가입할 때 입력한 주소";

  useEffect(() => {
    (async () => {
      try {
        const [a, p] = await Promise.all([
          fetch("/api/addresses", { cache: "no-store" }).then((r) => r.json()).catch(() => ({ addresses: [] })),
          fetch("/api/user/profile", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        ]);
        // 이미 배송지가 있으면 이 단계는 넘어간다
        if ((a?.addresses ?? []).length > 0) return onDone();
        setForm({ name: p?.name ?? "", phone: p?.phone ? fmtPhone(p.phone) : "", zipCode: p?.zipCode ?? "", address1: p?.address1 ?? "", address2: p?.address2 ?? "" });
        // 카카오 간편로그인은 배송지(동의한 경우)를 받아 온다 → 확인 화면. 네이버는 주소를 주지 않아 입력 화면
        setMode(p?.address1 ? "confirm" : "form");
      } catch {
        setMode("form");
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openPostcode = () => {
    const run = () =>
      new (window as any).daum.Postcode({
        oncomplete(data: any) {
          setForm((f) => ({ ...f, zipCode: data.zonecode, address1: data.roadAddress || data.jibunAddress }));
        },
      }).open();
    if ((window as any).daum?.Postcode) return run();
    const s = document.createElement("script");
    s.src = "https://t1.daumcdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js";
    s.onload = run;
    document.head.appendChild(s);
  };

  const save = async () => {
    setErr("");
    if (!form.name.trim()) return setErr("받는 분 이름을 입력해 주세요.");
    if (form.phone.replace(/\D/g, "").length < 10) return setErr("연락처를 입력해 주세요.");
    if (!form.address1.trim()) return setErr("주소를 검색해 주세요.");
    setSaving(true);
    try {
      const r = await fetch("/api/addresses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: form.name.trim(), phone: form.phone.replace(/\D/g, ""), zipCode: form.zipCode || null, address1: form.address1.trim(), address2: form.address2.trim() || null, isDefault: true }),
      });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        throw new Error(j.error || "저장하지 못했어요.");
      }
      onDone();
    } catch (e) {
      setErr((e as Error).message);
      setSaving(false);
    }
  };

  if (mode === "loading") return <p className="py-16 text-center text-sm text-gray-400">배송지를 확인하고 있어요…</p>;

  return (
    <section className={`mx-auto max-w-md pt-4 lg:pb-10 ${mode === "confirm" ? "pb-48" : "pb-32"}`} data-testid={mode === "confirm" ? "welcome-address-confirm" : "welcome-address-form"}>
      <h1 className="text-[20px] font-bold tracking-[-0.02em] text-gray-900">배송지 확인</h1>
      {shopName && <p className="mt-1 text-[13px] text-gray-500" data-testid="welcome-joined-seller">{shopName} 셀러 팬으로 가입했어요. 마지막으로 배송지를 확인해 주세요.</p>}
      {mode === "confirm" ? (
        <>
          <div className="mt-4 rounded-2xl border border-brand-100 bg-brand-50 px-4 py-3">
            <p className="text-[14px] font-bold text-brand-800">{source}를 배송지로 사용할게요</p>
            <p className="mt-0.5 text-[12px] text-brand-700/80">다른 곳에서 받으시려면 ‘다른 주소 입력’을 눌러 주세요.</p>
          </div>
          <div className="mt-3 divide-y divide-gray-100 rounded-2xl border border-gray-100">
            <Row icon={<User className="h-4 w-4" />} label="받는 분" value={form.name || "-"} />
            <Row icon={<Phone className="h-4 w-4" />} label="연락처" value={form.phone || "-"} />
            <Row icon={<Home className="h-4 w-4" />} label="주소" value={`${form.zipCode ? `(${form.zipCode}) ` : ""}${form.address1}${form.address2 ? ` ${form.address2}` : ""}`} />
          </div>
          {err && <p className="mt-3 text-[13px] text-red-500">{err}</p>}
          <div className="fixed inset-x-0 bottom-0 z-30 grid gap-2 border-t border-gray-100 bg-white px-4 pb-[calc(env(safe-area-inset-bottom)+12px)] pt-3 lg:static lg:mt-5 lg:border-0 lg:p-0">
            <button onClick={save} disabled={saving} className="h-[52px] rounded-2xl bg-gray-900 text-[15px] font-bold text-white disabled:opacity-60" data-strong data-testid="welcome-address-use">{saving ? "저장 중…" : "이 주소로 사용"}</button>
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => setMode("form")} className="h-12 rounded-2xl bg-gray-100 text-sm font-semibold text-gray-700" data-testid="welcome-address-change">다른 주소 입력</button>
              <button onClick={onDone} disabled={saving} className="h-12 rounded-2xl bg-gray-100 text-sm font-semibold text-gray-700 disabled:opacity-60" data-testid="welcome-address-later">다음에 하기</button>
            </div>
            <p className="text-center text-[11px] text-gray-400">배송지는 마이페이지 배송지 관리나 첫 주문 때 넣으셔도 돼요.</p>
          </div>
        </>
      ) : (
        <>
          <div className="mt-4 rounded-2xl border border-brand-100 bg-brand-50 px-4 py-3">
            <p className="text-[14px] font-bold text-brand-800">배송지를 입력해 주세요</p>
            <p className="mt-0.5 text-[12px] text-brand-700/80">지금 안 하셔도 괜찮아요. 마이페이지 배송지 관리나 첫 주문 때 입력하실 수 있어요.</p>
          </div>
          <div className="mt-3 space-y-2.5">
            <Field icon={<User className="h-4 w-4" />}><input className="h-12 flex-1 bg-transparent text-[15px] outline-none" placeholder="받는 분 이름" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field icon={<Phone className="h-4 w-4" />}><input className="h-12 flex-1 bg-transparent text-[15px] outline-none" type="tel" inputMode="numeric" placeholder="연락처 (010-0000-0000)" value={form.phone} onChange={(e) => setForm({ ...form, phone: fmtPhone(e.target.value) })} /></Field>
            <div className="flex gap-2">
              <Field icon={<MapPin className="h-4 w-4" />}><input className="h-12 flex-1 cursor-pointer bg-transparent text-[15px] outline-none" placeholder="주소 검색" readOnly value={form.address1} onClick={openPostcode} /></Field>
              <button type="button" onClick={openPostcode} className="flex shrink-0 items-center gap-1 rounded-2xl bg-brand-100 px-4 text-[13px] font-bold text-brand-700"><Search className="h-4 w-4" /> 검색</button>
            </div>
            {form.address1 && <Field icon={<Home className="h-4 w-4" />}><input className="h-12 flex-1 bg-transparent text-[15px] outline-none" placeholder="상세 주소 (동·호수 등)" value={form.address2} onChange={(e) => setForm({ ...form, address2: e.target.value })} /></Field>}
          </div>
          {err && <p className="mt-3 text-[13px] text-red-500">{err}</p>}
          <div className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-2 gap-2 border-t border-gray-100 bg-white px-4 pb-[calc(env(safe-area-inset-bottom)+12px)] pt-3 lg:static lg:mt-5 lg:border-0 lg:p-0">
            <button onClick={onDone} className="h-[52px] rounded-2xl bg-gray-100 text-sm font-semibold text-gray-700" data-testid="welcome-address-later">다음에 하기</button>
            <button onClick={save} disabled={saving} className="h-[52px] rounded-2xl bg-gray-900 text-[15px] font-bold text-white disabled:opacity-60" data-strong data-testid="welcome-address-save">{saving ? "저장 중…" : "배송지 저장"}</button>
          </div>
        </>
      )}
    </section>
  );
}

function Row({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500">{icon}</span>
      <span className="w-14 shrink-0 text-[12px] text-gray-400">{label}</span>
      <span className="min-w-0 flex-1 break-words text-[14px] font-medium text-gray-800">{value}</span>
    </div>
  );
}
function Field({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return <div className="flex min-w-0 flex-1 items-center gap-2 rounded-2xl border border-gray-200 px-3.5 text-brand-400 focus-within:border-brand-400 [&_input]:min-w-0 [&_input]:text-gray-900">{icon}{children}</div>;
}
