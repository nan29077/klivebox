import { prisma } from "@/lib/prisma";

type Viewer = { id?: string | null; role?: string | null } | null | undefined;
type Post = { isPublished: boolean; isApproved: boolean; sellerId: string };

/** 승인되고 공개된 콘텐츠만 누구나 본다. 승인 전·비공개 글은 쓴 셀러와 최고관리자만 미리 본다. */
export async function canViewContent(post: Post, viewer: Viewer): Promise<boolean> {
  if (post.isPublished && post.isApproved) return true;
  if (!viewer?.id) return false;
  if (viewer.role === "SUPER_ADMIN") return true;
  return !!(await prisma.sellerProfile.findFirst({ where: { id: post.sellerId, userId: viewer.id }, select: { id: true } }));
}
