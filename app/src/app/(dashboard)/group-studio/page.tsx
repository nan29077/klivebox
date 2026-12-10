import GroupSellerStudio from "@/components/klivebox/GroupSellerStudio";
export default function Page({ searchParams }: { searchParams: { saved?: string } }) {
  return <GroupSellerStudio saved={searchParams.saved}/>;
}
