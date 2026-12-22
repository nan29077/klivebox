import type { Prisma } from "@/generated/prisma";

export class AppStreamBusy extends Error {
  constructor() {
    super(
      "K-LIVE 앱에서 송출을 준비 중이거나 방송 중입니다. 앱에서 방송을 종료하고 송출 신호가 사라진 뒤 다시 시도해 주세요.",
    );
  }
}

export async function hasActiveLease(
  tx: Prisma.TransactionClient,
  sellerId: string,
  /** 이 기기가 이 방송에 쓰던 연결은 세지 않는다 */
  except?: { deviceId: string; liveId: string },
) {
  try {
    return !!(await tx.studioLease.findFirst({
      where: { sellerId, expiresAt: { gt: new Date() }, ...(except ? { NOT: except } : {}) },
      select: { liveId: true },
    }));
  } catch (e) {
    // K-LIVE 테이블이 없는 기존 설치에서는 외부 송출 기능을 유지한다.
    if ((e as { code?: string }).code === "P2021") return false;
    throw e;
  }
}
