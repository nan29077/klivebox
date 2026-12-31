import { PrismaClient } from "@/generated/prisma";
import { isTxConflict } from "@/lib/dbConflict";

const globalForPrisma = globalThis as unknown as { kliveboxPrisma?: PrismaClient };

const RETRIES = 8;

/**
 * 여러 명이 같은 줄을 같은 순간에 바꾸면(방송 중 팔로우·채팅 관리·설정 저장 등) DB 는 한 요청만 받아들이고
 * 나머지는 "그사이 바뀌었다"며 되돌린다(MariaDB 11.6 이상 기본값). 되돌려진 요청은 아무것도 저장하지 않았으므로
 * 낱개 쓰기는 여기서 그대로 다시 실행한다. 트랜잭션 안의 쓰기는 전체를 다시 해야 하므로 건드리지 않는다
 * (그쪽은 lib/txRetry 의 transactionWithRetry 를 쓴다).
 */
function withWriteRetry(client: PrismaClient): PrismaClient {
  return client.$extends({
    name: "write-conflict-retry",
    query: {
      async $allOperations(params) {
        const { args, query, operation } = params;
        const inTransaction = Boolean((params as unknown as { __internalParams?: { transaction?: unknown } }).__internalParams?.transaction);
        for (let attempt = 1; ; attempt++) {
          try {
            return await query(args);
          } catch (error) {
            if (inTransaction) throw error;
            // 둘이 동시에 처음 만들면(upsert) 늦은 쪽은 '이미 있음'이 된다. 다시 하면 고치기로 처리된다.
            const createdMeanwhile = operation === "upsert" && attempt <= 2 && (error as { code?: string } | null)?.code === "P2002";
            if (!createdMeanwhile && (attempt > RETRIES || !isTxConflict(error))) throw error;
            await new Promise((resolve) => setTimeout(resolve, 10 * attempt + Math.random() * 40 * attempt));
          }
        }
      },
    },
  }) as unknown as PrismaClient;
}

// klivebox_sim 은 몰 시뮬레이션처럼 표를 비우는 검사를 개발 DB와 분리해 돌리는 로컬 전용 DB다.
function createClient() {
  const value = process.env.KLIVEBOX_DATABASE_URL;
  const url = value ? new URL(value) : null;
  if (url?.protocol !== "mysql:" || url.hostname !== "127.0.0.1" || url.port !== "43861" || !["/klivebox_dev", "/klivebox_sim"].includes(url.pathname) || url.username !== "klivebox" || url.search) {
    throw new Error("K 라이브 박스 전용 로컬 DB 설정이 필요합니다.");
  }
  return withWriteRetry(new PrismaClient({ datasourceUrl: value, log: ["error"] }));
}

export const prisma = globalForPrisma.kliveboxPrisma ?? createClient();
if (process.env.NODE_ENV !== "production") globalForPrisma.kliveboxPrisma = prisma;
