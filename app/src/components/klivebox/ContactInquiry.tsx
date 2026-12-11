"use client";

import Link from "next/link";
import { CheckCircle2, Copy, MessageCircle, Search, Send } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { siteImage } from "@/lib/klivebox/siteImagery";
import type { InquiryMessage } from "@/lib/inquiryInbox";

const topics = ["셀러 입점", "라이브 커머스", "공동구매 운영", "주문·배송", "계정·이용 문의"];
const field = "w-full rounded-xl border border-[#cfcdbd] bg-white px-3 py-2.5 text-sm leading-6 text-[#263b2f]";
const inquiryPath = "/api/public/inquiry";

export default function ContactInquiry({ compact = false }: { compact?: boolean }) {
  const request = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<{ id: string; code: string } | null>(null);
  const [copyMessage, setCopyMessage] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current) return;
    const data = new FormData(event.currentTarget);
    const subject = String(data.get("subject") ?? "").trim();
    const message = String(data.get("message") ?? "").trim();
    if (!subject || !message) {
      setError("제목과 문의 내용을 입력해 주세요.");
      return;
    }
    request.current = true;
    setPending(true);
    setError("");
    try {
      const response = await fetch(inquiryPath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: data.get("name"), email: data.get("email"), category: data.get("category"),
          message: subject + "\n\n" + message,
          pagePath: window.location.pathname,
        }),
      });
      const result = await response.json();
      if (!response.ok || typeof result.id !== "string" || typeof result.receiptToken !== "string") {
        throw new Error(result.error || "문의가 접수되지 않았습니다. 다시 시도해 주세요.");
      }
      setReceipt({ id: result.id, code: `${result.id}.${result.receiptToken}` });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "문의가 접수되지 않았습니다. 다시 시도해 주세요.");
    } finally {
      request.current = false;
      setPending(false);
    }
  }

  async function copyReceipt(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopyMessage("접수 코드를 복사했습니다.");
    } catch {
      setCopyMessage("위 접수 코드를 선택해 복사해 주세요.");
    }
  }

  return <div className="space-y-4 text-[#263b2f]">
    {compact ? <p className="text-sm leading-6">운영팀이 접수된 문의를 확인하고 답변합니다. 로그인하고 접수하면 답변 알림을 받을 수 있어요.</p> : <div className="overflow-hidden rounded-2xl bg-[#f3ebdd]">
      <img src={siteImage("packing", true)} width={336} height={189} alt="" className="aspect-[3/1] w-full object-cover object-right"/>
      <div className="p-4"><MessageCircle size={19} aria-hidden="true"/><h3 className="mt-1 text-lg font-bold">어떤 도움이 필요하세요?</h3>
        <p className="mt-1 text-sm">문의 유형과 상황을 알려 주시면 운영팀이 확인합니다. 로그인한 계정으로 접수하면 답변 알림을 받을 수 있어요.</p>
      </div>
    </div>}
    {receipt ? <div className="rounded-2xl border bg-[#e9f2e5] p-4 text-sm" role="status">
      <CheckCircle2 size={21} aria-hidden="true"/><p className="mt-1 font-bold">문의가 접수되었습니다.</p>
      <p className="mt-1 break-all">접수번호 {receipt.id}</p>
      <p className="mb-2 mt-2">접수 코드를 보관하면 로그인 없이도 답변을 조회할 수 있습니다.</p>
      <div className="flex items-center gap-2">
        <input className={`${field} min-w-0`} aria-label="발급된 접수 코드" value={receipt.code} readOnly onFocus={(event)=>event.currentTarget.select()}/>
        <button type="button" className="rounded-lg p-2 hover:bg-white" aria-label="접수 코드 복사" onClick={()=>copyReceipt(receipt.code)}><Copy size={18} aria-hidden="true"/></button>
      </div>
      {copyMessage && <p className="mt-1" role="status">{copyMessage}</p>}
      <button type="button" className="mt-3 underline" onClick={()=>{setReceipt(null);setCopyMessage("");}}>새 문의 작성</button>
    </div> : <form onSubmit={submit} className="space-y-3 rounded-2xl border bg-[#faf8f0] p-4">
      <label className="block text-sm font-semibold">문의 유형<select name="category" className={field} defaultValue="계정·이용 문의">{topics.map(topic=><option key={topic}>{topic}</option>)}</select></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-semibold">이름<input className={field} name="name" autoComplete="name" required maxLength={100}/></label>
        <label className="block text-sm font-semibold">이메일<input className={field} type="email" name="email" autoComplete="email" required maxLength={254}/></label>
      </div>
      <label className="block text-sm font-semibold">제목<input className={field} name="subject" required maxLength={90}/></label>
      <label className="block text-sm font-semibold">문의 내용<textarea className={field} name="message" rows={5} required maxLength={3800}/></label>
      <p className="text-xs leading-5 text-[#546459]">주문 관련 문의라면 주문번호를 적어 주세요. 비밀번호나 결제 카드 정보는 입력하지 마세요.</p>
      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
      <button type="submit" disabled={pending} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#254737] px-4 text-sm font-bold text-white disabled:opacity-60">
        <Send size={16} aria-hidden="true"/>{pending ? "접수 중" : "문의 접수하기"}
      </button>
    </form>}
    <InquiryLookup receiptCode={receipt?.code}/>
    {!compact && <Link href="/support/faq" className="text-sm font-semibold underline">자주 묻는 질문 보기</Link>}
  </div>;
}

