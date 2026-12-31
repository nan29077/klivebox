import { firstParams } from "@/lib/firstParams";
import GroupSellerConsole from "@/components/klivebox/GroupSellerConsole";
export default function Page({params,searchParams}:{params:{section:string};searchParams:{q?:string;notice?:string;status?:string;n?:string}}) {
  searchParams = firstParams(searchParams);
  return <GroupSellerConsole section={params.section} query={searchParams}/>;
}
