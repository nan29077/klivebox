import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../src/lib/prisma";
import { computeShipping } from "../src/lib/mall/pricing";

async function verify() {
  // Next의 요청 캐시가 없는 독립 검증 프로세스에서는 DB 조회를 그대로 실행한다.
  const react = require("react");
  react.cache ??= (query: Function) => query;
  const { cancelOrder, loadMallRates, placeOrder } = await import("../src/lib/mall/core");
  const tag = "klb-stock-test-" + randomUUID();
  const ids = Array.from({ length: 10 }, (_, i) => tag + "-" + i);
  const buyers = ids.map(id => id + "-buyer");
  try {
    await prisma.product.create({ data: { id: tag, name: tag, slug: tag, basePrice: 15000, naverLowestPrice: 20000,
      totalStock: 300, groupLimit: 100, groupEndsAt: new Date(Date.now() + 86400000), saleChannel: "GROUP", isActive: true, isApproved: true } });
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
    for(let i=0;i<10;i++) await order(i,9);
    const attempts=await Promise.allSettled(ids.map((_,i)=>order(i,2)));
    const accepted=attempts.filter(a=>a.status==="fulfilled");
    assert.equal(accepted.length,5,JSON.stringify(attempts.map(a=>a.status==="rejected" ? String(a.reason) : "ok")));
    assert.ok(attempts.every(a=>a.status==="fulfilled" || String(a.reason).includes("남은 수량")));
    const reserved=async()=> (await prisma.product.findUniqueOrThrow({where:{id:tag}})).groupReserved;
    assert.equal(await reserved(),100);
    const first=accepted[0];
    if(first.status!=="fulfilled") throw Error("주문 검증 실패");
    await cancelOrder(prisma,first.value.id);
    assert.equal(await reserved(),98);
    const requestId=randomUUID();
    const last=await order(0,2,requestId);
    assert.equal((await order(0,2,requestId)).id,last.id);
    assert.equal(await reserved(),100);
    await cancelOrder(prisma,last.id);
    await prisma.product.update({where:{id:tag},data:{groupEndsAt:new Date(Date.now()-1000)}});
    await assert.rejects(order(1,1),/마감/);
    assert.equal(await reserved(),98);
    console.log("10개 몰 합산 한도 100개, 동시 주문, 취소 복구, 재시도 중복 방지, 마감 차단 통과");
  } finally {
    await prisma.mallOrder.deleteMany({where:{items:{some:{productId:tag}}}});
    await prisma.mallProduct.deleteMany({where:{id:tag}});
    await prisma.product.deleteMany({where:{id:tag}});
    await prisma.user.deleteMany({where:{id:{in:[...ids,...buyers]}}});
    await prisma.$disconnect();
  }
}
verify().catch(error=>{ console.error(error); process.exitCode=1; });
