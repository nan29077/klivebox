/**
 * 오버레이 관리 (OBS 브라우저 소스) — 방송 화면에 "○○님 구매 감사합니다" 와 구매 리스트를 띄운다.
 *
 * 두 가지 주문을 한 줄짜리 '구매' 로 합친다.
 *  - 셀러샵 주문서(SocialOrder): 주문서를 제출하는 즉시. 대기 신청·취소 완료 건은 뺀다.
 *    이름은 구매자가 적은 SNS(유튜브) 닉네임, 없으면 가린 실명.
 *  - 일반 주문(Order): 결제가 끝난 순간(paymentStatus COMPLETED). 결제창만 열고 떠난 주문이
 *    감사 알림으로 뜨면 안 되기 때문이다. 닉네임이 없으므로 받는 분 이름을 가린다(김*송).
 *
 * '이번 방송' 은 셀러가 리스트를 비운 시각(purchaseOverlayResetAt) 이후다.
 * 한 번도 비운 적이 없으면 최근 6시간을 보여준다.
 */
import { channelRootId } from "@/lib/liveChannel";
import {purchaseOutput} from "@/lib/klive/project";
import { hotCached } from "@/lib/hotCache";
import { createHash } from "node:crypto";
import { defaultMotion, validMotion, motionKey, watchKey, photoKey, shapeKey, alertShape, type PurchaseDesign } from "@/lib/stickerMotion";
import { prisma } from "@/lib/prisma";
import { readPreviewSellerDesign } from "@/lib/hq/seller-preview-design";
import { getPurchaseSticker, purchaseStickerKey } from "@/lib/purchaseOverlayDesign";
import { parseQuickProductItems } from "@/lib/quickProduct";

export function allowedPhoto(id:unknown){
 if(typeof id!=="string"||!id.startsWith("photo:")||getPurchaseSticker(id).id!==id)return false;
 const {AWS_S3_BUCKET:bucket,AWS_S3_PUBLIC_URL:cdn,AWS_S3_REGION:region="ap-northeast-2",AWS_S3_PREFIX:prefix="uploads"}=process.env;
 const root=bucket?(cdn?.replace(/\/$/,"")||"https://"+bucket+".s3."+region+".amazonaws.com")+"/"+prefix+"/":"/uploads/";
 return id.slice(6).startsWith(root)&&!id.slice(6+root.length).includes("/");
}

export async function purchaseDesign(sellerId:string):Promise<PurchaseDesign>{
 const root=await channelRootId(sellerId);
 const keys=[purchaseStickerKey(root),motionKey(root),photoKey(root),watchKey(root),shapeKey(root)];
 const [preview,rows]=await Promise.all([readPreviewSellerDesign("purchase-sticker",root),prisma.setting.findMany({where:{key:{in:keys}},select:{key:true,value:true}})]);
 const values=new Map(rows.map(r=>[r.key,r.value]));
 let m;
 try{m=JSON.parse(values.get(keys[1])||"null")}catch{}
 const photo=values.get(keys[2]);
 return {stickerId:getPurchaseSticker(preview??values.get(keys[0])).id,photo:allowedPhoto(photo)?photo!:"",viewer:values.get(keys[3])==="true",shape:alertShape(values.get(keys[4])),...(validMotion(m)?{motion:m.motion,speed:m.speed}:defaultMotion)}
}

export async function viewerPurchases(liveId:string,sellerId:string){
 return hotCached("live-purchases:"+liveId,1400,async()=>{
 const {viewer,stickerId,motion,speed,shape}=await purchaseDesign(sellerId);
 if(!viewer)return null;
 if(await purchaseOutput(sellerId,liveId).catch(()=>"web")!=="web")return null;
 const rows=await getOverlayPurchases(sellerId,new Date(Date.now()-45000),liveId);
 return {stickerId,motion,speed,shape,items:rows.slice(0,12).map(p=>({name:p.name,id:createHash("sha256").update(liveId+p.id).digest("hex").slice(0,20)}))};
 })
}

