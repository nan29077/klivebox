import { PrismaClient } from "@/generated/prisma";

const globalForPrisma = globalThis as unknown as { kliveboxPrisma?: PrismaClient };

// klivebox_sim 은 몰 시뮬레이션처럼 표를 비우는 검사를 개발 DB와 분리해 돌리는 로컬 전용 DB다.
function createClient() {
  const value = process.env.KLIVEBOX_DATABASE_URL;
  const url = value ? new URL(value) : null;
  if (url?.protocol !== "mysql:" || url.hostname !== "127.0.0.1" || url.port !== "43861" || !["/klivebox_dev", "/klivebox_sim"].includes(url.pathname) || url.username !== "klivebox" || url.search) {
    throw new Error("K 라이브 박스 전용 로컬 DB 설정이 필요합니다.");
  }
  return new PrismaClient({ datasourceUrl: value, log: ["error"] });
}

export const prisma = globalForPrisma.kliveboxPrisma ?? createClient();
if (process.env.NODE_ENV !== "production") globalForPrisma.kliveboxPrisma = prisma;
