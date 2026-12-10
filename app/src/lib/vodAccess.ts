// 지난 방송(VOD) 공개 관리 (2026-11-22 회의 결정)
// 원본 녹화(자체 송출 녹화·유튜브 다시보기)는 방송한 셀러 본인과 최고관리자만 본다.
// 시청자에게는 셀러가 편집한 숏폼만 공개하고, 지난 방송의 라이브 특가도 보여 주지 않는다.
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function canViewOriginalVod(sellerId: string): Promise<boolean> {
  try {
    const session = await auth();
    const u = session?.user;
    if (!u?.id) return false;
    if (u.role === "SUPER_ADMIN") return true;
    if (u.role !== "SELLER") return false;
    const sp = await prisma.sellerProfile.findUnique({ where: { userId: u.id }, select: { id: true } });
    return sp?.id === sellerId;
  } catch {
    return false;
  }
}
