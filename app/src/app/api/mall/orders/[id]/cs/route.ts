import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, mallErrorResponse } from "@/lib/mall/server";
import { applyBuyerCsRequest } from "@/lib/mall/buyerRequest";
export const dynamic = "force-dynamic";
export async function POST(req: NextRequest,{params}:{params:{id:string}}) {
  try {
    const user=await getSessionUser();
    if (!user) return NextResponse.json({error:"로그인이 필요합니다."},{status:401});
    const order=params.id==="none" ? null : await prisma.mallOrder.findFirst({
      where:{id:params.id,userId:user.id,groupSellerId:null},select:{id:true,orderNumber:true}
    });
    if (params.id!=="none" && !order) return NextResponse.json({error:"주문을 찾을 수 없습니다."},{status:404});
    return await applyBuyerCsRequest(req,user.id,order);
  } catch(e) { return mallErrorResponse(e); }
}
