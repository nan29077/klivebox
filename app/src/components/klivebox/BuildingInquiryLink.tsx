import Link from "next/link";
import { MessageCircle } from "lucide-react";

export default function BuildingInquiryLink({ className }: { className?: string }) {
  return <Link
    href="/support/contact"
    className={`inline-flex min-h-9 w-fit items-center gap-1.5 whitespace-nowrap rounded-full border border-[#fff8e8bf] bg-[#233d31] px-3 py-1.5 text-xs font-bold text-white shadow-md hover:bg-[#3b604e] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1d3c2b] ${className ?? ""}`}
  ><MessageCircle size={15} aria-hidden="true"/> 문의하기</Link>;
}
