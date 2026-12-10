import { notFound } from "next/navigation";
import { brandText } from "@/lib/brandText";
import { prisma } from "@/lib/prisma";
import SupportContent from "@/app/(public)/support/[slug]/SupportContent";
import "./popup-content.css";
export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };
export default async function InfoPage({
  params,
}: {
  params: { slug: string };
}) {
  const slug = params.slug;
  if (slug === "notices") {
    const notices = await prisma.notice
      .findMany({
        where: { isActive: true },
        orderBy: [{ isPinned: "desc" }, { createdAt: "desc" }],
        take: 30,
        select: { id: true, title: true, content: true, createdAt: true },
      })
      .catch(() => null);
    return (
      <main className="iz-info-content">
        <p className="iz-info-lead">K 라이브 박스의 새로운 소식을 확인하세요.</p>
        {notices?.length ? (
          notices.map((notice) => (
            <details className="iz-info-notice" key={notice.id}>
              <summary>
                {brandText(notice.title)}
                <time>{notice.createdAt.toLocaleDateString("ko-KR")}</time>
              </summary>
              <p>{brandText(notice.content)}</p>
            </details>
          ))
        ) : (
          <p>
            {notices
              ? "등록된 공지사항이 없습니다."
              : "공지사항을 불러오지 못했습니다. 잠시 후 다시 확인해 주세요."}
          </p>
        )}
      </main>
    );
  }
  if (!["terms", "privacy", "shipping"].includes(slug)) notFound();
  const content = await prisma.footerContent
    .findUnique({
      where: { slug },
      select: { slug: true, title: true, content: true },
    })
    .catch(() => null);
  return (
    <main className="iz-info-content">
      <SupportContent slug={slug} dbContent={content} embedded />
    </main>
  );
}
