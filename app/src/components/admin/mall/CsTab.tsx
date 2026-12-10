"use client";

import { useState } from "react";
import { api, Badge, Btn, Card, dt, ErrorNote, Field, inputCls, Modal, useResource } from "./shared";
import { MALL_CS_STATUS_LABEL, MALL_CS_TYPE_LABEL, MALL_ORDER_STATUS_LABEL } from "@/lib/mall/orderView";

type Req = { id: string; type: string; title: string; content: string; status: string; adminMemo: string | null; izbeauRef: string | null; createdAt: string; order: { orderNumber: string; status: string; externalOrderNo: string | null } | null; user: { name: string; phone: string | null } | null };

export default function CsTab() {
  const [status, setStatus] = useState("RECEIVED");
  const { data, error, reload } = useResource<{ requests: Req[] }>("cs", { status });
  const [open, setOpen] = useState<Req | null>(null);
  return (
    <div className="space-y-4">
      <ErrorNote error={error} />
      <Card title="취소·반품·교환·문의">
        <div className="mb-3 flex flex-wrap gap-1.5">
          {["RECEIVED", "REQUESTED", "DONE", "REJECTED", ""].map((s) => (
            <button key={s || "all"} onClick={() => setStatus(s)} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${status === s ? "bg-[#0050c8] text-white tone-on" : "bg-gray-100 text-gray-700"}`}>{s ? MALL_CS_STATUS_LABEL[s] : "전체"}</button>
          ))}
        </div>
        {data?.requests.map((r) => (
          <button key={r.id} onClick={() => setOpen(r)} className="flex w-full items-start justify-between gap-3 border-b border-gray-100 py-3 text-left">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-gray-900"><Badge tone={r.type === "INQUIRY" ? "gray" : "pink"}>{MALL_CS_TYPE_LABEL[r.type]}</Badge> {r.title}</p>
              <p className="mt-0.5 line-clamp-1 text-sm text-gray-600">{r.content}</p>
              <p className="mt-0.5 text-xs text-gray-500">{r.user?.name} · {dt(r.createdAt)}{r.order ? ` · ${r.order.orderNumber} (${MALL_ORDER_STATUS_LABEL[r.order.status]})` : ""}</p>
            </div>
            <Badge tone={r.status === "RECEIVED" ? "pink" : r.status === "REQUESTED" ? "blue" : "gray"}>{MALL_CS_STATUS_LABEL[r.status]}</Badge>
          </button>
        ))}
        {data?.requests.length === 0 && <p className="py-10 text-center text-sm text-gray-500">요청이 없어요.</p>}
        <p className="mt-3 text-xs text-gray-500">K 라이브 박스가 접수 → 본사에 요청(접수번호 기록) → 처리 완료 시 답변을 남기면 고객 마이페이지에 보여요. 실제 환불은 주문 탭에서 &lsquo;취소/반품 처리&rsquo;로 진행해요.</p>
      </Card>
      {open && <CsModal r={open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); reload(); }} />}
    </div>
  );
}

function CsModal({ r, onClose, onDone }: { r: Req; onClose: () => void; onDone: () => void }) {
  const [memo, setMemo] = useState(r.adminMemo ?? "");
  const [ref, setRef] = useState(r.izbeauRef ?? "");
  const [err, setErr] = useState("");
  const save = async (status?: string) => {
    try {
      await api("cs", { method: "PATCH", body: { id: r.id, status, adminMemo: memo, izbeauRef: ref } });
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const copyForIzbeau = () => {
    const text = `[K 라이브 박스 ${MALL_CS_TYPE_LABEL[r.type]} 요청]\n주문: ${r.order?.orderNumber ?? "-"} / 본사 주문번호: ${r.order?.externalOrderNo ?? "-"}\n고객: ${r.user?.name ?? ""} ${r.user?.phone ?? ""}\n내용: ${r.content}`;
    navigator.clipboard?.writeText(text);
  };
  return (
    <Modal title={`[${MALL_CS_TYPE_LABEL[r.type]}] ${r.title}`} onClose={onClose}>
      <p className="whitespace-pre-line rounded-xl bg-gray-50 p-3 text-sm text-gray-800">{r.content}</p>
      <p className="mt-2 text-xs text-gray-500">{r.user?.name} {r.user?.phone ?? ""} · 주문 {r.order?.orderNumber ?? "없음"} · 본사 주문번호 {r.order?.externalOrderNo ?? "-"}</p>
      <div className="mt-4 space-y-3">
        <Field label="본사 접수번호"><input className={inputCls} value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
        <Field label="고객 답변 / 메모" hint="처리 완료·반려 시 고객에게 보여요"><textarea rows={4} className={`${inputCls} h-auto py-2`} value={memo} onChange={(e) => setMemo(e.target.value)} /></Field>
      </div>
      <ErrorNote error={err} />
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <Btn variant="ghost" onClick={copyForIzbeau}>본사 전달문 복사</Btn>
        <Btn variant="ghost" onClick={() => save("REQUESTED")}>본사 요청함</Btn>
        <Btn variant="danger" onClick={() => save("REJECTED")}>반려</Btn>
        <Btn onClick={() => save("DONE")}>처리 완료</Btn>
      </div>
    </Modal>
  );
}
