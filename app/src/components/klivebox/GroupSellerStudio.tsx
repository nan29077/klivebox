import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { myGroupStore, shopPath } from "@/lib/klivebox/group";
import { groupSellerRoutes as routes } from "@/lib/klivebox/groupRoutes";
import { getGroupBackdrop, groupBackdropKey } from "@/lib/klivebox/groupBackdrop";
import { storePortrait } from "./GroupStoreChrome";
import { findBackdrop, findBanner, findDesign } from "@/lib/klivebox/storefront";
import { eligibleOffers } from "@/lib/klivebox/campaign";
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

export default async function GroupSellerStudio({ section = "look", saved }: { section?: "look" | "products" | "share"; saved?: string }) {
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
  const selectedIds = new Set(selected.map(p => p.productId));
  return <div className="kg-admin space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-xl font-bold text-gray-900">{title}</h1><p className="text-sm text-gray-500">{store.seller.shopName}</p></div>
      <Link href={path} target="_blank" rel="noopener noreferrer" className="rounded-lg border bg-white px-4 py-2 text-sm font-medium">내 분양몰 보기 ↗</Link>
    </div>
    {saved && <p role="status" className="kg-notice">변경 사항을 저장했습니다.</p>}
    {section === "look" && <section><h2>공동구매 몰 꾸미기</h2><StoreDesigner action={saveLook} name={store.seller.shopName}
      storeUrl={path} portrait={storePortrait(store.seller)} backdrop={backdrop} featured={featured} products={listings.map(listing=>listing.product)} logo={store.seller.shopLogo || ""} description={store.seller.shopDescription || ""} color={store.seller.shopThemeColor || "#3146ad"} design={store.design} banner={store.banner}/></section>}
    {section === "share" && <section><h2>공동구매 초대</h2><p>추천 링크나 쿠폰으로 들어온 고객에게 이 몰의 공동구매가가 적용됩니다.</p>
      <label>쿠폰 코드<input readOnly value={store.coupon}/></label><CopyShopLink path={invitePath} label="추천 링크" shopName={store.seller.shopName}/><Link href={invitePath}>공유 카드 미리보기 ↗</Link>
      <img className="mt-4 max-w-full rounded-xl" width="420" src={shareImage} alt="공동구매 장터에서 상품을 건네는 모습"/>
    </section>}
    {section === "products" && <section><h2>본사 공동구매 상품</h2><p>내 분양몰에서 판매할 상품을 담으세요. 공급가는 본사에서 관리합니다.</p>
      <p className="text-sm text-gray-500">회원 할인율 {rates?.discountRate}% · 추천 판매 적립률 {rates?.commissionRate}%</p>
      {products.length === 0 && <p className="kg-empty">본사가 공동구매 상품을 등록하면 여기에 표시됩니다.</p>}
      {products.map(p => {
        const price = channelUnitPrice(prices.get(p.id), rates!.discountRate, true);
        return <form className="kg-row" action={toggleListing} key={p.id}>
          <div className="flex min-w-0 items-center gap-3">
            <img src={p.thumbnail || "/no-image.png"} alt="" className="h-14 w-14 rounded-lg object-cover"/>
            <span><small>{p.brandName}</small><b>{p.name}</b><small>본사 공급가 {Number(p.supplyPrice).toLocaleString("ko-KR")}원 · {price === null ? "판매가 확인 중" : "공동구매가 " + price.toLocaleString("ko-KR") + "원"}</small></span>
          </div>
          <input type="hidden" name="productId" value={p.id}/><input type="hidden" name="show" value={selectedIds.has(p.id) ? "no" : "yes"}/>
          <button>{selectedIds.has(p.id) ? "진열 해제" : "내 몰에 담기"}</button>
        </form>;
      })}
    </section>}
  </div>;
}
