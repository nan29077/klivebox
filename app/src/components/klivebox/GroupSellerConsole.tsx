import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { MallOrderStatus, Prisma } from "@/generated/prisma";
import { revalidatePath } from "next/cache";
import { MALL_ORDER_STATUS_LABEL } from "@/lib/mall/orderView";
import { mallSellerBalance } from "@/lib/mall/payout";
import { prisma } from "@/lib/prisma";
import { myGroupStore, shopPath } from "@/lib/klivebox/group";
import { groupSellerRoutes as routes } from "@/lib/klivebox/groupRoutes";
import { dateText, priceText } from "@/lib/klivebox/storefrontDisplay";
import SalesCalendar from "@/components/shared/SalesCalendar";
import { courierLabel, courierTrackUrl } from "@/lib/courier";
import { kstYmd, kstMonthRange, currentKstMonth } from "@/lib/dailySales";
import { Icon } from "@/components/shared/Icon";
import SellerMallPayout from "@/components/mall/SellerMallPayout";
import ShowMore, { listLimit } from "@/components/klivebox/ShowMore";
import GroupMembersPanel from "./GroupMembersPanel";
import GroupSellerStudio from "./GroupSellerStudio";

const sections = {
  home: "대시보드", products: "상품 관리", orders: "주문 관리", shipping: "배송 현황",
  settlements: "정산·출금", members: "회원 관리", inquiries: "고객 문의", share: "쿠폰·추천 링크", settings:"설정",
} as const;

// 내 몰 고객의 '이 주문 문의하기' 답변. 취소·반품·교환 요청은 환불이 걸려 있어 본사(K 브랜드몰 > CS 요청)가 처리한다.
async function answerInquiry(form: FormData) {
  "use server";
  const store = await myGroupStore();
  const id = String(form.get("id") || "");
  const answer = String(form.get("answer") || "").trim().slice(0, 2000);
  const cs = await prisma.mallCsRequest.findFirst({ where: { id, type: "INQUIRY", status: "RECEIVED", order: { groupSellerId: store.sellerId } }, select: { id: true } });
  if (!cs) notFound();
  if (!answer) redirect(routes.inquiries + "?notice=" + encodeURIComponent("답변 내용을 입력해 주세요."));
  await prisma.mallCsRequest.update({ where: { id: cs.id }, data: { adminMemo: answer, status: "DONE", answeredAt: new Date() } });
  revalidatePath(routes.inquiries);
  redirect(routes.inquiries + "?notice=" + encodeURIComponent("답변을 등록했습니다. 고객의 내 주문 화면에 보여요."));
}

async function saveSettings(form: FormData) {
  "use server";
  const store=await myGroupStore();
  const csHours=String(form.get("csHours") || "").trim().slice(0,160);
  await prisma.sellerProfile.update({where:{id:store.sellerId},data:{csHours:csHours || null}});
  revalidatePath(shopPath(store.seller.slug));
  redirect(routes.settings+"?notice="+encodeURIComponent("설정을 저장했습니다."));
}