export interface OverlayPurchase {
  /** 출처를 붙인 고유값 — 오버레이가 이미 띄운 구매를 다시 띄우지 않는 데 쓴다 */
  id: string;
  /** 방송에 나가는 이름 (닉네임 또는 가린 이름) */
  name: string;
  /** "블랙 티셔츠 외 1건" — 상품을 알 수 없으면 null */
  product: string | null;
  /** 구매 시각 (ISO) */
  at: string;
}

/** 리스트·알림에 내려주는 최대 건수 */
export const OVERLAY_PURCHASE_LIMIT = 50;
/** 리스트를 비운 적이 없을 때 보여줄 기간 */
const DEFAULT_WINDOW_MS = 6 * 60 * 60 * 1000;

/** 실명 가리기 — "김송이" → "김*이", "홍길" → "홍*", 영문은 앞 두 글자만 */
export function maskName(raw: string | null | undefined): string {
  const s = String(raw ?? "").trim();
  if (!s) return "구매자";
  const chars = Array.from(s);
  if (chars.length === 1) return chars[0] + "*";
  if (chars.length === 2) return chars[0] + "*";
  return chars[0] + "*".repeat(chars.length - 2) + chars[chars.length - 1];
}

/** 방송에 띄울 상품 이름은 너무 길면 자른다 (구매자 닉네임은 자르지 않는다, 2026-12-26) */
function clip(s: string, max: number): string {
  const chars = Array.from(s.trim());
  return chars.length > max ? chars.slice(0, max).join("") + "…" : chars.join("");
}

function summarize(names: string[]): string | null {
  const list = names.map((n) => n.trim()).filter(Boolean);
  if (list.length === 0) return null;
  const first = clip(list[0], 30);
  return list.length > 1 ? `${first} 외 ${list.length - 1}건` : first;
}

export function overlaySince(resetAt: Date | null | undefined, now = new Date()): Date {
  return resetAt ?? new Date(now.getTime() - DEFAULT_WINDOW_MS);
}

/** 이 셀러의 '이번 방송' 구매 — 최신순 */
export async function getOverlayPurchases(sellerId: string, since: Date, liveStreamId?:string): Promise<OverlayPurchase[]> {
  const [socialOrders, orders] = await Promise.all([
    prisma.socialOrder.findMany({
      where: {
        sellerId, liveStreamId,
        createdAt: { gte: since },
        isWaiting: false,
        // 취소가 끝난 주문서는 방송 리스트에서 뺀다 (요청·반려 단계는 아직 구매로 본다)
        OR: [{ cancelStatus: null }, { cancelStatus: { not: "COMPLETED" } }],
      },
      orderBy: { createdAt: "desc" },
      take: OVERLAY_PURCHASE_LIMIT,
      select: {
        id: true,
        name: true,
        snsNickname: true,
        quickProductItems: true,
        productNameText: true,
        createdAt: true,
      },
    }),
    prisma.order.findMany({
      where: {
        sellerId, liveStreamId,
        paymentStatus: "COMPLETED",
        paidAt: { gte: since },
        status: { notIn: ["CANCELLED", "REFUND_REQUESTED", "REFUNDED"] },
      },
      orderBy: { paidAt: "desc" },
      take: OVERLAY_PURCHASE_LIMIT,
      select: {
        id: true,
        shippingName: true,
        paidAt: true,
        createdAt: true,
        items: { select: { productName: true } },
      },
    }),
  ]);

  const list: OverlayPurchase[] = [
    ...socialOrders.map((o) => {
      const quick = parseQuickProductItems(o.quickProductItems);
      const product = quick.length > 0 ? summarize(quick.map((it) => it.name)) : summarize([o.productNameText ?? ""]);
      const nickname = (o.snsNickname ?? "").trim();
      return {
        id: `s_${o.id}`,
        name: nickname || maskName(o.name),
        product,
        at: (o.createdAt ?? new Date()).toISOString(),
      };
    }),
    ...orders.map((o) => ({
      id: `o_${o.id}`,
      name: maskName(o.shippingName),
      product: summarize(o.items.map((it) => it.productName)),
      at: (o.paidAt ?? o.createdAt).toISOString(),
    })),
  ];

  return list.sort((a, b) => b.at.localeCompare(a.at)).slice(0, OVERLAY_PURCHASE_LIMIT);
}
