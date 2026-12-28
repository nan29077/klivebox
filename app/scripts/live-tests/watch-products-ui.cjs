const { databaseUrl } = require("../klivebox-sim-guard.cjs");
// node --env-file=.env scripts/live-tests/watch-products-ui.cjs (송출자 검증은 --host 추가)
const assert = require("node:assert/strict");
const fs = require("node:fs");
const puppeteer = require("puppeteer");
const { PrismaClient } = require("../../src/generated/prisma");
const catalog = require("../../src/lib/mall/demo-catalog.json");

assert.equal(databaseUrl.host + databaseUrl.pathname, "127.0.0.1:43861/klivebox_dev");
const db = new PrismaClient({ datasourceUrl: databaseUrl.href });
const base = "http://127.0.0.1:3099";
const run = "watch-" + crypto.randomUUID().slice(0, 8);
const output = "../output/watch-products";
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function prepare(tx) {
  const user = (role, name) => tx.user.create({data:{role, name, email:run + role + "@example.invalid"}});
  const owner = await user("SELLER", "라이브 스튜디오");
  const buyer = await user("BUYER", "구매 점검");
  const seller = await tx.sellerProfile.create({data:{
    userId:owner.id, shopName:owner.name, slug:run, isApproved:true, featureLiveCommerce:true,
  }});
  const sellerId = seller.id;
  await tx.buyerProfile.create({data:{userId:buyer.id}});
  await tx.sellerSubscription.create({data:{userId:buyer.id,sellerId}});
  const products = [];
  for (const index of [1,2,3,4,5,6,12,9,15,16]) {
    const {name,thumbnail,listPrice} = catalog[index-1];
    const product = await tx.product.create({data:{
      sellerId,name,thumbnail,slug:run+index,basePrice:listPrice,priceModel:"SUPPLY",
      isActive:index!==6,isLiveOnly:index===16,isApproved:true,totalStock:index===2?0:20,shippingFee:3000,
      freeShipping:index===1,images:{create:{url:thumbnail,alt:name,sortOrder:0}},
      ...(index===12 ? {
        optionGroups:JSON.stringify([{groupName:"색상",options:["로즈","피치"]},{groupName:"구성",options:["단품","세트"]}]),
        variants:{create:[
          {name:"로즈/단품",price:12000,stock:4},{name:"로즈/세트",price:21000,stock:3},
          {name:"피치/단품",price:12000,stock:0},{name:"피치/세트",price:21000,stock:0},
        ]},
      } : {}),
    }});
    products.push(product.id);
    await tx.sellerShopProduct.create({data:{sellerId,productId:product.id,isActive:true,isApproved:true}});
  }
  const live = await tx.liveStream.create({data:{
    sellerId,shareCode:run,title:"오늘의 뷰티 라이브",status:"LIVE",startedAt:new Date(),
    platform:"YOUTUBE",externalUrl:"https://youtu.be/localtest01",
    products:{create:products.slice(0,9).map((productId,sortOrder)=>({
      productId,sortOrder,isActive:sortOrder===0,isVisible:sortOrder!==4,livePrice:sortOrder===0?16500:null,
    }))},
  }});
  const scheduled = await tx.liveStream.create({data:{
    sellerId,shareCode:run+"next",title:"다음 방송",status:"SCHEDULED",
    products:{create:[products[0],products[1],products[9]].map((productId,sortOrder)=>({productId,sortOrder,isActive:sortOrder===0}))},
  }});
  return {owner,sellerId,buyer,products,live,scheduled};
}

async function cleanup({owner,buyer,products,live,scheduled,sellerId}) {
  const ids = [live.id,scheduled.id];
  await db.$transaction([
    db.cartItem.deleteMany({where:{userId:buyer.id,productId:{in:products}}}),
    db.sellerSubscription.deleteMany({where:{userId:buyer.id,sellerId}}),
    db.setting.deleteMany({where:{key:{in:ids.map(id=>"live.productHistory."+id)}}}),
    db.liveStream.deleteMany({where:{id:{in:ids},sellerId}}),
    db.product.deleteMany({where:{id:{in:products},sellerId}}),
    db.user.deleteMany({where:{id:{in:[owner.id,buyer.id]},email:{startsWith:run}}}),
  ]);
}

