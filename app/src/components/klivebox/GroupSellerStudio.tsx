import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { myGroupStore, shopPath } from "@/lib/klivebox/group";
import { groupSellerRoutes as routes } from "@/lib/klivebox/groupRoutes";
import { getGroupBackdrop, groupBackdropKey } from "@/lib/klivebox/groupBackdrop";
import { storePortrait } from "./GroupStoreChrome";
import { findBackdrop, findBanner, findDesign } from "@/lib/klivebox/storefront";
import { eligibleOffers, remaining } from "@/lib/klivebox/campaign";
import { groupCoupon } from "@/lib/klivebox/accounts";
import { channelPrices, channelUnitPrice } from "@/lib/klivebox/prices";
import { sellerEffectiveRates } from "@/lib/mall/core";
import { getGroupFeatured, groupFeaturedKey } from "@/lib/klivebox/groupFeatured";
import { shareImage } from "@/lib/klivebox/storefrontDisplay";
import StoreDesigner from "./StoreDesigner";
import CopyShopLink from "./CopyShopLink";
import "@/app/group/shop.css";
import "@/app/group/storefront.css";

async function saveLook(form: FormData) {
  "use server";
  const store = await myGroupStore();
  const name = String(form.get("name") || "").trim().slice(0, 50);
  const description = String(form.get("description") || "").trim().slice(0, 250);
  const color = String(form.get("color") || "");
  const logo = String(form.get("logo") || "").trim();
  const design = findDesign(form.get("design"));
  const banner = findBanner(form.get("banner"));
  const backdrop = findBackdrop(form.get("backdrop"));
  if (!name || !/^#[0-9a-f]{6}$/i.test(color) || !design || !banner || (logo && !/^\/uploads\/[a-zA-Z0-9_.%-]+$/.test(logo))) return;
  const requested = String(form.get("featured") || "").slice(0, 100);
  await prisma.$transaction(async tx => {
    const featured = requested ? await tx.groupListing.findFirst({
      where: { sellerId: store.sellerId, productId: requested, product: { isActive: true } }, select: { productId: true }
    }) : null;
    const key = groupFeaturedKey(store.sellerId);
    const value = featured?.productId ?? "";
    await tx.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
    if (backdrop) {
      const backdropKey = groupBackdropKey(store.sellerId);
      await tx.setting.upsert({where:{key:backdropKey},create:{key:backdropKey,value:backdrop.id},update:{value:backdrop.id}});
    }
    await tx.groupStore.update({ where: { sellerId: store.sellerId }, data: {
      design: design.id, banner: banner.id,
      seller: { update: { shopName: name, shopDescription: description, shopThemeColor: color, shopLogo: logo || null } }
    } });
  });
  revalidatePath(shopPath(store.seller.slug));
  redirect(routes.studio + "?saved=1");
}

async function toggleListing(form: FormData) {
  "use server";
  const store = await myGroupStore();
  const productId = String(form.get("productId") || "");
  const key = { sellerId: store.sellerId, productId };
  if (form.get("show") === "yes") {
    const item = await prisma.mallProduct.findFirst({ where: { id: productId, isActive: true }, select: { linkedProductId: true } });
    if (item?.linkedProductId && (await eligibleOffers(prisma, [item.linkedProductId])).length) {
      await prisma.groupListing.upsert({ where: { sellerId_productId: key }, update: {}, create: key });
    }
  } else {
    await prisma.groupListing.deleteMany({ where: key });
  }
  revalidatePath(shopPath(store.seller.slug));
  revalidatePath(routes.products);
}

// 쿠폰 코드가 퍼졌을 때 새 코드로 바꾼다. 이미 쿠폰을 쓴 회원은 공동구매가를 그대로 유지한다(2026-12-17).
async function reissueCoupon(form: FormData) {
  "use server";
  const store = await myGroupStore();
  if (form.get("confirm") !== "yes") redirect(routes.share + "?notice=confirm");
  for (let i = 0; i < 3; i++) {
    try { await prisma.groupStore.update({ where: { sellerId: store.sellerId }, data: { coupon: groupCoupon() } }); break; }
    catch (e) { if (i === 2) throw e; }
  }
  revalidatePath(shopPath(store.seller.slug));
  redirect(routes.share + "?notice=reissued");
}

const kst = (d: Date | null) => d ? new Date(d.getTime() + 9 * 3600_000).toISOString().slice(5, 16).replace("-", ".").replace("T", " ") : "";
function offerStatus(o: { groupLimit: number | null; groupReserved: number; groupStartsAt: Date | null; groupEndsAt: Date | null } | undefined, now: number) {
  if (!o?.groupEndsAt) return { label: "기간 미정", tone: "bg-gray-100 text-gray-600" };
  if (o.groupEndsAt.getTime() <= now) return { label: "마감", tone: "bg-gray-200 text-gray-700" };
  if (remaining(o) <= 0) return { label: "수량 마감", tone: "bg-gray-200 text-gray-700" };
  if (o.groupStartsAt && o.groupStartsAt.getTime() > now) return { label: "시작 전", tone: "bg-amber-50 text-amber-700" };
  return { label: "진행 중", tone: "bg-emerald-50 text-emerald-700" };
}

export default async function GroupSellerStudio({ section = "look", saved, notice }: { section?: "look" | "products" | "share"; saved?: string; notice?: string }) {
  const store = await myGroupStore();
  const path = shopPath(store.seller.slug);
  const invitePath = path + "/share/" + store.coupon;
  const title = section === "products" ? "상품 관리" : section === "share" ? "쿠폰·추천 링크" : "공동구매 스튜디오";
  const eligible = section === "products" ? await eligibleOffers(prisma) : [];
  const [products, selected, rates, featured, listings, backdrop] = await Promise.all([
    section === "products" ? prisma.mallProduct.findMany({ where: { linkedProductId: { in: eligible.map(p=>p.id) } , isActive: true }, orderBy: { name: "asc" } }) : [],
    section === "products" ? prisma.groupListing.findMany({ where: { sellerId: store.sellerId }, select: { productId: true } }) : [],
    section === "products" ? sellerEffectiveRates(prisma, store.sellerId) : null,
    section === "look" ? getGroupFeatured(store.sellerId) : "",
    section === "look" ? prisma.groupListing.findMany({ where: { sellerId: store.sellerId, product: { isActive: true } }, select: { product: { select: { id: true, name: true } } }, orderBy: { product: { name: "asc" } } }) : [],
    section === "look" ? getGroupBackdrop(store.sellerId) : undefined,
  ]);
  const prices = await channelPrices(prisma, products);
  const offers = new Map(eligible.map(o => [o.id, o]));
  const now = Date.now();
  const selectedIds = new Set(selected.map(p => p.productId));
  return <div className="kg-admin space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-xl font-bold text-gray-900">{title}</h1><p className="text-sm text-gray-500">{store.seller.shopName}</p></div>
      <Link href={path} target="_blank" rel="noopener noreferrer" className="rounded-lg border bg-white px-4 py-2 text-sm font-medium">내 공동구매 몰 보기 ↗</Link>
    </div>
    {saved && <p role="status" className="kg-notice">변경 사항을 저장했습니다.</p>}
    {section === "look" && <section><h2>공동구매 몰 꾸미기</h2><StoreDesigner action={saveLook} name={store.seller.shopName}
      storeUrl={path} portrait={storePortrait(store.seller)} backdrop={backdrop} featured={featured} products={listings.map(listing=>listing.product)} logo={store.seller.shopLogo || ""} description={store.seller.shopDescription || ""} color={store.seller.shopThemeColor || "#3146ad"} design={store.design} banner={store.banner}/></section>}
    {section === "share" && <section><h2>공동구매 초대</h2><p>추천 링크나 쿠폰으로 들어온 고객에게 이 몰의 공동구매가가 적용됩니다. 한 번 쿠폰으로 가입한 회원은 다음 방문에도 공동구매가로 구매해요.</p>
      {notice === "reissued" && <p role="status" className="kg-notice">새 쿠폰 코드를 만들었어요. 예전 코드와 예전 추천 링크는 이제 쓸 수 없어요.</p>}
      {notice === "confirm" && <p role="alert" className="kg-notice">쿠폰을 바꾸려면 확인 칸을 체크해 주세요.</p>}
      <label>쿠폰 코드<input readOnly value={store.coupon}/></label><CopyShopLink path={invitePath} label="추천 링크" shopName={store.seller.shopName}/><Link href={invitePath}>공유 카드 미리보기 ↗</Link>
      <img className="mt-4 max-w-full rounded-xl" width="420" src={shareImage} alt="공동구매 장터에서 상품을 건네는 모습"/>
      <form action={reissueCoupon} className="mt-5 space-y-2 rounded-xl border border-gray-200 bg-white p-4">
        <h3 className="font-bold">쿠폰 새로 발급</h3>
        <p className="text-sm text-gray-600">쿠폰 코드가 원하지 않는 곳에 퍼졌을 때 새 코드로 바꿔요. 예전 코드와 추천 링크는 바로 쓸 수 없게 되고, 이미 쿠폰으로 가입한 회원은 그대로 공동구매가를 받아요.</p>
        <label className="text-sm" style={{display:"flex",alignItems:"center",gap:8}}><input type="checkbox" name="confirm" value="yes" required/>예전 쿠폰을 더 이상 쓸 수 없게 되는 것을 확인했어요.</label>
        <button className="rounded-lg border px-4 py-2 text-sm">새 쿠폰 발급</button>
      </form>
    </section>}
    {section === "products" && <section><h2>본사 공동구매 상품</h2><p>내 공동구매 몰에서 판매할 상품을 담으세요. 공급가와 배송은 본사에서 관리합니다.</p>
      <p className="text-sm text-gray-500">회원 할인율 {rates?.discountRate}% · 추천 판매 적립률 {rates?.commissionRate}%</p>
      <p className="text-xs text-gray-500">적립금은 쿠폰·초대 링크로 들어온 회원의 구매에만 생겨요. 배송비를 뺀 상품 결제 금액에서 카드 결제 수수료를 뺀 금액에 적립률을 곱해 계산해요.</p>
      {products.length === 0 && <p className="kg-empty">본사가 공동구매 상품을 등록하면 여기에 표시됩니다.</p>}
      {products.map(p => {
        const price = channelUnitPrice(prices.get(p.id), rates!.discountRate, true);
        const offer = offers.get(p.linkedProductId || "");
        const status = offerStatus(offer, now);
        return <form className="kg-row" action={toggleListing} key={p.id}>
          <div className="flex min-w-0 items-center gap-3">
            <img src={p.thumbnail || "/no-image.png"} alt="" className="h-14 w-14 rounded-lg object-cover"/>
            <span className="min-w-0">{p.brandName && <small className="block">{p.brandName}</small>}<b className="block">{p.name}</b><small className="block">본사 공급가 {Number(p.supplyPrice).toLocaleString("ko-KR")}원 · {price === null ? "판매가 확인 중" : "공동구매가 " + price.toLocaleString("ko-KR") + "원"}</small>
              <small className="mt-1 flex flex-wrap items-center gap-1.5"><span className={"rounded-full px-2 py-0.5 font-semibold " + status.tone}>{status.label}</span>
                {offer?.groupEndsAt && <span>{offer.groupStartsAt ? kst(offer.groupStartsAt) + " ~ " : "~ "}{kst(offer.groupEndsAt)}</span>}
                {offer && <span>남은 수량 {remaining(offer).toLocaleString("ko-KR")} / {(offer.groupLimit || 0).toLocaleString("ko-KR")}개</span>}</small></span>
          </div>
          <input type="hidden" name="productId" value={p.id}/><input type="hidden" name="show" value={selectedIds.has(p.id) ? "no" : "yes"}/>
          <button>{selectedIds.has(p.id) ? "진열 해제" : "내 몰에 담기"}</button>
        </form>;
      })}
    </section>}
  </div>;
}
