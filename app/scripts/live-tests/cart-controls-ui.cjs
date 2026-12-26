require("../klivebox-sim-guard.cjs");
// app 폴더에서 격리 DB를 지정한 뒤 node --import tsx scripts/live-tests/cart-controls-ui.cjs
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const Module = require("node:module");
const puppeteer = require("puppeteer");
if (new URL(process.env.KLIVEBOX_DATABASE_URL).pathname !== "/klivebox_sim") throw Error("격리 DB 전용");
let buyer;
const load = Module._load;
Module._load = function(name, ...args) {
  if (name === "server-only") return {};
  if (name === "@/lib/auth") return { auth: async () => ({ user: buyer }) };
  return load.call(this, name, ...args);
};
require("../mall-tests/react-cache-for-sim.cjs");
const { prisma: db } = require("@/lib/prisma");
const orders = require("@/app/api/orders/route");
const api = require("@/app/api/cart/route");

async function build() {
  const entry = `
    import { createRoot } from "react-dom/client";
    import ProductBuySection from "@/components/shared/ProductBuySection";
    import CartClient from "@/components/shared/CartClient";
    import CartView from "@/components/mall/CartView";
    import LiveCartGroups from "@/components/live/LiveCartGroups";
    import { hasCartRoom, useLiveCart } from "@/lib/live/useLiveCart";
    function Live(){
      const { cartCount, cartItems, changeCartItem, cartItemLoading } = useLiveCart(true);
      return <div className="px-4"><LiveCartGroups items={cartItems} pendingId={cartItemLoading}
        onChange={(id,qty)=>changeCartItem(id,qty,alert)} onCheckout={url=>window.selected=url}/></div>;
    }
    const root=createRoot(document.querySelector("main"));
    if(location.pathname==="/buy") root.render(<ProductBuySection productName="시험 상품" basePrice={10000} stock={3}
      variants={[]} productId={window.ids.product} defaultSellerId={window.ids.seller} liveStreamId={window.ids.live}
      sessionInfo={{title:"오후 라이브",startedAt:window.ids.start}} fromLive/>);
    else if(location.pathname==="/live") root.render(<Live/>);
    else if(location.pathname==="/mall") {
      localStorage.setItem("klivebox-mall-cart-v1", JSON.stringify([{productId:"p",quantity:2}]));
      root.render(<CartView rate={0} shippingFee={0} freeOver={0}/>);
    } else fetch("/api/cart").then(r=>r.json()).then(({items})=>root.render(
      <CartClient initialItems={items.map(i=>({...i,...i.product,id:i.id,options:[],variantId:null,price:i.product.basePrice}))}/>));
  `;
  const bundle = await require("esbuild").build({
    stdin:{contents:entry, resolveDir:process.cwd(), loader:"tsx"}, jsx:"automatic",bundle:true,write:false,
    define:{"process.env.NODE_ENV":'"production"'},
    plugins:[{name:"local",setup(build){
      build.onResolve({filter:/^(next\/(navigation|link)|next-auth\/react|.*\/(AppDialog|ShopChromeProvider|MallViewerContext|BrandProvider))$/},args=>({path:args.path,namespace:"mock"}));
      build.onLoad({filter:/.*/,namespace:"mock"},()=>({resolveDir:process.cwd(),loader:"tsx",contents:`
        export const useSession=()=>({data:{user:{id:"buyer"}}});
        export const useRouter=()=>({refresh:()=>{},push:url=>window.selected=url});
        export const useAppDialog=()=>({appAlert:alert,appConfirm:async()=>true});
        export const useShopChrome=()=>({shop:location.pathname==="/shop"?{slug:"sample"}:null});
        export const useMallViewer=()=>({canBuy:true});
        export const mallBuyGate=()=>null;
        export const BrandSymbol=()=>null;
        export default function Link({children}){return <a>{children}</a>}
      `}));
    }}],
  });
  const config = {...require("../../tailwind.config.js"), content:[
    "./src/components/shared/Cart*.tsx", "./src/components/shared/ProductBuySection.tsx", "./src/components/live/LiveCartRow.tsx", "./src/components/mall/CartView.tsx",
  ]};
  const css = await require("postcss")([require("tailwindcss")(config)]).process("@tailwind base;@tailwind utilities;",{from:undefined});
  return {js:bundle.outputFiles[0].text,css:css.css};
}

