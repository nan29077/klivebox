// 브라우저 단위 회귀 검사. 주문·주소·PG 요청은 모두 가로채며 네트워크로 내보내지 않는다.
const assert = require("node:assert/strict");
const puppeteer = require("puppeteer");
const esbuild = require("esbuild");
const { planBundleShipping } = require("@/lib/quickProductShipping");

async function main() {
  const entry = `
    import {createRoot} from "react-dom/client";
    import Checkout from "@/app/(public)/checkout/CheckoutClient";
    window.SendPay=window.payResultSubmit=()=>{};
    const item={itemType:'PRODUCT',productId:'product',sellerId:'seller',liveStreamId:'live',name:'라이브 상품',
      stock:20,price:10000,quantity:1,sellerName:"시험 셀러",shippingFee:3000,freeShippingThreshold:50000};
    const props=location.search ? {items:[{...item,cartItemId:"row"}]} : {item};
    createRoot(document.getElementById("root")).render(<Checkout {...props} payMethods={["CARD"]}/>);
  `;
  const bundle = await esbuild.build({
    stdin:{contents:entry,resolveDir:process.cwd(),loader:"tsx"},jsx:"automatic",bundle:true,write:false,
    define:{"process.env.NODE_ENV":'"production"'},
    plugins:[{name:"local",setup(build){
      build.onResolve({filter:/^(next\/(navigation|link)|@\/components\/shared\/AppDialog)$/},a=>({path:a.path,namespace:"mock"}));
      build.onLoad({filter:/.*/,namespace:"mock"},()=>({contents:`
        export const useRouter=()=>({refresh:()=>{},replace:()=>{}});
        export const useAppDialog=()=>({appAlert:async msg=>window.lastAlert=msg,appConfirm:async()=>true});
        export default function Link(){return null;}
      `}));
    }}],
  });
  const browser = await puppeteer.launch({executablePath:process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
  try {
    for(const mobile of [true,false]) for(const cart of [true,false]) {
      const page=await browser.newPage();
      page.setDefaultTimeout(7000);
      await page.setViewport({width:mobile?375:1280,height:800,isMobile:mobile});
      if(mobile) await page.setUserAgent("Mozilla/5.0 (Linux; Android 14) Mobile");
      const errors=[];
      page.on("pageerror",e=>errors.push(e.message));
      let failed=false, pending=true, created=0, launched=false;
      const item={price:10000,quantity:1,shippingFee:3000,freeShippingThreshold:50000};
      await page.setRequestInterception(true);
      page.on("request",async req=>{
        const url=new URL(req.url());
        const json=(data,status=200)=>req.respond({status,contentType:"application/json",body:JSON.stringify(data)});
        const html=body=>req.respond({status:200,contentType:"text/html; charset=utf-8",body});
        if(url.hostname!=="127.0.0.1")return req.abort();
        if(url.pathname==="/")return html('<meta name="viewport" content="width=device-width"><main id="root"></main>');
        if(url.pathname==="/api/addresses")return json({address:{id:"saved"},addresses:[{id:"default",isDefault:true,name:"시험",phone:"010-0000-0000",address1:"서울 시험로 1",address2:"101호"}]});
        if(url.pathname==="/api/orders"){
          const data=JSON.parse(req.postData());
          assert.equal(!!data.items[0].cartItemId,cart);
          if(!data.quoteOnly){
            assert.equal(data.expectedTotal,7000);
            assert.equal(data.expectedQuote.previousAmount,40000);
            assert.ok(data.attempt);
            if(++created===1)return json({code:"TOTAL_CHANGED",error:"새 금액을 다시 확인해 주세요."},409);
            return json({order:{id:"order1"}},201);
          }
          const addr=data.shippingAddress;
          if(addr.endsWith("102호")&&!failed){ failed=true;return json({error:"조회 실패"},503); }
          if(addr.endsWith("104호")&&pending)return json({code:"PENDING",pending:{id:"mine",orderNumber:"KBTEST",canAbort:true}},409);
          const otherAddress=addr.endsWith("102호");
          const previous=otherAddress?[]:[{items:[{...item,quantity:addr.endsWith("103호")?4:3}],shippingFee:3000}];
          return json({quote:{...planBundleShipping([item],previous),discount:0,otherAddress}});
        }
        if(url.pathname==="/api/orders/mine/abort"){pending=false;return json({ok:true});}
        if(url.pathname==="/api/payments/seedpay/launch"){
          launched=true;
          assert.equal(url.searchParams.has("full"),mobile);
          return html("테스트 결제창");
        }
        return json({});
      });
      await page.goto("http://127.0.0.1/"+(cart?"?cart=row":""));
      await page.addScriptTag({content:bundle.outputFiles[0].text});
      const wait=text=>page.waitForFunction(t=>document.body.innerText.includes(t),{},text);
      const change=async value=>{
        const blocked=await page.evaluate(v=>{
          const input=document.querySelector("#address-detail-input");
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,v);
          input.dispatchEvent(new Event("input",{bubbles:true}));
          return document.querySelector("button[data-strong]").disabled && !document.querySelector("[data-shipping-notice]");
        },value);
        assert.ok(blocked);
      };
      const click=txt=>page.evaluate(t=>[...document.querySelectorAll("button")].find(b=>b.textContent.includes(t)).click(),txt);
      try {
        await wait("앞서 배송비를 결제하셔서 이번 주문은 함께 발송돼요.");
        await change("102호");
        await wait("조회 실패");
        await click("배송비 다시 조회");
        await wait("이전 주문과 배송지가 달라 별도로 발송돼요.");
        await wait("13,000원 결제하기");
        await change("104호");
        await wait("내 주문 확인");
        await click("결제 취소 후 다시 시도");
        await wait("10,000원 결제하기");
        await change("103호");
        await wait("7,000원 결제하기");
        for(const text of ["이전 구매액","이번 구매액","50,000원","차감 배송비","최종 결제액"])await wait(text);
        await click("7,000원 결제하기");
        await page.waitForFunction(()=>window.lastAlert?.includes("다시 확인"));
        assert.equal(launched,false);
        await wait("7,000원 결제하기");
        await click("7,000원 결제하기");
        await page.waitForFunction(()=>document.body.innerText.includes("테스트 결제창")||document.querySelector("iframe"));
        await page.waitForNetworkIdle();
        assert.equal(launched,true);
        assert.equal(created,2);
        assert.deepEqual(errors,[]);
        console.log(mobile?"모바일":"PC",cart?"장바구니":"바로 구매","주소 변경·실패·재시도·대기 취소·재확인·결제창 통과");
      } catch(e){console.error(errors,await page.evaluate(()=>document.body.innerText.slice(-440)));throw e;}
      await page.close();
    }
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
