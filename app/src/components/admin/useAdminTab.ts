"use client";

import { useSearchParams } from "next/navigation";

// 알림의 ?tab=charges 링크와 뒤로 가기를 지원하면서 작성 중인 폼은 유지한다.
export function useAdminTab<K extends string>(items: readonly { key: K }[]) {
  const query = useSearchParams()?.get("tab");
  const tab = items.find((item) => item.key === query)?.key ?? items[0].key;

  function setTab(key: K) {
    if (key === tab) return;
    const url = new URL(window.location.href);
    if (key === items[0].key) url.searchParams.delete("tab");
    else url.searchParams.set("tab", key);
    window.history.pushState(null, "", url);
  }

  return [tab, setTab] as const;
}
