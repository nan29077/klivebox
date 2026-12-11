import "./klivebox-sim-guard.cjs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../src/lib/prisma";
import { computeShipping } from "../src/lib/mall/pricing";
import { readCampaign } from "../src/lib/klivebox/campaign";

async function verify() {
  // Next의 요청 캐시가 없는 독립 검증 프로세스에서는 DB 조회를 그대로 실행한다.
  const react = require("react");
  react.cache ??= (query: Function) => query;
  const { cancelOrder, loadMallRates, placeOrder } = await import("../src/lib/mall/core");
  const { loadGroupCatalog } = await import("../src/lib/klivebox/groupCatalog");
  const tag = "klb-stock-test-" + randomUUID();
  const ids = Array.from({ length: 10 }, (_, i) => tag + "-" + i);
  const buyers = ids.map(id => id + "-buyer");
  const starts = new Date(Date.now() + 3600000);
  const ends = new Date(Date.now() + 86400000);
  assert.throws(() => readCampaign("GROUP", 100, ends.toISOString(), ends.toISOString()), /시작 일시/);
  assert.throws(() => readCampaign("GROUP", 100, ends.toISOString(), "잘못된 일시"), /시작 일시/);
  try {
    await prisma.product.create({ data: { id: tag, name: tag, slug: tag, basePrice: 15000, naverLowestPrice: 20000,
      totalStock: 300, groupLimit: 100, groupStartsAt: starts, groupEndsAt: ends, saleChannel: "GROUP", isActive: true, isApproved: true } });
    await prisma.mallProduct.create({ data: { id: tag, linkedProductId: tag, name: tag, listPrice: 20000, supplyPrice: 8000 } });
    for (const [i,id] of ids.entries()) {
      await prisma.user.create({data:{id,email:id+"@klivebox.test",role:"SELLER",name:"검증 셀러",
        sellerProfile:{create:{id,slug:id,shopName:"검증 몰",isApproved:true,groupStore:{create:{coupon:randomUUID().slice(0,18)}},groupListings:{create:{productId:tag}}}}}});
      await prisma.user.create({data:{id:buyers[i],email:buyers[i]+"@klivebox.test",name:"검증 구매자",role:"BUYER"}});
    }
    const rates=await loadMallRates(prisma);
    const order = (index:number,quantity:number,requestId=String(randomUUID())) => {
      const line={productId:tag,name:tag,quantity,unitListPrice:20000,unitSupply:8000,shippingFee:0};
      const total = quantity*20000;
      return placeOrder(prisma,{userId:buyers[index], items:[{productId:tag,quantity}], group:{
        slug:ids[index],coupon:"",requestId,expectedUnit:20000,expectedTotal:total+computeShipping([line],total,rates)
      }});
    };
    const reserved=async()=> (await prisma.product.findUniqueOrThrow({where:{id:tag}})).groupReserved;
    const scheduled=(await loadGroupCatalog(ids[0],false,[tag])).products[0];
    assert.equal(scheduled.starts,starts.getTime());
    assert.equal(scheduled.available,false);
    assert.equal(scheduled.left,100);
    await Promise.all(ids.map((_,i)=>assert.rejects(order(i,1),/아직 공동구매가 시작되지/)));
    assert.equal(await reserved(),0);
    assert.equal(await prisma.mallOrderItem.count({where:{productId:tag}}),0);
    await prisma.product.update({where:{id:tag},data:{groupStartsAt:new Date(Date.now()-1000)}});
    assert.equal((await loadGroupCatalog(ids[0],false,[tag])).products[0].available,true);
    for(let i=0;i<10;i++) await order(i,9);
    const attempts=await Promise.allSettled(ids.map((_,i)=>order(i,2)));
    const accepted=attempts.filter(a=>a.status==="fulfilled");
    assert.equal(accepted.length,5,JSON.stringify(attempts.map(a=>a.status==="rejected" ? String(a.reason) : "ok")));
    assert.ok(attempts.every(a=>a.status==="fulfilled" || String(a.reason).includes("남은 수량")));
    assert.equal(await reserved(),100);
    const first=accepted[0];
    if(first.status!=="fulfilled") throw Error("주문 검증 실패");
    await cancelOrder(prisma,first.value.id);
    assert.equal(await reserved(),98);
    await prisma.product.update({where:{id:tag},data:{groupStartsAt:null}});
    const requestId=randomUUID();
    const last=await order(0,2,requestId);
    assert.equal((await order(0,2,requestId)).id,last.id);
    assert.equal(await reserved(),100);
    await cancelOrder(prisma,last.id);
    await prisma.product.update({where:{id:tag},data:{groupEndsAt:new Date(Date.now()-1000)}});
    await assert.rejects(order(1,1),/마감/);
    assert.equal(await reserved(),98);
    console.log("시작 전 진열 및 주문 차단, 시작 후 판매, 10개 몰 합산 100개, 기존 상품 호환, 취소·마감 검증 통과");
  } finally {
    await prisma.mallOrder.deleteMany({where:{items:{some:{productId:tag}}}});
    await prisma.mallProduct.deleteMany({where:{id:tag}});
    await prisma.product.deleteMany({where:{id:tag}});
    await prisma.user.deleteMany({where:{id:{in:[...ids,...buyers]}}});
    await prisma.$disconnect();
  }
}
verify().catch(error=>{ console.error(error); process.exitCode=1; });