async function checkHost(page, {products, live, scheduled}) {
  const row = n => '[data-host-product="'+products[n-1]+'"]';
  const list = '[role="dialog"] [data-testid="broadcast-products"]';
  const query = list + " input";
  const field = '[aria-label="방송 특가"]';
  const shot = async label => {
    await pause(350);
    await page.screenshot({path:output+"/host-"+label+".png"});
  };
  async function click(label, scope = "body") {
    const button = await page.waitForFunction((scope,label) =>
      [...document.querySelectorAll(scope+" button")].find(b=>b.offsetWidth && !b.disabled && b.innerText.trim()===label),
      {}, scope,label);
    await button.asElement().click();
  }
  async function type(selector,value) {
    const input = await page.waitForSelector(selector,{visible:true});
    await input.focus();
    await input.evaluate(el=>el.select());
    await page.keyboard.press("Backspace");
    if(value) await page.keyboard.sendCharacter(value);
  }
  const search = text => type(query,text);
  const active = n => page.waitForSelector(row(n)+' button[title="소개 종료"]:enabled');
  const open = async (width,height) => {
    await page.setViewport({width,height,isMobile:width<1024,hasTouch:width<1024});
    await page.goto(base+"/live/"+run+"/watch",{waitUntil:"domcontentloaded",timeout:90000});
    await click("상품번호 관리",'[data-testid="live-product-controls"]');
    await page.waitForSelector(list+" "+row(1));
  };
  page.setDefaultTimeout(90000);
  await open(390,844);
  for(const width of [320,390,430]){
    await page.setViewport({width,height:width===320?640:844,isMobile:true,hasTouch:true});
    await shot(width);
    assert(await page.$eval(list,el=>[el,...el.querySelectorAll("li,button")].every(e=>e.scrollWidth<=e.clientWidth+1)),width+"px 초과");
  }
  for(const term of ["7","#7","7번","틴트"]){
    await search(term);
    await page.waitForSelector(row(7));
    assert.equal((await page.$$(list+" li")).length,1);
  }
  await click("지금 소개",row(7));
  await active(7);
  await search("");
  await click("지난 상품",list);
  await page.waitForSelector(row(1));
  assert.equal((await page.$$(list+" li")).length,1);
  await click("전체",list);
  assert(await page.$eval(row(5)+' button[title="지금 소개"]',el=>el.disabled));
  await search("1번");
  await page.setViewport({width:320,height:640,isMobile:true,hasTouch:true});
  await click("가격 수정",row(1));
  await type(field,"30000");
  await click("저장 후 바로 소개");
  await page.waitForSelector('[role="dialog"] [role="alert"]');
  await type(field,"15000");
  await page.waitForFunction(()=>!document.body.innerText.includes("7번 상품을 소개하고 있어요."));
  await shot("price");
  assert(await page.$eval(field,el=>{const dlg=el.closest('[role="dialog"]');return dlg.scrollWidth<=dlg.clientWidth;}));
  await click("저장 후 바로 소개");
  await active(1);
  assert.equal(await page.$eval(query,el=>el.value),"1번");
  const read = async () => db.liveStreamProduct.findMany({where:{liveStreamId:live.id},orderBy:{sortOrder:"asc"}});
  assert.equal(Number((await read())[0].livePrice),15000);
  await click("가격 수정",row(1));
  await type(field,"14000");
  await click("가격 저장");
  await page.waitForSelector(field,{hidden:true});
  assert.equal(Number((await read())[0].livePrice),14000);
  assert.equal(Number((await db.product.findUniqueOrThrow({where:{id:products[0]}})).basePrice),22000);
  assert.equal((await db.liveStreamProduct.findFirstOrThrow({where:{liveStreamId:scheduled.id,productId:products[0]}})).livePrice,null);
  await search("저그");
  await click("추가 후 소개",list);
  await active(10);
  assert.deepEqual((await read()).map(r=>r.productId),products);
  await open(1440,940);
  await active(10);
  await shot("pc");
  await click("지난 상품",list);
  assert.deepEqual(await page.$$eval(list+" li",els=>els.map(el=>el.dataset.hostProduct)),[products[0],products[6]]);
  await click("지금 소개",row(7));
  await page.waitForSelector(row(10));
  await click("소개 중",list);
  await active(7);
  await click("소개 종료",row(7));
  await page.waitForSelector(row(7),{hidden:true});
  assert(!(await read()).some(r=>r.isActive));
  console.log("송출자 검색·소개·이력·가격 변경·오류 차단·다른 회차 보호·보유 상품 추가 및 모바일·PC 통과");
}

