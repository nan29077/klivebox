import BackLink from "@/components/shared/BackLink";
import { Icon } from '@/components/shared/Icon';
import { redirect } from "next/navigation";
import { requireBuyerSession } from "@/lib/buyerGuard";
import { prisma } from "@/lib/prisma";
import BuyerAccountActions from "@/components/shared/BuyerAccountActions";
import BuyerNotificationSettings from "@/components/shared/BuyerNotificationSettings";
import BuyerProfileEditForm from "@/components/shared/BuyerProfileEditForm";
import { preferredProfileImage } from "@/lib/defaults";
import AvatarPicker from "@/components/shared/AvatarPicker";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const session = await requireBuyerSession();

  const user = await prisma.user.findUnique({
    where: { id: session.user!.id },
    select: { name: true, email: true, phone: true, createdAt: true, avatar: true, image: true, password: true },
  });

  if (!user) redirect("/auth/login");

  // 구매회원 알림 수신 설정(종류별 ON/OFF)
  const buyer = await prisma.buyerProfile.findUnique({
    where: { userId: session.user!.id },
    select: { liveAlimtalkOptIn: true, notifyOrder: true },
  });


  return (
    <div className="animate-fade-in pb-4">
      <div className="sticky top-12 z-30 bg-white border-b border-gray-100 px-4 py-3">
        <div className="flex items-center gap-3">
          <BackLink fallback="/my" className="text-gray-500 hover:text-gray-900">
            <Icon name="ArrowRight" size={20} strokeWidth={1.5} className="rotate-180" />
          </BackLink>
          <h1 className="text-base font-bold text-gray-900">설정</h1>
        </div>
      </div>

      <div className="px-4 pt-4">
        {/* 내 가입정보 (닉네임/연락처 수정 + 이메일/가입일 확인) */}
        <BuyerProfileEditForm
          initial={{
            name: user.name,
            email: user.email,
            phone: user.phone,
            joinedAt: new Date(user.createdAt).toISOString(),
          }}
        />

        {/* 아바타 피커 */}
        <AvatarPicker currentAvatar={preferredProfileImage(null, user.avatar, user.image)} />

        {/* 알림 수신 설정 (구매회원) — 종류별 ON/OFF */}
        {buyer && (
          <BuyerNotificationSettings
            initial={{ liveAlimtalkOptIn: buyer.liveAlimtalkOptIn, notifyOrder: buyer.notifyOrder }}
          />
        )}

        {/* 비밀번호 변경·언어·회원 탈퇴 (2026-12-08 — 예전에는 눌러도 동작하지 않던 버튼) */}
        <BuyerAccountActions hasPassword={!!user.password} />
      </div>
    </div>
  );
}
