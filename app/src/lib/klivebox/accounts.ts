import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import type { Role } from "@/generated/prisma";

export const groupCoupon = () => randomBytes(9).toString("hex").toUpperCase();
export const demoAccounts = [
  { key: "live", role: "SELLER", label: "라이브 커머스 셀러", href: "/seller" },
  { key: "group", role: "SELLER", label: "공동구매 셀러", href: "/group-seller" },
  { key: "partner", role: "MIDDLE_ADMIN", label: "파트너", href: "/middle" },
  { key: "agency", role: "BUYER", label: "에이전시", href: "/agency" },
  { key: "partner-agency", role: "BUYER", label: "파트너 소속 에이전시", href: "/agency" },
  { key: "buyer", role: "BUYER", label: "구매자", href: "/my" },
  { key: "admin", role: "SUPER_ADMIN", label: "본사 관리자", href: "/admin" },
] as const;
export const demoId = (key: string) => "klb-dev-" + key;
export function localTestMode() {
  if (process.env.NODE_ENV !== "development" || process.env.MALL_TEST_ACCOUNTS !== "1") return false;
  return /^mysql:\/\/klivebox:[a-f0-9]+@127\.0\.0\.1:43861\/klivebox_dev$/.test(process.env.KLIVEBOX_DATABASE_URL || "");
}
let ready: Promise<void> | undefined;
export function prepareLocalAccounts() {
  if (!localTestMode()) return Promise.resolve();
  ready ??= prisma.$transaction(async tx => {
    let liveId = "";
    let partnerId = "";
    for (const account of demoAccounts) {
      const id = demoId(account.key);
      await tx.user.upsert({ where: { id }, update: {}, create: { id, email: account.key + "@klivebox.test", role: account.role as Role, name: "테스트 " + account.label } });
      await tx.testAccount.upsert({ where: { userId: id }, update: {}, create: { userId: id, label: account.label } });
      if (account.role === "SELLER") {
        const isGroup = account.key === "group";
        const seller = await tx.sellerProfile.upsert({ where: { userId: id }, update: {}, create: {
          userId: id, slug: "klb-" + account.key, shopName: isGroup ? "오늘의 공동구매" : "K 라이브 스튜디오", isApproved: true,
        } });
        if (isGroup) await tx.groupStore.upsert({ where: { sellerId: seller.id }, update: {}, create: { sellerId: seller.id, coupon: groupCoupon() } });
        else liveId = seller.id;
        await tx.mallSellerTag.upsert({ where: { userId: id }, update: {}, create: { userId: id, occupation: account.label } });
      }
      if (account.key === "partner") {
        const partner = await tx.middleAdminProfile.upsert({ where: { userId: id }, update: {}, create: { userId: id, name: "테스트 파트너", isApproved: true } });
        partnerId = partner.id;
      }
      if (account.key === "buyer") {
        await tx.buyerProfile.upsert({ where: { userId: id }, update: {}, create: { userId: id } });
        await tx.sellerSubscription.upsert({ where: { userId: id }, update: {}, create: { userId: id, sellerId: liveId } });
      }
      if (account.key === "agency" || account.key === "partner-agency") {
        const code = account.key === "agency" ? "KLBAGENCY" : "KLBPARTAG";
        const agency = await tx.mallAgency.upsert({ where: { code }, update: {}, create: { code, name: account.label } });
        await tx.sellerdaAgencyAccount.upsert({ where: { userId: id }, update: {}, create: { userId: id, agencyId: agency.id, status: "APPROVED" } });
        if (account.key === "partner-agency") await tx.sellerdaAgencyPartner.upsert({
          where: { agencyId_middleAdminId: { agencyId: agency.id, middleAdminId: partnerId } }, update: {},
          create: { agencyId: agency.id, middleAdminId: partnerId, rate: 3, status: "APPROVED", origin: "PARTNER", isHome: true }
        });
      }
    }
  }, { timeout: 30000 }).catch(error => { ready = undefined; throw error; });
  return ready;
}
