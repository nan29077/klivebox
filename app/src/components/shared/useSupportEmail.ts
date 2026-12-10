"use client";

// 고객센터 이메일 (2026-12-07 점검 보완)
// 로그인·회원가입 화면에 support@klivebox.example 이 코드에 박혀 있어, 최고관리자 › 고객센터 설정에서
// 이메일을 바꿔도 반영되지 않았다. 고객센터 설정(공개 GET /api/admin/contact-settings)의 이메일을 읽어 쓴다.
import { useEffect, useState } from "react";

const FALLBACK = "support@klivebox.example";
let cached: string | null = null;

export function useSupportEmail(): string {
  const [email, setEmail] = useState<string>(cached ?? FALLBACK);
  useEffect(() => {
    if (cached) return;
    let alive = true;
    fetch("/api/admin/contact-settings")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const v = typeof d?.email === "string" ? d.email.trim() : "";
        if (v) {
          cached = v;
          if (alive) setEmail(v);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return email;
}
