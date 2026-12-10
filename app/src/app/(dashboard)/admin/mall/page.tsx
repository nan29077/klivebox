import { redirect } from "next/navigation";
import { Suspense } from "react";
import { auth } from "@/lib/auth";
import { getSettingsMap } from "@/lib/settings";
import { mallAppearanceKey, readMallAppearance } from "@/lib/klivebox/siteImagery";
import MallAdmin from "@/components/admin/mall/MallAdmin";
import { mallPreview, mallReady } from "@/lib/mall/server";

export const dynamic = "force-dynamic";

export default async function AdminMallPage() {
  const session = await auth();
  if (!session) redirect("/auth/login");
  if (session.user.role !== "SUPER_ADMIN" || session.user.mfaRequired) redirect("/admin");
  return (
    <Suspense>
      <MallAdmin appearance={readMallAppearance((await getSettingsMap())[mallAppearanceKey])} ready={await mallReady()} preview={mallPreview()} />
    </Suspense>
  );
}
