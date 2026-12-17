import LandingInfoPage from "@/components/klivebox/LandingInfoPage";
import { readSupportContent } from "@/lib/klivebox/readLandingInfo";
import SupportContent from "./SupportContent";

// 관리자가 편집/추가한 푸터 콘텐츠를 항상 최신으로 반영
export const dynamic = "force-dynamic";

export default async function SupportPage({
  params,
  searchParams,
}: {
  params: { slug: string };
  searchParams: { layout?: string };
}) {
  const slug = params?.slug || "";
  if (searchParams.layout !== undefined && (slug === "terms" || slug === "privacy")) {
    return <LandingInfoPage slug={slug} searchParams={searchParams} />;
  }
  return <SupportContent slug={slug} dbContent={await readSupportContent(slug)} />;
}
