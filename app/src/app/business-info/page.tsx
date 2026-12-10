import Link from "next/link";
import BrandLogo from "@/components/shared/BrandLogo";
import { getFooterSettings } from "@/lib/settings";
export const metadata={title:"사업자 정보"};
export default async function Page() {
  const business=await getFooterSettings();
  const rows=[["상호",business.companyName],["대표자",business.ceoName],["사업자등록번호",business.bizNum],
    ["통신판매업 신고번호",business.mailOrderNum],["주소",business.address],["연락처",business.phone]].filter(([,value])=>value);
  return <main className="mx-auto max-w-3xl px-5 py-10">
    <Link href="/" aria-label="K 라이브 박스 홈"><BrandLogo/></Link>
    <h1 className="mb-5 mt-10 text-3xl font-bold">사업자 정보</h1>
    {rows.length? <dl className="divide-y rounded-xl border bg-white">{rows.map(([label,value])=><div key={label} className="flex flex-wrap gap-2 p-4"><dt className="w-32 font-semibold">{label}</dt><dd>{value}</dd></div>)}</dl> : <p className="rounded-xl border bg-white p-4">등록된 사업자 정보가 없습니다.</p>}
  </main>;
}
