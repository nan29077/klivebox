"use client";
// 셀러 "샵 기능 관리"의 숏폼 탭 노출 스위치 — 켜면 셀러샵에 '숏폼' 탭이 생기고, 끄면 숨긴다.
// (다른 탭 노출 스위치와 같은 방식. 공개한 숏폼이 없으면 켜 두어도 탭이 보이지 않는다)
import { roomFetch } from "@/lib/live/roomClient";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Switch } from "@/components/ui/Switch";
import { useToast } from "@/components/ui/Toast";

export default function ShortformTabToggle() {
  const toast = useToast();
  const [state, setState] = useState<{ tabEnabled: boolean; loaded: boolean; unavailable: boolean; published: number }>({ tabEnabled: false, loaded: false, unavailable: false, published: 0 });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([roomFetch("/api/shortform/studio/setting").then((r) => r.json().then((d) => ({ ok: r.ok, d }))), roomFetch("/api/shortform/studio").then((r) => r.json().catch(() => ({})))])
      .then(([s, list]) =>
        setState({
          tabEnabled: !!s.d?.tabEnabled,
          loaded: true,
          unavailable: !s.ok || !!s.d?.demo,
          published: Array.isArray(list?.items) ? list.items.filter((i: { isPublished: boolean; status: string }) => i.isPublished && i.status === "READY").length : 0,
        }),
      )
      .catch(() => setState((p) => ({ ...p, loaded: true, unavailable: true })));
  }, []);

  const toggle = async () => {
    const next = !state.tabEnabled;
    setState((p) => ({ ...p, tabEnabled: next }));
    setSaving(true);
    try {
      const r = await roomFetch("/api/shortform/studio/setting", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tabEnabled: next }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "");
      toast.success("저장되었습니다");
    } catch (e: any) {
      setState((p) => ({ ...p, tabEnabled: !next }));
      toast.error(e?.message || "저장하지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white rounded-xl border border-gray-100 p-5">
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-bold text-gray-900">숏폼 탭 노출</h3>
          <p className="text-[11px] text-gray-400 mt-0.5 leading-relaxed">
            켜면 라이브 셀러샵에 &quot;숏폼&quot; 탭이 생기고, 공개한 숏폼이 보여요.
            {state.loaded && !state.unavailable && (state.published > 0 ? ` 지금 공개한 숏폼 ${state.published}개` : " 아직 공개한 숏폼이 없어요.")}
          </p>
          <Link href="/seller/shortform" className="mt-2 inline-block text-[12px] font-semibold text-brand-600 hover:underline">
            숏폼 스튜디오에서 만들고 관리하기 →
          </Link>
        </div>
        <Switch
          checked={state.tabEnabled}
          onChange={toggle}
          loading={saving}
          disabled={!state.loaded || state.unavailable}
          label="셀러샵 숏폼 탭 노출"
          className="flex-shrink-0"
        />
      </div>
      {state.loaded && state.unavailable && <p className="mt-2 text-[11px] text-amber-600">숏폼 기능 준비(DB 설정)가 끝나면 켤 수 있어요.</p>}
    </div>
  );
}