async function check(page,{owner,buyer,products,live,scheduled}) {
  const {encode} = await import("next-auth/jwt");
  const name = "klivebox.session";
  const token = u => encode({secret:process.env.AUTH_SECRET,salt:name,token:{
    sub:u.id,role:u.role,email:u.email,name:u.name,mfaVerified:true,sellerSlug:u.role==="SELLER"?run:null,
  }});
  const cookie = name+"="+await token(owner);
  async function change(action,body) {
    const res = await fetch(base+"/api/live",{method:"POST",headers:{cookie,"Content-Type":"application/json"},
      body:JSON.stringify({action,liveId:live.id,...body})});
    assert(res.ok,await res.text());
  }
  const feature = n => change("switch_product",{productId:products[n-1]});
  const scheduledDetail = async () => (await (await fetch(base+"/api/live?mode=detail&code="+scheduled.shareCode)).json()).live;
  assert.equal((await scheduledDetail()).products.find(p=>p.productId===products[9]).saleState,"WAIT");
  const host = process.argv.includes("--host");
  await page.setCookie({name,value:await token(host ? owner : buyer),url:base,httpOnly:true});
  await page.setRequestInterception(true);
  let cartPosts = 0;
  const forbidden = [];
  page.on("request",req=>{
    const url = new URL(req.url());
    if(["data:","blob:","about:"].includes(url.protocol)) return req.continue();
    if(url.origin===base && /^\/mall\/products\/d\d+\.webp$/.test(url.pathname)) return req.respond({contentType:"image/webp",body:fs.readFileSync("public"+url.pathname)});
    if(url.pathname==="/mall/live-demo/v2/live-1.mp4" && url.origin===base) return req.respond({contentType:"video/mp4",body:fs.readFileSync("public"+url.pathname)});
    if(url.hostname==="www.youtube-nocookie.com") return req.respond({contentType:"text/html",body:
      '<body style="margin:0;background:#111"><video style="width:100%;height:100%" autoplay muted loop playsinline src="'+base+'/mall/live-demo/v2/live-1.mp4"></video></body>'});
    if(url.origin!==base) return req.abort();
    if(url.pathname==="/api/cart" && req.method()==="POST") cartPosts++;
    if(url.pathname.startsWith("/api/orders") && JSON.parse(req.postData() || "{}").quoteOnly===true) return req.continue();
    if(/^\/(api\/(orders|payment)|checkout)/.test(url.pathname)) {
      forbidden.push(url.pathname);
      return req.abort();
    }
    return req.continue();
  });
  page.setDefaultTimeout(45000);
  page.on("pageerror",e=>console.error("화면 오류",e.message));
  if (host) {
    const access = await fetch(base+"/api/live?mode=product_access&liveId="+live.id,{headers:{cookie}});
    assert.equal((await access.json()).canManage,true);
    await checkHost(page,{products,live,scheduled});
    assert.deepEqual(forbidden,[]);
    return;
  }
  await feature(7);
  await feature(1);
  const shot = async label => {console.log(label);await page.waitForFunction(()=>[...document.querySelectorAll("[data-product-id] img")].every(i=>i.naturalWidth>0));await pause(400);await page.screenshot({path:output+"/"+label+".png"});};
  const view = (width,height) => page.setViewport({width,height,isMobile:width<1024,hasTouch:width<1024});
  const row = n => '[data-product-id="'+products[n-1]+'"]';
  const buy = n => row(n)+' [data-testid="live-list-buy"]';
  const cart = n => row(n)+' [data-testid="live-list-cart"]';
  const field = 'input[placeholder="상품명 또는 상품번호 검색"]';
  const results = '[data-testid="live-product-results"]';
  const featured = '[data-testid="live-featured-product"]';
  const wait = (selector,context=page) => context.waitForSelector(selector,{visible:true});
  const open = async () => {
    await wait(featured);
    await page.waitForFunction(()=>[...document.querySelectorAll("button")].some(x=>x.innerText.includes("라이브상품")));
    await page.evaluate(()=>[...document.querySelectorAll("button")].find(x=>x.innerText.includes("라이브상품")).click());
    await wait(field);
  };
  const count = async n => page.waitForFunction((sel,n)=>document.querySelectorAll(sel+" [data-product-id]").length===n,{},results,n);
  const search = async text => {
    await page.click(field,{clickCount:3});
    await page.keyboard.press("Backspace");
    if(text) await page.keyboard.sendCharacter(text);
    await pause(100);
  };
  await view(390,844);
  await page.goto(base+"/live/"+run+"/watch",{waitUntil:"domcontentloaded"});
  await open();
  await count(8);
  // 시청자는 입장 이후 채팅만 본다. 개발 서버가 느릴 때도 실제 입장 뒤에 테스트 메시지를 넣는다.
  await db.liveStream.update({where:{id:live.id},data:{
    chatMessages:{create:{nickname:"진행자",message:"오늘 소개할 상품을 확인해 주세요."}},
  }});
  assert.equal(await page.$(row(5)),null);
  for(const n of [2,6]) assert(await page.$(cart(n)+":disabled") && await page.$(buy(n)+":disabled"));
  await shot("390-list");
  const player = await page.$('iframe[src*="youtube-nocookie"]');
  assert(player);
  for(const term of ["7","#7","7번","틴트"]) {
    await search(term);
    await count(1);
    assert(await page.$(row(7)));
  }
  await search("멀티패드");
  await count(0);
  assert.match(await page.$eval(results,e=>e.innerText),/검색 결과가 없습니다/);
  await search("다이브인");
  await count(4);
  await page.click('[role="switch"]');
  await count(3);
  assert.equal(await page.$(row(2)),null);
  await page.click('[aria-label="검색어 지우기"]');
  await count(7);
  await feature(3);
  await feature(7);
  await page.waitForFunction(sel=>document.querySelector(sel)?.innerText.includes("틴트"),{},featured);
  const order = () => page.$$eval('[aria-label="지난 상품"] [data-product-id]',els=>els.map(el=>el.dataset.productId));
  assert.deepEqual(await order(),[products[2],products[0]]);
  await change("toggle_visible",{productId:products[6],visible:false});
  await count(6);
  await change("toggle_visible",{productId:products[6],visible:true});
  await count(7);
  assert.deepEqual(await order(),[products[6],products[2],products[0]]);
  await feature(1);
  await change("update_products",{productIds:products});
  await count(8);
  assert(await page.$(row(10)));
  assert(await player.evaluate(el=>el.isConnected));
  await page.waitForFunction(()=>document.body.innerText.includes("오늘 소개할 상품을 확인해 주세요."));
  const video = await player.contentFrame();
  await video.waitForFunction(()=>document.querySelector("video")?.currentTime>0 && !document.querySelector("video").paused);
  console.log("검색, 품절 제외, 소개 전환·재소개, 숨김, 상품 추가, 플레이어 유지 통과");
  await page.reload({waitUntil:"domcontentloaded"});
  await open();
  console.log("재입장 확인");
  assert.deepEqual(await order(),[products[6],products[2]]);
  assert((await scheduledDetail()).products.every(p=>!p.isActive && p.pastRank==null));
  const close = '[aria-label="구매창 닫기"]';
  const frame = async () => (await wait('iframe[title="상품 상세"]')).contentFrame();
  const confirm = async ctx => {
    await wait('[role="alertdialog"]',ctx);
    await ctx.evaluate(()=>[...document.querySelectorAll('[role="alertdialog"] button')].find(x=>x.innerText==="확인").click());
  };
  await page.click(buy(1));
  const plain = await frame();
  await wait('[aria-label$="수량 늘리기"]',plain);
  await plain.waitForFunction(()=>document.body.innerText.includes("예상 결제액"));
  // 구매창이 포커스를 얻을 때 견적 재조회가 일어나도 첫 터치가 수량 버튼에 도달해야 한다.
  const increment = async ctx => {
    const plus = await ctx.$('[aria-label$="수량 늘리기"]');
    const target = await plus.boundingBox();
    await page.touchscreen.tap(target.x + target.width / 2, target.y + target.height / 2);
  };
  await increment(plain);
  await plain.waitForFunction(()=>document.body.innerText.includes("33,000원"));
  assert.equal(cartPosts,0);
  console.log("일반 상품 수량 변경 통과");
  await page.click(close);
  await page.$eval(cart(1),el=>{el.click();el.click();});
  await confirm(page);
  const badge = n => page.waitForFunction(n=>document.querySelector('button[aria-label="장바구니"]')?.innerText===String(n),{},n);
  await badge(1);
  console.log("일반 상품 확인, 장바구니 수량 갱신 통과");
  assert.equal(cartPosts,1);
  await page.click('[role="switch"]');
  await search("7번");
  await count(1);
  await shot("390-search");
  await page.click(buy(7));
  const opts = await frame();
  await wait("h2",opts);
  assert(await opts.evaluate(()=>document.querySelector("h2").getBoundingClientRect().top<60));
  assert(await opts.evaluate(()=>["구매하기","장바구니"].every(text=>[...document.querySelectorAll("button")].some(x=>x.innerText===text&&x.disabled))));
  await page.click(close);
  assert.equal(await page.$eval(field,el=>el.value),"7번");
  assert(await page.$('[role="switch"][aria-checked="true"]'));
  await page.click('[aria-label="검색어 지우기"]');
  await feature(3);
  await page.waitForFunction(s=>document.querySelector(s)?.innerText.includes("크림"),{},featured);
  await page.$eval(results,el=>{el.scrollTop=136;});
  await pause(250);
  const scroll = ()=>page.$eval(results,el=>el.scrollTop);
  const before = await scroll();
  assert(before>0);
  await page.$eval(cart(7),el=>el.click());
  const sheet = await frame();
  await wait("h2",sheet);
  await sheet.waitForFunction(()=>document.querySelector('[data-product-buy-bar]')?.closest(".public-app-surface, .hq-legacy")?.style.getPropertyValue("--product-buy-height"));
  const option = async text => sheet.evaluate(text=>[...document.querySelectorAll("button")].find(el=>el.innerText===text).click(),text);
  assert(await sheet.evaluate(()=>[...document.querySelectorAll("button")].some(el=>el.innerText.includes("피치")&&el.disabled)));
  await option("로즈");
  await option("단품");
  await sheet.waitForFunction(()=>document.body.innerText.includes("남은 수량 4개"));
  await option("세트");
  await sheet.waitForFunction(()=>document.body.innerText.includes("남은 수량 3개"));
  await sheet.waitForFunction(()=>document.body.innerText.includes("예상 결제액"));
  await increment(sheet);
  await sheet.waitForFunction(()=>document.body.innerText.includes("42,000원"));
  await sheet.waitForFunction(()=>document.body.innerText.includes("예상 결제액"));
  await shot("390-options");
  console.log("옵션 확인 통과");
  await sheet.waitForFunction(()=>[...document.querySelectorAll("button")].some(x=>x.innerText==="장바구니"&&!x.disabled));
  await option("장바구니");
  await confirm(sheet);
  await badge(3);
  assert.equal(cartPosts,2);
  assert.equal(await page.$(close),null);
  assert.equal(await scroll(),before);
  assert.equal(await db.cartItem.count({where:{userId:buyer.id,liveStreamId:live.id}}),2);
  console.log("새로고침, 회차 분리, 특가, 필수 옵션·품절 조합, 합계, 연속 담기·복귀 통과");
  await db.productVariant.updateMany({where:{productId:products[6]},data:{stock:0}});
  await page.waitForSelector(row(7),{hidden:true});
  await page.click('[role="switch"]');
  await wait(cart(7)+":disabled");
  await feature(1);
  await page.waitForFunction(s=>document.querySelector(s)?.innerText.includes("세럼"),{},featured);
  await page.$eval(results,e=>{e.scrollTop=0;});
  for(const [w,h] of [[320,640],[390,844],[430,932],[1440,950]]) {
    await view(w,h);
    if(w>1000) await page.reload({waitUntil:"domcontentloaded"});
    await wait(buy(1));
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const rect = async s => page.$eval(s,el=>el.getBoundingClientRect().toJSON());
    const a = await rect(cart(1)), b = await rect(buy(1));
    assert(a.right<=b.left && b.right<=w && a.top===b.top);
    if(w!==390) await shot(w+"-list");
    if(w<1024){
      await page.waitForFunction(()=>!document.body.innerText.includes("장바구니에 담았어요."));
      await page.click('[aria-label="상품 목록 닫기"]');
      const account = 'header[aria-label="라이브 방송 메뉴"] a span[title]';
      await wait(account);
      await page.evaluate(()=>document.fonts.ready);
      const oneLine = await page.$eval(account,el=>{
        const css = getComputedStyle(el);
        return el.textContent==="라이브 스튜디오" && el.clientWidth>0 && el.scrollWidth<=el.clientWidth &&
          el.clientHeight<=Math.ceil(parseFloat(css.lineHeight)) && css.whiteSpace==="nowrap" && css.textOverflow==="ellipsis";
      });
      assert(oneLine,w+"px 계정 이름이 줄바꿈이나 잘림 없이 한 줄로 보여야 합니다.");
      await shot(w+"-featured");
      await open();
    }
  }
  await search("#7");
  await count(1);
  assert(await page.$(cart(7)+":disabled"));
  await search("1번");
  await page.click(buy(1));
  await wait('[aria-label$="수량 늘리기"]');
  await db.productVariant.updateMany({where:{productId:products[6],name:"로즈/단품"},data:{stock:4}});
  await page.goto(base+"/products/"+products[6]+"?sellerId="+live.sellerId,{waitUntil:"domcontentloaded"});
  await wait("[data-product-buy-bar]");
  assert(await page.evaluate(()=>{
    const heading = [...document.querySelectorAll("h2")].find(el=>el.innerText==="옵션 선택");
    return document.querySelector("h1").getBoundingClientRect().top < heading.getBoundingClientRect().top &&
      !document.body.innerText.includes("총 상품금액") &&
      [...document.querySelectorAll("button")].some(el=>el.innerText==="구매하기" && !el.disabled);
  }));
  console.log("일반 쇼핑몰 상품 상세, 채팅, 영상 재생, 판매 예정 통과");
  assert.deepEqual(forbidden,[]);
  console.log("재고 소진, 모바일 320·390·430, PC 검색·구매창 통과");
}

(async () => {
  fs.mkdirSync(output,{recursive:true});
  const browser = await puppeteer.launch({headless:true,executablePath:process.env.CHROME_PATH || undefined});
  let fixture;
  try {
    fixture = await db.$transaction(prepare,{timeout:20000});
    const page = await browser.newPage();
    try {await check(page,fixture);}
    catch(e) {
      await page.screenshot({path:output+"/failure.png"});
      console.error(await page.evaluate(()=>document.body.innerText.slice(0,160)));
      for (const f of page.frames().filter(f=>f.url().includes("/products/"))) console.log(await f.evaluate(()=>document.body.innerText.slice(0,450)));
      throw e;
    }
  } finally {
    await browser.close();
    if(fixture) await cleanup(fixture);
    await db.$disconnect();
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
