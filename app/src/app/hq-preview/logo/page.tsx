import { firstParams } from "@/lib/firstParams";
import { notFound, redirect } from "next/navigation";
import { schemas } from "@/lib/hq/config";
import { isLocalPreview } from "@/lib/hq/settings";

export const dynamic = "force-dynamic";
export default function LogoPreview({
  searchParams,
}: {
  searchParams: { design?: string };
}) {
  searchParams = firstParams(searchParams);
  if (!isLocalPreview()) notFound();
  const design = schemas.design.safeParse(searchParams.design ?? "A");
  if (!design.success) notFound();
  // 이전 비교 주소도 선택 완료된 영문 시그니처로 연결한다.
  redirect(`/site-preview?design=${design.data}`);
}