export default async function GroupSellerConsole({ section = "home", query = {} }: { section?: string; query?: { q?: string; notice?: string; status?: string; n?: string } }) {
  if (!Object.hasOwn(sections, section)) notFound();
  if (section === "products" || section === "share") return <GroupSellerStudio section={section} notice={query.notice}/>;
  const store = await myGroupStore();
  const sellerId = store.sellerId;
  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-100 bg-[#edf1ff] px-4 py-4 sm:px-6">
      <div><h1 className="text-xl font-bold text-gray-900">{sections[section as keyof typeof sections]}</h1><p className="text-sm text-gray-600">{store.seller.shopName}</p></div>
      <Link href={shopPath(store.seller.slug)} target="_blank" rel="noopener noreferrer" className="rounded-lg border bg-white px-4 py-2 text-sm">내 공동구매 몰 보기 ↗</Link>
    </div>
    {section === "home" && <Summary sellerId={sellerId}/>}
    {section === "members" && <GroupMembersPanel sellerId={sellerId} query={query.q} n={query.n}/>}
    {section === "settlements" && <SellerMallPayout title="공동구매"/>}
    {section === "inquiries" && <Inquiries sellerId={sellerId} notice={query.notice} n={query.n}/>}
    {section === "settings" && <section className="rounded-2xl border border-gray-100 bg-white p-5">
      <h2 className="font-bold">고객 문의 정보</h2>
      {query.notice && <p role="status" className="mt-2 text-sm">{query.notice}</p>}
      <form action={saveSettings} className="mt-3 max-w-lg space-y-3">
        <label className="block text-sm">운영 시간<input className="input-field mt-1" name="csHours" maxLength={160} defaultValue={store.seller.csHours || ""}/></label>
        <button className="rounded-lg border px-4 py-2 text-sm">저장</button>
      </form>
    </section>}
    {(section === "shipping" || section === "orders") && <>
      {query.notice && <p role="status" className="rounded-lg border bg-white p-3 text-sm">{query.notice}</p>}
      <OrderManagement sellerId={sellerId} shipping={section==="shipping"} term={query.q} selected={query.status} n={query.n}/>
    </>}
  </div>;
}

// 배송은 본사가 처리하고, 셀러는 배송 상태·송장·고객 요청을 조회만 한다(2026-12-17 구영 님 결정).
const orderInclude = {
  items: { select: { productName: true, quantity: true } },
  csRequests: { where: { type: { in: ["CANCEL", "RETURN", "EXCHANGE"] } }, orderBy: { createdAt: "desc" }, take: 1, select: { type: true, status: true } },
} satisfies Prisma.MallOrderInclude;

const orderStatuses: MallOrderStatus[] = ["PENDING","PAID","PREPARING","SHIPPING","DELIVERED","CONFIRMED","CANCELLED","RETURNED"];
const shippingStatuses: MallOrderStatus[] = ["PAID","PREPARING","SHIPPING","DELIVERED","CONFIRMED"];

async function OrderManagement({sellerId,shipping,term,selected,n}:{
  sellerId:string;shipping:boolean;term?:string;selected?:string;n?:string
}) {
  const limit=listLimit(n);
  const statuses=shipping ? shippingStatuses : orderStatuses;
  const status=statuses.find(x=>x===selected);
  const search=typeof term==="string" ? term.trim().slice(0,70) : "";
  const where={groupSellerId:sellerId,status:{in:status ? [status] : statuses}};
  const [orders,counts]=await Promise.all([
    prisma.mallOrder.findMany({ where:{
      ...where,...(search?{OR:[{orderNumber:{contains:search}},{receiverName:{contains:search}},
        {trackingNo:{contains:search}},{items:{some:{productName:{contains:search}}}}]}:{})
    },orderBy:{createdAt:"desc"},take:limit+1,include:orderInclude }),
    prisma.mallOrder.groupBy({by:["status"],where:{groupSellerId:sellerId,status:{in:statuses}},_count:{_all:true}})
  ]);
  const cards=(shipping ? shippingStatuses.slice(0,4) : orderStatuses.slice(0,4));
  return <>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {cards.map(value=><Link className="rounded-xl border border-gray-100 bg-white p-4 hover:bg-blue-50" key={value} href={"?status="+value}>
        <span className="text-xs text-gray-600">{MALL_ORDER_STATUS_LABEL[value]}</span><b className="mt-1 block text-xl">{counts.find(x=>x.status===value)?._count._all || 0}건</b>
      </Link>)}
    </div>
    <form className="flex flex-wrap gap-2 rounded-xl border border-gray-100 bg-white p-4">
      <select className="input-field max-w-40" aria-label="주문 상태" name="status" defaultValue={status || ""}>
        <option value="">전체 상태</option>{statuses.map(value=><option value={value} key={value}>{MALL_ORDER_STATUS_LABEL[value]}</option>)}
      </select>
      <input className="input-field max-w-72" name="q" maxLength={70} defaultValue={search} aria-label="주문 검색어" placeholder="주문번호·상품·받는 분·송장 검색"/>
      <button className="rounded-lg border px-4 py-2 text-sm font-semibold">검색</button>
    </form>
    <OrderList orders={orders.slice(0,limit)} shipping={shipping}/>
    <ShowMore more={orders.length>limit} limit={limit} params={{status,q:search}}/>
  </>;
}

async function Summary({ sellerId }: { sellerId: string }) {
  const now=new Date();
  const today=new Date(kstYmd(now)+"T00:00:00+09:00");
  const dayOfWeek=new Date(today.getTime()+9*3600000).getUTCDay();
  const week=new Date(today.getTime()-((dayOfWeek+6)%7)*86400000);
  const month=kstMonthRange(currentKstMonth(now)).start;
  const groupSellerId=sellerId;
  const revenue=async(start?:Date,coupon?:boolean)=>Number((await prisma.mallOrder.aggregate({
    where:{groupSellerId,status:{in:["PAID","PREPARING","SHIPPING","DELIVERED","CONFIRMED"]},
      ...(coupon===undefined ? {} : coupon ? {entryType:"SELLER"} : {entryType:{not:"SELLER"}}),
      paidAt:start ? {gte:start,lte:now} : {not:null}},_sum:{finalAmount:true}
  }))._sum.finalAmount ?? 0);
  const [products,members,orders,actionable,todaySales,weekSales,monthSales,totalSales,balance,recent,monthCoupon,monthPlain]=await Promise.all([
    prisma.groupListing.count({where:{sellerId}}),prisma.groupMember.count({where:{sellerId,blocked:false}}),
    prisma.mallOrder.count({where:{groupSellerId}}),
    prisma.mallOrder.count({where:{groupSellerId,status:{in:["PAID","PREPARING"]}}}),
    revenue(today),revenue(week),revenue(month),revenue(),mallSellerBalance(prisma,sellerId),
    prisma.mallOrder.findMany({where:{groupSellerId},orderBy:{createdAt:"desc"},take:5,include:orderInclude}),
    revenue(month,true),revenue(month,false)
  ]);
  const sales=[["오늘",todaySales],["이번 주",weekSales],["이번 달",monthSales],["누적",totalSales]] as const;
  const shortcuts=[
    ["상품 담기","ProductManagement_icon",routes.products],["주문 관리","OrderManagement_icon",routes.orders],
    ["배송 현황","Shipping",routes.shipping],["회원 관리","Users",routes.members],
    ["몰 꾸미기","ShopManagement_icon",routes.studio],["쿠폰 공유","Discount",routes.share]
  ];
  return <>
    <div className="grid gap-3 lg:grid-cols-3">
      <section className="rounded-xl border border-[#324477] bg-[#192a54] p-4 text-[#f8fbff]">
        <p className="text-sm font-semibold text-[#c9d9ff]">출금 가능 금액</p>
        <strong className="mt-2 block text-2xl">{priceText(balance.withdrawable)}</strong>
        <p className="mt-1 text-xs text-[#d9e4ff]">적립 예정 {priceText(balance.pending)} · 신청 중 {priceText(balance.reserved)}</p>
        <Link className="mt-3 inline-block rounded-lg bg-[#dfff65] px-3 py-2 text-sm font-semibold text-[#192a54]" href={routes.settlements}>정산·출금 보기 →</Link>
      </section>
      <section className="rounded-xl border border-gray-100 bg-white p-4 lg:col-span-2">
        <h2 className="mb-3 text-sm font-bold text-gray-900">빠른 관리</h2>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">{shortcuts.map(([label,icon,href],i)=><Link key={href} href={href} className={"flex min-h-16 flex-col items-center justify-center gap-1 rounded-lg border border-slate-100 px-1 text-center text-xs font-semibold hover:border-indigo-300 "+(["bg-[#eef3ff]","bg-[#eaf7f1]","bg-[#fff3e7]","bg-[#f3efff]","bg-[#fbeef2]","bg-[#f5f8e7]"][i])}><Icon name={icon} size={19}/>{label}</Link>)}</div>
      </section>
    </div>
    <section><h2 className="mb-2 text-sm font-bold text-gray-800">결제 매출</h2>
      <p className="mb-2 text-xs text-gray-600">이번 달 쿠폰 매출 <b className="text-gray-900">{priceText(monthCoupon)}</b>(정산 대상) · 일반 매출 <b className="text-gray-900">{priceText(monthPlain)}</b>(정산 없음). 쿠폰·초대 링크로 들어온 회원의 구매만 적립돼요.</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">{sales.map(([label,value],i)=><div key={label} className={"rounded-xl border p-3 sm:p-4 "+(i===3 ? "border-[#d8e9b4] bg-[#ebf6d3]" : "border-gray-100 bg-white")}><p className="text-xs text-gray-600">{label}</p><strong className="mt-1 block">{priceText(value)}</strong></div>)}</div>
    </section>
    <SalesCalendar endpoint="/api/seller/sales/daily"/>
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      {[["진열 상품",products+"개",routes.products],["몰 회원",members+"명",routes.members],["접수 주문",orders+"건",routes.orders],["본사 출고 대기",actionable+"건",routes.shipping]].map(([name,value,href])=>
        <Link key={name} href={href} className="rounded-xl border border-gray-100 bg-white p-4 hover:border-blue-200"><p className="text-xs text-gray-600">{name}</p><strong className="mt-1 block text-lg">{value}</strong></Link>)}
    </div>
    <OrderList orders={recent}/>
  </>;
}

type OrderPreview = { id:string; orderNumber:string; status:string; entryType:string; createdAt:Date; paidAt?:Date|null; forwardedAt?:Date|null; deliveredAt?:Date|null; confirmedAt?:Date|null; cancelledAt?:Date|null;
  courier:string|null; trackingNo:string|null; receiverName:string|null; address1?:string|null; address2?:string|null; zipCode?:string|null; finalAmount:unknown;
  items:{productName:string; quantity:number}[]; csRequests?:{type:string; status:string}[] };
const CS_OPEN_LABEL: Record<string,string> = { CANCEL:"취소 요청", RETURN:"반품 요청", EXCHANGE:"교환 요청" };
function csNote(cs?: {type:string; status:string}) {
  if (!cs) return null;
  const name = CS_OPEN_LABEL[cs.type] ?? "요청";
  if (cs.status === "RECEIVED" || cs.status === "REQUESTED") return { text: name + " 중 · 본사 처리 중", tone: "bg-rose-50 text-rose-700" };
  return { text: name + (cs.status === "DONE" ? " · 본사 처리 완료" : " · 본사 반려"), tone: "bg-gray-100 text-gray-600" };
}
function OrderList({ orders, shipping }: { orders: OrderPreview[]; shipping?: boolean }) {
  return <section className="space-y-3 rounded-2xl border border-gray-100 bg-white p-4 sm:p-6">
    <h2 className="text-base font-bold">{shipping ? "배송 현황" : "최근 주문"}</h2>
    {shipping && <p className="text-xs text-gray-500">배송은 본사가 처리해요. 여기서는 배송 상태와 송장을 확인할 수 있어요.</p>}
    {orders.length === 0 && <p className="text-sm text-gray-500">표시할 주문이 없습니다.</p>}
    {orders.map(o=>{
      const cs = csNote(o.csRequests?.[0]);
      const track = courierTrackUrl(o.courier, o.trackingNo);
      const dates = shipping ? [["결제",o.paidAt],["상품 준비",o.forwardedAt],["배송 완료",o.deliveredAt],["구매 확정",o.confirmedAt],["취소",o.cancelledAt]].filter(([,d])=>d) as [string,Date][] : [];
      return <article className="rounded-xl border border-gray-200 p-4" key={o.id}>
      <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><b className="break-keep">{o.items.map(i=> i.productName + " × " + i.quantity).join(", ")}</b><p className="text-xs text-gray-600">{o.orderNumber} · {dateText(o.createdAt)}</p></div><b>{priceText(Number(o.finalAmount))}</b></div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
        <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-700">{MALL_ORDER_STATUS_LABEL[o.status] ?? o.status}</span>
        <span className={"rounded-full px-2 py-0.5 font-semibold " + (o.entryType === "SELLER" ? "bg-emerald-50 text-emerald-700" : "bg-gray-100 text-gray-600")}>{o.entryType === "SELLER" ? "정산 대상" : "정산 없음"}</span>
        {cs && <span className={"rounded-full px-2 py-0.5 font-semibold " + cs.tone}>{cs.text}</span>}
      </div>
      {o.trackingNo && <p className="mt-2 text-sm">{courierLabel(o.courier)} {o.trackingNo}{track && <> · <a className="text-indigo-700 underline" href={track} target="_blank" rel="noopener noreferrer">배송 조회</a></>}</p>}
      {shipping && <p className="mt-1 text-sm text-gray-600">{o.receiverName} · {[o.zipCode,o.address1,o.address2].filter(Boolean).join(" ")}</p>}
      {dates.length > 0 && <p className="mt-1 text-xs text-gray-500">{dates.map(([k,d])=>k+" "+dateText(d)).join(" · ")}</p>}
    </article>;})}
  </section>;
}

const CS_TYPE_LABEL: Record<string, string> = { INQUIRY: "문의", CANCEL: "취소 요청", RETURN: "반품 요청", EXCHANGE: "교환 요청" };
const csStatusLabel = (type: string, status: string) => type === "INQUIRY"
  ? ({ RECEIVED: "답변 대기", REQUESTED: "답변 대기", DONE: "답변 완료", REJECTED: "반려" } as Record<string, string>)[status] ?? status
  : ({ RECEIVED: "본사 처리 중", REQUESTED: "본사 처리 중", DONE: "본사 처리 완료", REJECTED: "본사 반려" } as Record<string, string>)[status] ?? status;

async function Inquiries({ sellerId, notice, n }: { sellerId: string; notice?: string; n?: string }) {
  const limit = listLimit(n);
  const found = await prisma.mallCsRequest.findMany({
    where: { order: { groupSellerId: sellerId } },
    orderBy: { createdAt: "desc" },
    take: limit + 1,
    select: { id: true, type: true, title: true, content: true, status: true, adminMemo: true, createdAt: true, order: { select: { orderNumber: true, receiverName: true } } },
  });
  const rows = found.slice(0, limit);
  // 화면에 다 안 보여도 대기 건수는 전체로 센다
  const waiting = await prisma.mallCsRequest.count({ where: { order: { groupSellerId: sellerId }, type: "INQUIRY", status: "RECEIVED" } });
  return <section className="space-y-3">
    {notice && <p role="status" className="rounded-lg border bg-white p-3 text-sm">{notice}</p>}
    <div className="rounded-2xl border border-gray-100 bg-white p-4 text-sm text-gray-600">
      답변 대기 <b className="text-gray-900">{waiting}건</b> · 내 몰 고객이 주문 상세에서 남긴 문의예요. 취소·반품·교환 요청은 환불이 걸려 있어 본사가 처리하고, 여기서는 진행 상태를 볼 수 있어요.
    </div>
    {rows.length === 0 && <p className="rounded-2xl border border-dashed border-gray-200 bg-white p-8 text-center text-sm text-gray-500">아직 들어온 고객 문의가 없어요.</p>}
    {rows.map((r) => <article key={r.id} className="rounded-2xl border border-gray-100 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-700">{CS_TYPE_LABEL[r.type] ?? r.type}</span>
        <span className={"rounded-full px-2 py-0.5 font-semibold " + (r.type === "INQUIRY" && r.status === "RECEIVED" ? "bg-amber-50 text-amber-700" : r.type !== "INQUIRY" && (r.status === "RECEIVED" || r.status === "REQUESTED") ? "bg-rose-50 text-rose-700" : "bg-gray-100 text-gray-600")}>{csStatusLabel(r.type, r.status)}</span>
        <span className="text-gray-500">{dateText(r.createdAt)}{r.order ? " · 주문 " + r.order.orderNumber + (r.order.receiverName ? " · " + r.order.receiverName : "") : ""}</span>
      </div>
      <h3 className="mt-2 font-semibold text-gray-900">{r.title}</h3>
      <p className="mt-1 whitespace-pre-line text-sm text-gray-700">{r.content}</p>
      {r.adminMemo && <p className="mt-3 whitespace-pre-line rounded-xl bg-gray-50 p-3 text-sm text-gray-700"><b>답변</b> {r.adminMemo}</p>}
      {r.type === "INQUIRY" && r.status === "RECEIVED" && <form action={answerInquiry} className="mt-3 space-y-2">
        <input type="hidden" name="id" value={r.id}/>
        <textarea name="answer" required maxLength={2000} rows={3} className="input-field w-full" placeholder="고객에게 보낼 답변을 적어 주세요"/>
        <button className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-semibold text-white">답변 등록</button>
      </form>}
    </article>)}
    <ShowMore more={found.length > limit} limit={limit}/>
  </section>;
}
