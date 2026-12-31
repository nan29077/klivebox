import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { canViewContent } from "@/lib/contentAccess";
import { prisma } from "@/lib/prisma";
import { transactionWithRetry } from "@/lib/txRetry";

export const dynamic = "force-dynamic";

// GET: 좋아요 상태 조회
export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const session = await auth();
  const contentId = params.id;

  const post = await prisma.contentPost.findUnique({
    where: { id: contentId },
    select: { likeCount: true },
  });

  if (!post) return NextResponse.json({ error: "콘텐츠 없음" }, { status: 404 });

  let isLiked = false;
  if (session?.user?.id) {
    const like = await prisma.contentLike.findUnique({
      where: { userId_contentId: { userId: session.user.id, contentId } },
    });
    isLiked = !!like;
  }

  return NextResponse.json({ isLiked, likeCount: post.likeCount });
}

// POST: 좋아요 토글
export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "로그인 필요" }, { status: 401 });

  const contentId = params.id;
  const userId = session.user!.id;

  const post = await prisma.contentPost.findUnique({ where: { id: contentId } });
  if (!post || !(await canViewContent(post, session.user))) return NextResponse.json({ error: "콘텐츠 없음" }, { status: 404 });

  // 빠르게 두 번 눌러 요청이 겹쳐도 오류 없이 실제로 바뀐 만큼만 숫자를 더하고 뺀다.
  const isLiked = await transactionWithRetry(prisma, async (tx) => {
    await tx.$queryRaw`SELECT id FROM content_posts WHERE id = ${contentId} FOR UPDATE`;
    const removed = await tx.contentLike.deleteMany({ where: { userId, contentId } });
    if (!removed.count) await tx.contentLike.create({ data: { userId, contentId } });
    await tx.contentPost.update({ where: { id: contentId }, data: { likeCount: { increment: removed.count ? -1 : 1 } } });
    return !removed.count;
  });
  const latest = await prisma.contentPost.findUnique({ where: { id: contentId }, select: { likeCount: true } });
  return NextResponse.json({ isLiked, likeCount: Math.max(0, latest?.likeCount ?? 0) });
}