type InquiryReply = { status: string; message: string; conversation: InquiryMessage[] };

export function InquiryLookup({ receiptCode, standalone = false }: { receiptCode?: string; standalone?: boolean }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [reply, setReply] = useState<InquiryReply | null>(null);
  const [credentials, setCredentials] = useState<{ id: string; token: string } | null>(null);
  const [followUp, setFollowUp] = useState("");
  const [followUpStatus, setFollowUpStatus] = useState("");

  async function lookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setReply(null);
    setError("");
    setFollowUp("");
    setFollowUpStatus("");
    const code = String(new FormData(event.currentTarget).get("receiptCode") ?? "").trim();
    const match = /^([A-Za-z0-9_-]{1,80})\.([A-Za-z0-9_-]{32,96})$/.exec(code);
    if (!match) {
      setError("접수할 때 발급받은 코드를 입력해 주세요.");
      return;
    }
    setPending(true);
    try {
      const response = await fetch(`${inquiryPath}?id=${encodeURIComponent(match[1])}`, {
        headers: { "x-inquiry-receipt": match[2] },
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "답변을 불러오지 못했습니다.");
      setCredentials({ id: match[1], token: match[2] });
      setReply(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "답변을 불러오지 못했습니다.");
    } finally {
      setPending(false);
    }
  }

  async function sendFollowUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!credentials || !followUp.trim() || pending) return;
    setPending(true);
    setError("");
    setFollowUpStatus("");
    try {
      const response = await fetch(inquiryPath, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "x-inquiry-receipt": credentials.token },
        body: JSON.stringify({ id: credentials.id, action: "follow-up", message: followUp }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "추가 문의를 접수하지 못했습니다.");
      setReply(result);
      setFollowUp("");
      setFollowUpStatus("추가 문의가 접수되었습니다.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "추가 문의를 접수하지 못했습니다.");
    } finally {
      setPending(false);
    }
  }

  const content = <>
    <form onSubmit={lookup} className="mt-3 space-y-2">
      <label className="block font-semibold">접수 코드<input key={receiptCode} defaultValue={receiptCode} name="receiptCode" className={field} autoComplete="off" spellCheck={false} maxLength={177} required/></label>
      <button type="submit" disabled={pending} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#254737] px-3 font-bold text-white disabled:opacity-60"><Search size={16} aria-hidden="true"/>{pending ? "조회 중" : "조회하기"}</button>
    </form>
    {reply && <div className="mt-3 space-y-3">
      <p className="font-semibold" role="status">{reply.status === "replied" ? "답변 완료" : "운영팀 확인 중"}</p>
      <ol aria-label="문의 대화" className="space-y-2">
        <li className="rounded-xl bg-[#f3ebdd] p-3"><strong>처음 남긴 문의</strong><p className="mt-1 whitespace-pre-wrap break-words">{reply.message}</p></li>
        {reply.conversation.map((entry) => <li key={entry.id} className={`rounded-xl p-3 ${entry.sender === "support" ? "bg-[#e9f2e5]" : "bg-[#f3ebdd]"}`}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-2">
            <strong>{entry.sender === "support" ? "운영팀 답변" : "추가 문의"}</strong>
            <time dateTime={entry.createdAt} className="text-xs text-[#546459]">{new Date(entry.createdAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "short" })}</time>
          </div>
          <p className="mt-1 whitespace-pre-wrap break-words">{entry.text}</p>
        </li>)}
      </ol>
      <form onSubmit={sendFollowUp} className="space-y-2">
        <label className="block font-semibold">추가 문의<textarea className={field} name="followUp" rows={3} maxLength={3800} required value={followUp} onChange={(event) => setFollowUp(event.target.value)}/></label>
        <button type="submit" disabled={pending} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#254737] px-3 font-bold text-white disabled:opacity-60"><Send size={16} aria-hidden="true"/>추가 문의 보내기</button>
      </form>
      {followUpStatus && <p role="status">{followUpStatus}</p>}
    </div>}
    {error && <p className="mt-2 text-red-700" role="alert">{error}</p>}
  </>;
  return standalone ? <div className="text-sm">{content}</div> : <details className="rounded-2xl border bg-white p-4 text-sm">
    <summary className="cursor-pointer font-semibold">문의 상태 및 답변 조회</summary>
    {content}
  </details>;
}
