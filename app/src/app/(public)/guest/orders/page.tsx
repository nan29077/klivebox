import type { Metadata } from "next";
import GuestOrderLookupClient from "./GuestOrderLookupClient";

export const metadata: Metadata = {
  title: "비회원 주문 조회",
};

export default function GuestOrderLookupPage() {
  return <GuestOrderLookupClient />;
}
