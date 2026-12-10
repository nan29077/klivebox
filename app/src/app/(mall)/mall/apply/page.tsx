import { redirect } from "next/navigation";
import ApplyView from "@/components/account/ApplyView";
import { getSessionUser } from "@/lib/mall/server";
import { MALL_NAME, MIDDLE_LABEL } from "@/lib/accountLabels";

export const dynamic = "force-dynamic";

// 인플루언서·총판·파트너 가입 신청 (2026-11-22)
export default async function MallApply() {
  const user = await getSessionUser();
  if (!user) redirect("/mall/login?callbackUrl=/mall/apply");
  return (
    <div className="mall-container py-8 md:py-12">
      <ApplyView mallName={MALL_NAME} middleLabel={MIDDLE_LABEL} />
    </div>
  );
}
