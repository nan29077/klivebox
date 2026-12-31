"use client";
// 본사 원가 입력(최고관리자) — 목록에서 바로 고치기 + 엑셀(CSV) 내려받기·올리기 (2026-12-06)
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { kstYmd } from "@/lib/kstDate";

type Row = { kind: "product" | "mall"; id: string; name: string; price: number | null; supply: number | null; cost: number | null; isActive: boolean };
const KIND_LABEL = { product: "상품관리", mall: "몰 전용" } as const;
const fmt = (v: number | null) => (v === null ? "-" : `${Math.round(v).toLocaleString("ko-KR")}원`);

function csvCell(v: unknown) {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** 아주 단순한 CSV 해석(따옴표·쉼표·줄바꿈 처리) */
function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  const t = text.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) {
      if (ch === '"') {
        if (t[i + 1] === '"') { cell += '"'; i++; } else q = false;
      } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && t[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim() !== "")) out.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) out.push(row);
  return out;
}

export default function HqCostEditor() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [qInput, setQInput] = useState("");
  const [missing, setMissing] = useState(false);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const size = 50;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(`/api/admin/kpi/costs?page=${page}&size=${size}&q=${encodeURIComponent(q)}${missing ? "&missing=1" : ""}`, { cache: "no-store" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || "목록을 불러오지 못했어요.");
      setRows(d.rows ?? []);
      setTotal(d.total ?? 0);
    } catch (e: any) {
      setRows([]);
      setTotal(0);
      setMsg({ ok: false, text: e?.message || "목록을 불러오지 못했어요." });
    } finally {
      setLoading(false);
    }
  }, [page, q, missing]);
  useEffect(() => { load(); }, [load]);

  const key = (r: { kind: string; id: string }) => `${r.kind}:${r.id}`;
  const changed = rows.filter((r) => edits[key(r)] !== undefined && edits[key(r)].trim() !== (r.cost === null ? "" : String(r.cost)));

  async function save(items: { kind: string; id: string; cost: string | number | null }[]) {
    let saved = 0, skipped = 0;
    for (let i = 0; i < items.length; i += 2000) {
      const r = await fetch("/api/admin/kpi/costs", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: items.slice(i, i + 2000) }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || "저장하지 못했어요.");
      saved += d.saved ?? 0;
      skipped += d.skipped ?? 0;
    }
    return { saved, skipped };
  }

  async function afterSave(text: string) {
    setMsg({ ok: true, text });
    setEdits({});
    await load();
    await fetch("/api/admin/kpi?force=1", { cache: "no-store" }).catch(() => null);
    router.refresh();
  }

  return (
    <div className="space-y-3" data-testid="hq-cost-editor">
      <div className="flex flex-wrap items-center gap-2">
        <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); setPage(1); setQ(qInput.trim()); }}>
          <input value={qInput} onChange={(e) => setQInput(e.target.value)} placeholder="상품명 검색" className="w-40 rounded-lg border border-gray-200 px-3 py-1.5 text-[12px]" />
          <button className="rounded-lg border border-gray-200 px-3 py-1.5 text-[12px]">검색</button>
        </form>
        <label className="flex items-center gap-1 text-[12px] text-gray-600">
          <input type="checkbox" checked={missing} onChange={(e) => { setPage(1); setMissing(e.target.checked); }} /> 원가 없는 상품만
        </label>
        <span className="flex-1" />
        <button
          type="button"
          className="rounded-lg border border-gray-200 px-3 py-1.5 text-[12px]"
          onClick={async () => {
            try {
              const r = await fetch(`/api/admin/kpi/costs?all=1&q=${encodeURIComponent(q)}${missing ? "&missing=1" : ""}`, { cache: "no-store" });
              const d = await r.json();
              if (!r.ok) throw new Error(d?.error || "내려받지 못했어요.");
              const lines = [["구분", "ID", "상품명", "판매가", "공급가", "원가"].join(",")];
              for (const x of d.rows as Row[]) lines.push([KIND_LABEL[x.kind], x.id, x.name, x.price ?? "", x.supply ?? "", x.cost ?? ""].map(csvCell).join(","));
              const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
              const a = document.createElement("a");
              a.href = URL.createObjectURL(blob);
              a.download = `본사_원가_${kstYmd()}.csv`;
              a.click();
              URL.revokeObjectURL(a.href);
            } catch (e: any) {
              setMsg({ ok: false, text: e?.message || "내려받지 못했어요." });
            }
          }}
          data-testid="cost-download"
        >
          엑셀 내려받기
        </button>
        <button type="button" className="rounded-lg border border-gray-200 px-3 py-1.5 text-[12px]" onClick={() => fileRef.current?.click()} data-testid="cost-upload">
          엑셀 올리기
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            setBusy(true);
            setMsg(null);
            try {
              const table = parseCsv(await f.text());
              if (table.length < 2) throw new Error("내용이 없어요. 내려받은 엑셀(CSV) 양식을 써 주세요.");
              const head = table[0].map((h) => h.trim());
              const iKind = head.indexOf("구분"), iId = head.indexOf("ID"), iCost = head.indexOf("원가");
              if (iId < 0 || iCost < 0) throw new Error("첫 줄에 'ID'와 '원가' 칸이 있어야 해요. 내려받은 양식을 그대로 써 주세요.");
              const items = table.slice(1)
                .map((c) => ({ kind: (c[iKind] ?? "").includes("몰") ? "mall" : "product", id: (c[iId] ?? "").trim(), cost: (c[iCost] ?? "").trim() }))
                .filter((x) => x.id && x.cost !== ""); // 원가 칸이 빈 줄은 건너뜀(지우지 않음)
              if (!items.length) throw new Error("원가가 적힌 줄이 없어요.");
              if (!confirm(`원가 ${items.length.toLocaleString()}개를 저장할까요?`)) return;
              const res = await save(items);
              await afterSave(`엑셀에서 ${res.saved.toLocaleString()}개 저장했어요.${res.skipped ? ` (본사 공급 상품이 아니거나 없는 ID ${res.skipped}개 건너뜀)` : ""}`);
            } catch (err: any) {
              setMsg({ ok: false, text: err?.message || "올리지 못했어요." });
            } finally {
              setBusy(false);
            }
          }}
        />
      </div>
      <p className="text-[10px] text-gray-400">엑셀 올리기: 내려받은 파일의 &lsquo;원가&rsquo; 칸만 고쳐서 CSV 로 저장 후 올려 주세요. 원가 칸이 빈 줄은 바꾸지 않아요. 원가를 지우려면 목록에서 칸을 비우고 저장하세요.</p>

      {msg && <p className={`text-[12px] ${msg.ok ? "text-green-600" : "text-red-500"}`}>{msg.text}</p>}

      <div className="overflow-x-auto">
        <table className="[&_th]:whitespace-nowrap w-full min-w-[600px]">
          <thead>
            <tr>
              {["구분", "상품명", "판매가", "공급가", "원가(1개)"].map((h, i) => (
                <th key={h} className={`px-2 py-1.5 text-[11px] font-semibold text-gray-500 ${i >= 2 ? "text-right" : "text-left"}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading && <tr><td colSpan={5} className="px-2 py-4 text-center text-[12px] text-gray-400">불러오는 중…</td></tr>}
            {!loading && rows.length === 0 && <tr><td colSpan={5} className="px-2 py-4 text-center text-[12px] text-gray-400">상품이 없어요.</td></tr>}
            {!loading && rows.map((r) => {
              const k = key(r);
              const v = edits[k] ?? (r.cost === null ? "" : String(r.cost));
              return (
                <tr key={k} className={`border-t border-gray-50 ${r.isActive ? "" : "opacity-50"}`}>
                  <td className="px-2 py-1.5 text-[11px] text-gray-500">{KIND_LABEL[r.kind]}</td>
                  <td className="max-w-[260px] truncate px-2 py-1.5 text-[12px] text-gray-800">{r.name}{!r.isActive && " (판매 중지)"}</td>
                  <td className="px-2 py-1.5 text-right text-[12px]">{fmt(r.price)}</td>
                  <td className="px-2 py-1.5 text-right text-[12px]">{fmt(r.supply)}</td>
                  <td className="px-2 py-1.5 text-right">
                    <input
                      inputMode="numeric"
                      value={v}
                      placeholder="미입력"
                      onChange={(e) => setEdits((p) => ({ ...p, [k]: e.target.value }))}
                      className={`w-28 rounded-md border px-2 py-1 text-right text-[12px] ${edits[k] !== undefined ? "border-pink-300 bg-pink-50" : "border-gray-200"}`}
                      data-testid="cost-input"
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[12px] text-gray-500">
          <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded border border-gray-200 px-2 py-1 disabled:opacity-40">이전</button>
          <span>{page} / {Math.max(1, Math.ceil(total / size))} · 전체 {total.toLocaleString()}개</span>
          <button type="button" disabled={page * size >= total} onClick={() => setPage((p) => p + 1)} className="rounded border border-gray-200 px-2 py-1 disabled:opacity-40">다음</button>
        </div>
        <button
          type="button"
          disabled={busy || changed.length === 0}
          onClick={async () => {
            setBusy(true);
            setMsg(null);
            try {
              const res = await save(changed.map((r) => ({ kind: r.kind, id: r.id, cost: edits[key(r)].trim() === "" ? null : edits[key(r)].trim() })));
              await afterSave(`${res.saved.toLocaleString()}개 저장했어요.`);
            } catch (e: any) {
              setMsg({ ok: false, text: e?.message || "저장하지 못했어요." });
            } finally {
              setBusy(false);
            }
          }}
          className="rounded-lg bg-gray-900 px-4 py-2 text-[12px] font-semibold text-white disabled:opacity-40"
          data-testid="cost-save"
        >
          {busy ? "저장 중…" : `바뀐 원가 저장${changed.length ? ` (${changed.length})` : ""}`}
        </button>
      </div>
    </div>
  );
}
