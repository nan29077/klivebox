import GroupSellerConsole from "@/components/klivebox/GroupSellerConsole";
export default function Page({params,searchParams}:{params:{section:string};searchParams:{q?:string;notice?:string;status?:string}}) {
  return <GroupSellerConsole section={params.section} query={searchParams}/>;
}