async function main(){
  const {js,css} = await build();
  const tag="cart"+randomUUID().slice(0,8);
  const user=role=>db.user.create({data:{role,name:tag,email:role+tag+"@sim.test",isActive:true}});
  buyer=await user("BUYER");
  const seller=await db.sellerProfile.create({data:{userId:(await user("SELLER")).id,slug:tag,shopName:"테스트 셀러샵",isApproved:true}});
  const product=await db.product.create({data:{sellerId:seller.id,name:"시험 상품",slug:tag,basePrice:10000,shippingFee:3000,freeShippingThreshold:30000,freeShipping:false,isActive:true,isApproved:true,totalStock:3}});
  await db.address.create({data:{userId:buyer.id,name:"시험",phone:"01000000000",address1:"시험로",address2:"1호",isDefault:true}});
  const stream = (title,hours)=>db.liveStream.create({data:{
    sellerId:seller.id,title,startedAt:new Date(Date.now()-hours*3600000),shareCode:tag+hours,
    status:hours===1?"LIVE":"ENDED",endedAt:hours===1?null:new Date(Date.now()-2*3600000),products:{create:{productId:product.id}},
  }});
  const am=await stream("오전 라이브",6), pm=await stream("오후 라이브",1);
  const call=(method, data)=>api[method](new Request("http://127.0.0.1/api/cart",{method,body:data?JSON.stringify(data):undefined}));
  const add=()=>call("POST",{sellerId:seller.id,productId:product.id});
  const saved=()=>db.cartItem.findMany({where:{userId:buyer.id}});
  const row=(await (await add()).json()).item;
  const other=await db.product.create({data:{sellerId:seller.id,name:"다른 상품",slug:tag+"b",basePrice:5000,isActive:true,isApproved:true,totalStock:5}});
  const second=(await (await call("POST",{sellerId:seller.id,productId:other.id,quantity:2})).json()).item;
  await call("PATCH",{itemId:row.id,quantity:2});
  assert.equal((await call("PATCH",{itemId:row.id,quantity:4})).status,409);
  assert.equal((await call("DELETE",{})).status,400);
  assert.equal((await saved()).length,2);
  await call("DELETE",{itemId:row.id});
  assert.deepEqual((await saved()).map(r=>[r.id,r.quantity]),[[second.id,2]]);
  await call("DELETE",{itemId:second.id});
  console.log("잘못된 삭제 요청과 재고 초과 차단, 지정한 상품만 삭제 통과");
  const browser=await puppeteer.launch({headless:true,executablePath:process.env.CHROME_PATH||"C:/Program Files/Google/Chrome/Application/chrome.exe"});
  try{
    for(const path of ["live","shop","cart","mall","buy"]) for(const width of [320,1280]){
      if(path!=="mall" && path!=="buy"){
        for(const liveStreamId of [am.id,pm.id,pm.id])await call("POST",{sellerId:seller.id,productId:product.id,liveStreamId});
        assert.deepEqual((await saved()).map(row=>row.quantity).sort(),[1,2]);
        assert.equal((await call("DELETE",{})).status,400);
      }
      const page=await browser.newPage();
      page.setDefaultTimeout(7000);
      await page.setViewport({width,height:850,isMobile:width<600,hasTouch:width<600});
      await page.setRequestInterception(true);
      const errors=[];
      page.on("pageerror",e=>errors.push(e.message));
      page.on("request",async req=>{
        const url=new URL(req.url());
        if(url.hostname!=="127.0.0.1")return req.abort();
        if(url.pathname==="/"+path)return req.respond({contentType:"text/html; charset=utf-8",body:
          '<meta name="viewport" content="width=device-width"><style>'+css+'</style><body style="background:'+(path==='live'?'#101929':'#f8fafc')+'"><main style="max-width:'+(path==="live"?360:480)+'px;margin:auto"></main>'});
        const json=(value,status=200)=>req.respond({status,contentType:"application/json",body:JSON.stringify(value)});
        if(url.pathname==="/api/orders"){
          const res=await orders.POST(new Request(req.url(),{method:"POST",body:req.postData()}));
          return json(await res.json(),res.status);
        }
        if(url.pathname==="/api/cart"){
          const res=await call(req.method(),req.postData()?JSON.parse(req.postData()):undefined);
          return json(await res.json(),res.status);
        }
        if(url.pathname==="/api/mall/products")return json({products:[{id:"p",name:"시험 상품",options:[],listPrice:10000}]});
        return json({});
      });
      const selector=label=>'button[aria-label$="'+label+'"]';
      const click=async label=>{
        await page.waitForSelector(selector(label)+":enabled");
        if(width<600)await page.tap(selector(label));else await page.click(selector(label));
      };
      const check=async n=>{
        await page.waitForFunction(n=>document.querySelector('[role="group"] span')?.textContent===String(n)
          && document.body.innerText.includes(n+"0,000원"),{},n);
        const text=await page.evaluate(()=>document.body.innerText);
        if(path!=="live")assert.ok(text.includes("선택 상품 "+n+"개 주문하기"));
        if(path!=="mall"){
          assert.deepEqual((await saved()).map(row=>row.quantity).sort(),[1,n]);
          await page.waitForFunction(amount=>document.body.innerText.includes("전체 예상 결제액") &&
            document.body.innerText.includes(amount),{},n===3?"43,000원":n===2?"36,000원":"26,000원");
          if(n===3)assert.match(await page.evaluate(()=>document.body.innerText),/무료배송 달성/);
        }
      };
      try{
        await page.goto("http://127.0.0.1/"+path);
        if(path==="buy"){
          await page.evaluate(ids=>{window.ids=ids;},{product:product.id,seller:seller.id,live:pm.id,start:pm.startedAt.toISOString()});
          await page.addScriptTag({content:js});
          await click("수량 늘리기");
          await page.waitForFunction(()=>document.body.innerText.includes("예상 결제액 23,000원"));
          await page.click("button[data-strong]");
          const params=new URL(await page.evaluate(()=>window.selected),"http://127.0.0.1").searchParams;
          assert.equal(params.get("live"),pm.id);
          assert.equal(params.get("quantity"),"2");
          await page.evaluate(()=>Array.from(document.querySelectorAll("button")).find(b=>b.innerText==="장바구니").click());
          await page.waitForFunction(()=>document.body.innerText.includes("담"));
          const added=await saved();
          assert.deepEqual(added.map(i=>[i.liveStreamId,i.quantity]),[[pm.id,2]]);
          await call("DELETE",{itemId:added[0].id});
          assert.deepEqual(errors,[]);
          console.log(path,width,"구매창 수량·예상액·회차 유지·바로 구매와 담기 통과");
          continue;
        }
        await page.addScriptTag({content:js});
        await check(2);
        if(path!=="mall"){
          assert.equal(await page.$eval('[role="group"]',el=>el.offsetHeight),32);
          assert.match(await page.evaluate(()=>document.body.innerText),/오후 라이브[\s\S]*오전 라이브/);
          const box='section[data-testid="cart-group"] input[type="checkbox"]';
          await page.click(box);
          await page.waitForFunction(()=>document.body.innerText.includes("전체 예상 결제액") && document.body.innerText.includes("전체 선택 (1/2)"));
          assert.equal(await page.$eval('[data-testid="live-cart-checkout"]',el=>el.disabled),true);
          await page.click(box);
          await check(2);
          if(path==="live"){
            await page.click('[data-testid="live-cart-checkout"]');
            const id=(await saved()).find(i=>i.liveStreamId===pm.id).id;
            assert.equal(await page.evaluate(()=>window.selected),"/checkout?cart="+id);
          }
        }
        if(process.env.CART_CAPTURE)await page.screenshot({path:".klivebox/temp/cart-"+path+"-"+width+".png",fullPage:true});
        const button=await page.$eval(selector("삭제"),el=>({width:el.offsetWidth,height:el.offsetHeight,text:el.innerText,overflow:document.documentElement.scrollWidth>innerWidth}));
        assert.ok(button.width>=65 && button.height>=40 && button.text.includes("삭제") && !button.overflow, JSON.stringify(button));
        await click("수량 늘리기");await check(3);
        if(path!=="mall")assert.ok(await page.$(selector("수량 늘리기")+":disabled"));
        await click("수량 줄이기");await check(2);
        await click("수량 줄이기");await check(1);
        assert.ok(await page.$(selector("수량 줄이기")+":disabled"));
        await click("장바구니에서 삭제");
        if(path!=="mall"){
          await page.waitForFunction(()=>document.querySelectorAll('[data-testid="cart-group"]').length===1);
          assert.deepEqual((await saved()).map(row=>row.liveStreamId),[am.id]);
          await db.product.update({where:{id:product.id},data:{totalStock:0}});
          await page.reload();await page.addScriptTag({content:js});
          await page.waitForSelector(selector("수량 늘리기")+":disabled");
          await click("장바구니에서 삭제");
        }
        await page.waitForSelector(selector("장바구니에서 삭제"),{hidden:true});
        if(path!=="mall")await db.product.update({where:{id:product.id},data:{totalStock:3}});
        assert.deepEqual(await saved(),[]);
        assert.deepEqual(errors,[]);
        console.log(path,width,"2 → 3 → 2 → 1 → 삭제, 합계와 버튼 크기 통과");
      }catch(error){console.error(errors,await page.evaluate(()=>document.body.innerText.slice(-350)));throw error;}
      finally{await page.close();}
    }
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>db.$disconnect());
