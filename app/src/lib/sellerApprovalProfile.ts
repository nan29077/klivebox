import { isDefaultProfileAvatar, randomSellerAvatar } from "@/lib/defaults";

// 구매자의 기본 아바타만 교체한다. 직접 올린 사진과 기존 셀러의 이미지는 유지한다.
export function sellerApprovalProfile(
  user: { role: string; avatar: string | null; image: string | null },
  partnerId: string | null,
) {
  const assign =
    user.role === "BUYER" &&
    !user.image &&
    (!user.avatar || isDefaultProfileAvatar(user.avatar));
  return {
    role: "SELLER" as const,
    managedByMiddleAdminId: partnerId,
    ...(assign ? { avatar: randomSellerAvatar() } : {}),
  };
}
