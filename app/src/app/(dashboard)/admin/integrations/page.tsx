import { redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { integrationStatusList } from "@/lib/integrationStatus";
import { INTEGRATION_GUIDES } from "@/lib/integrationGuides";
import IntegrationGuideBox from "@/components/admin/IntegrationGuideBox";
import { getAppBaseUrl } from "@/lib/appUrl";

export const dynamic = "force-dynamic";

// 최고관리자 › 연동 상태 (2026-11-27) — 키·연동이 준비됐는지 한눈에, 안 된 것은 어디서 무엇을 넣으면 되는지
export default async function AdminIntegrationsPage() {
  const session = await auth();
  if (!session?.user) redirect("/auth/login");
  if (session.user.role !== "SUPER_ADMIN") redirect("/");
  const list = await integrationStatusList();
  const notReady = list.filter((i) => !i.ready).length;
  const base = getAppBaseUrl();
  return (
    <div className="animate-fade-in space-y-5">
      <div>
        <h1 className="text-lg font-bold text-gray-900">연동 상태</h1>
        <p className="mt-0.5 text-xs text-gray-400">
          키·연동이 없는 기능은 손님·셀러에게 &lsquo;준비 중&rsquo; 안내가 보여요. 아래에서 설정하면 코드 수정 없이 바로 켜져요.
          {notReady > 0 ? ` 지금 준비 중 ${notReady}개.` : " 모두 연결돼 있어요."}
        </p>
      </div>
      <div className="grid items-start gap-3 sm:grid-cols-2">
        {list.map((i) => (
          <div key={i.key} className="rounded-xl border border-gray-100 bg-white p-4" data-testid={`integration-${i.key}`}>
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-bold text-gray-900">{i.name}</p>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${i.ready ? "bg-green-50 text-green-700" : "bg-amber-50 text-amber-700"}`}>
                {i.ready ? "연결됨" : "준비 중"}
              </span>
            </div>
            <p className="mt-1 text-[12px] text-gray-500">{i.purpose}</p>
            {!i.ready && (
              <div className="mt-2.5 rounded-lg bg-gray-50 p-2.5 text-[11px] leading-relaxed text-gray-600">
                {i.settingsHref ? (
                  <Link href={i.settingsHref} className="inline-flex items-center rounded-lg bg-brand-600 px-3 py-1.5 font-semibold text-white hover:bg-brand-700">
                    {i.settingsLabel} →
                  </Link>
                ) : (
                  <>
                    서버 환경설정(.env)에 넣을 값: <b className="text-gray-800">{i.envVars?.join(", ")}</b>
                    <br />넣은 뒤 서버를 다시 시작하면 바로 켜져요. (개발 담당에게 요청)
                  </>
                )}
              </div>
            )}
            <IntegrationGuideBox guide={INTEGRATION_GUIDES[i.key]} base={base} testId={`integration-guide-${i.key}`} />
          </div>
        ))}
      </div>
    </div>
  );
}

