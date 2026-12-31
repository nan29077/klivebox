import { transactionWithRetry } from "@/lib/txRetry";
import { NextRequest,NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { confirmOrder,markOrderPaid } from "@/lib/mall/core";
import { cancelWithPg } from "@/lib/mall/pgCancel";
import { serializeOrder } from "@/lib/mall/orderView";
import { writeAdminNotifications, writeNotifications } from "@/lib/notifications";
import { isSafeTestDatabase } from "@/lib/testLogin";

export async function applyBuyerOrderAction(req:NextRequest,id:string,userId:string) {
  const body=await req.json().catch(()=>({}));
  if (body.action==="cancel") await cancelWithPg(id,String(body.reason ?? "고객 취소").slice(0,200),userId);
  else if(body.action==="confirm") await confirmOrder(prisma,id,userId);
  else if(body.action==="test-pay") {
    // 개발 서버 + K 라이브 박스 전용 로컬 DB에서만 결제 없이 결제 완료로 바꾼다.
    if(!isSafeTestDatabase()) return NextResponse.json({error:"사용할 수 없습니다."},{status:403});
    await markOrderPaid(prisma,id,{payMethod:"TEST",pgProvider:"test"});
  } else return NextResponse.json({error:"알 수 없는 요청입니다."},{status:400});
  const order=await prisma.mallOrder.findUnique({where:{id},include:{items:true}});
  return NextResponse.json({order:order ? serializeOrder(order) : null});
}

const TYPES=["INQUIRY","CANCEL","RETURN","EXCHANGE"] as const;
export async function applyBuyerCsRequest(req:NextRequest,userId:string,order:{id:string;orderNumber:string}|null) {
  const body=await req.json().catch(()=>({}));
  const type:(typeof TYPES)[number]=TYPES.includes(body.type)?body.type:"INQUIRY";
  const content=String(body.content ?? "").trim().slice(0,2000);
  if (content.length<5) return NextResponse.json({error:"내용을 5자 이상 적어 주세요."},{status:400});
  const open=order ? await prisma.mallCsRequest.count({where:{orderId:order.id,status:{in:["RECEIVED","REQUESTED"]}}}) : 0;
  if(open>=3) return NextResponse.json({error:"처리 중인 요청이 있어요. 답변 후 다시 요청해 주세요."},{status:409});
  const result=await transactionWithRetry(prisma, async tx=>{
    const created=await tx.mallCsRequest.create({data:{orderId:order?.id ?? null,userId,type,
      title:String(body.title ?? "").trim().slice(0,100) || (order?.orderNumber ?? "일반")+" 요청",content}});
    await writeAdminNotifications(tx,{title:"몰 CS 요청",message:(order?"주문 "+order.orderNumber+" ":"")+"고객 요청이 들어왔어요.",type:"system",linkUrl:"/admin/mall?tab=cs"});
    // 공동구매 몰 주문이면 그 몰 셀러에게도 알린다(문의는 셀러가 답변, 취소·반품·교환은 본사 처리 상태 확인용, 2026-12-17)
    const groupSellerId=order ? (await tx.mallOrder.findUnique({where:{id:order.id},select:{groupSellerId:true}}))?.groupSellerId : null;
    const owner=groupSellerId ? await tx.sellerProfile.findUnique({where:{id:groupSellerId},select:{userId:true}}) : null;
    if (owner) await writeNotifications(tx,[{userId:owner.userId,type:"system",
      title:type==="INQUIRY"?"고객 문의가 들어왔어요":"고객 요청이 들어왔어요",
      message:"주문 "+order!.orderNumber+(type==="INQUIRY"?" 문의에 답변해 주세요.":" 요청은 본사가 처리해요."),linkUrl:"/group-seller/inquiries"}]);
    return created;
  });
  return NextResponse.json({id:result.id});
}
