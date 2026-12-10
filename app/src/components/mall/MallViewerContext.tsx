"use client";
// 폐쇄몰 구매 가능 여부(장바구니 담기·구매) — 로그인 + 코드 가입 회원(또는 셀러 본인)만 가능
import { createContext, useContext, useEffect } from "react";
import { setMallCartAllowed } from "@/lib/mall/cart";

type Viewer = { loggedIn: boolean; canBuy: boolean };
const Ctx = createContext<Viewer>({ loggedIn: false, canBuy: false });

export function MallViewerProvider({ loggedIn, canBuy, children }: Viewer & { children: React.ReactNode }) {
  // 렌더 중에도 바로 반영(첫 클릭 전에 값이 맞도록)
  setMallCartAllowed(canBuy);
  useEffect(() => setMallCartAllowed(canBuy), [canBuy]);
  return <Ctx.Provider value={{ loggedIn, canBuy }}>{children}</Ctx.Provider>;
}

export const useMallViewer = () => useContext(Ctx);

/** 담기·구매가 막혔을 때 안내 문구와 이동할 곳 */
export function mallBuyGate(v: Viewer, back = "/mall") {
  return v.loggedIn
    ? { message: "셀러 코드나 초대 코드를 등록하면 회원가로 담고 살 수 있어요.", href: `/mall/join?next=${encodeURIComponent(back)}`, cta: "코드 등록하기" }
    : { message: "로그인 후 코드를 등록하면 담고 살 수 있어요.", href: `/mall/login?callbackUrl=${encodeURIComponent(back)}`, cta: "로그인하기" };
}
