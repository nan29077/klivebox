"use client";
import { useEffect } from "react";

// 일반 목록 표의 열 이름을 모바일 카드에도 남긴다. 기간표·합계표는 표 구조로 읽는다.
function adapt(table: HTMLTableElement) {
  const head = table.tHead;
  const headers = head?.rows[0];
  if (!headers || head.rows.length !== 1 || table.tFoot || headers.cells.length < 2) return;
  const columns = Array.from(headers.cells);
  if (columns.some(c => c.colSpan !== 1 || c.rowSpan !== 1)) return;
  const rows = Array.from(table.tBodies).flatMap(body=>Array.from(body.rows));
  if (!rows.length || rows.some(r=>r.cells.length !== columns.length || Array.from(r.cells).some(c=>c.colSpan!==1 || c.rowSpan!==1))) {
    table.removeAttribute("data-k-cards");
    return;
  }
  const labels = columns.map(c=>c.innerText.trim());
  if (!labels.some(Boolean)) return;
  for (const row of rows) Array.from(row.cells).forEach((c,i)=>{ c.dataset.kLabel=labels[i]; });
  table.dataset.kCards = columns.some(c=>c.querySelector("button,input,select,a")) ? "controls" : "list";
}
export default function MobileLists() {
  useEffect(()=>{
    const screen = window.matchMedia("(max-width: 700px)");
    let observer: MutationObserver | undefined;
    const update = () => {
      observer?.disconnect();
      if (!screen.matches) return;
      document.querySelectorAll("table").forEach(adapt);
      observer = new MutationObserver(records=>{
        const tables = new Set<HTMLTableElement>();
        for (const r of records) {
          const parent = r.target instanceof Element ? r.target.closest("table") : r.target.parentElement?.closest("table");
          if (parent) tables.add(parent);
          for (const node of Array.from(r.addedNodes)) if (node instanceof Element) {
            if (node instanceof HTMLTableElement) tables.add(node);
            node.querySelectorAll("table").forEach(t=>tables.add(t));
          }
        }
        tables.forEach(adapt);
      });
      observer.observe(document.body,{childList:true,subtree:true,characterData:true});
    };
    update(); screen.addEventListener("change",update);
    return ()=>{observer?.disconnect();screen.removeEventListener("change",update);};
  },[]);
  return null;
}
