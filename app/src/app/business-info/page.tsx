import LandingInfoPage from "@/components/klivebox/LandingInfoPage";

export const metadata = { title: "사업자 정보" };

export default function Page({ searchParams }: { searchParams: { layout?: string } }) {
  return <LandingInfoPage slug="business-info" searchParams={searchParams} />;
}
