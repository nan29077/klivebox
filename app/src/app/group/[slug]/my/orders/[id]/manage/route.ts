import { NextRequest,NextResponse } from "next/server";
import { ownedGroupOrder } from "@/lib/klivebox/groupBuyerOrder";
import { mallErrorResponse } from "@/lib/mall/server";
import { applyBuyerOrderAction,applyBuyerCsRequest } from "@/lib/mall/buyerRequest";
import { launchMallPayment } from "@/lib/mall/paymentLaunch";
import { shopPath } from "@/lib/klivebox/group";

type Params={slug:string;id:string};
const missing=()=>NextResponse.json({error:"주문을 찾을 수 없습니다."},{status:404});
export async function PATCH(req:NextRequest,{params}:{params:Params}) {
  try {
    const order=await ownedGroupOrder(params.slug,params.id);
    return order ? await applyBuyerOrderAction(req,order.id,order.userId) : missing();
  } catch(e) { return mallErrorResponse(e); }
}
export async function POST(req:NextRequest,{params}:{params:Params}) {
  try {
    const order=await ownedGroupOrder(params.slug,params.id);
    return order ? await applyBuyerCsRequest(req,order.userId,order) : missing();
  } catch(e) { return mallErrorResponse(e); }
}
export async function GET(req:NextRequest,{params}:{params:Params}) {
  const order=await ownedGroupOrder(params.slug,params.id);
  if (!order || !order.groupSellerId) return missing();
  return launchMallPayment(req,{userId:order.userId,orderId:order.id,groupSellerId:order.groupSellerId,back:shopPath(params.slug)+"/my"});
}
