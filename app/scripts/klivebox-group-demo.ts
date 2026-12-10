// 로컬 개발 DB 전용: 공동구매 셀러 테스트 계정(klb-dev-group)의 몰인몰에 샘플 공동구매 상품을 채운다.
//   cd app && npm run db:demo-group            샘플 상품 넣기(여러 번 실행해도 같은 결과)
//   cd app && npm run db:demo-group -- --remove 넣은 샘플 상품만 지우기
// 샘플 상품 id는 모두 "klb-demo-"로 시작하며 다른 자료는 건드리지 않는다.
import "./klivebox-sim-guard.cjs";
import catalog from "../src/lib/mall/demo-catalog.json";
import { prisma } from "../src/lib/prisma";

const PREFIX = "klb-demo-";
const CATEGORIES: Record<string, string> = {
  "c-skin": "스킨케어", "c-sun": "선케어", "c-make": "메이크업", "c-body": "바디·헤어",
  "c-life": "리빙·생활", "c-kitchen": "주방·텀블러", "c-food": "푸드·티", "c-digital": "디지털·가전",
};
const topCategory = (id: string) => (id.startsWith("c-skin") ? "c-skin" : id);
const HOUR = 3600_000;

async function remove() {
  const ids = { startsWith: PREFIX };
  await prisma.groupListing.deleteMany({ where: { productId: ids } });
  await prisma.mallProduct.deleteMany({ where: { id: ids } });
  await prisma.product.deleteMany({ where: { id: ids } });
  await prisma.mallCategory.deleteMany({ where: { id: ids } });
  console.log("샘플 공동구매 상품을 지웠습니다.");
}

async function seed() {
  if (process.env.NODE_ENV === "production") throw new Error("운영 환경에서는 실행하지 않습니다.");
  const seller = await prisma.sellerProfile.findFirst({ where: { userId: "klb-dev-group" }, select: { id: true, shopName: true } });
  if (!seller) throw new Error("공동구매 셀러 테스트 계정이 없습니다. 개발 서버에서 로그인 화면을 한 번 연 뒤 다시 실행하세요.");
  for (const [i, [id, name]] of Object.entries(CATEGORIES).entries()) {
    await prisma.mallCategory.upsert({ where: { id: PREFIX + id }, update: { name, sortOrder: i }, create: { id: PREFIX + id, name, sortOrder: i } });
  }
  const now = Date.now();
  for (const [i, item] of catalog.entries()) {
    const id = PREFIX + item.id;
    const list = item.listPrice;
    // 일반가(인터넷 최저가) > 공동구매가(회원 할인) > 라이브 특가 순서가 되도록 맞춘다.
    const live = Math.round((list * 0.78) / 100) * 100;
    const limit = [120, 200, 300, 500][i % 4];
    const reserved = Math.min(limit - 3, Math.round(limit * [0.82, 0.35, 0.6, 0.18, 0.93, 0.47][i % 6]));
    const endsAt = new Date(now + [5, 20, 30, 52, 76, 100, 128][i % 7] * HOUR);
    const content = { name: item.name, description: `${item.brandName} ${item.name}. 로컬 미리보기용 샘플 상품입니다.`, thumbnail: item.thumbnail };
    await prisma.product.upsert({
      where: { id },
      update: { ...content, basePrice: live, naverLowestPrice: list, groupLimit: limit, groupReserved: reserved, groupEndsAt: endsAt, isActive: true, isApproved: true },
      create: { id, slug: id, ...content, basePrice: live, naverLowestPrice: list, totalStock: limit * 2, groupLimit: limit, groupReserved: reserved, groupEndsAt: endsAt, saleChannel: "GROUP", isActive: true, isApproved: true },
    });
    const mall = { name: item.name, brandName: item.brandName, thumbnail: item.thumbnail, description: content.description, listPrice: list, supplyPrice: Math.round(list * 0.5), categoryId: PREFIX + topCategory(item.categoryId), isActive: true, isSoldOut: false };
    await prisma.mallProduct.upsert({ where: { id }, update: mall, create: { id, linkedProductId: id, ...mall } });
    await prisma.groupListing.upsert({ where: { sellerId_productId: { sellerId: seller.id, productId: id } }, update: {}, create: { sellerId: seller.id, productId: id, createdAt: new Date(now - i * 60_000) } });
  }
  console.log(`${seller.shopName} 몰인몰에 샘플 공동구매 상품 ${catalog.length}개를 넣었습니다.`);
}

(process.argv.includes("--remove") ? remove() : seed())
  .catch((error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
