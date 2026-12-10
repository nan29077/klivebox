import { randomUUID } from "node:crypto";

/** 주소 충돌 시 해당 쓰기 전체를 새 주소로 재시도한다. 이메일 중복 등 다른 오류는 호출자에게 전달한다. */
export async function withSellerSlug<T>(email: string, create: (slug: string) => Promise<T>): Promise<T> {
  const base = (email.split("@")[0].toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "seller").slice(0, 40);
  let slug = base;
  for (let attempt = 0; ; attempt++) {
    try {
      return await create(slug);
    } catch (error) {
      const e = error as { code?: string; meta?: { target?: unknown } };
      if (attempt >= 4 || e.code !== "P2002" || !String(e.meta?.target).toLowerCase().includes("slug")) throw error;
      slug = `${base}-${randomUUID().slice(0, 8)}`;
    }
  }
}
