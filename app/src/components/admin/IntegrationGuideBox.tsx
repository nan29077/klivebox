import type { IntegrationGuide } from "@/lib/integrationGuides";

// [연동 방법] — 기본은 접혀 있고, 누르면 ① 외부 사이트 발급 순서 ② 등록할 K 라이브 박스 주소 ③ .env 값 ④ K 라이브 박스 안에서 연결할 곳이 펼쳐진다
export default function IntegrationGuideBox({ guide, base, testId }: { guide?: IntegrationGuide; base: string; testId: string }) {
  if (!guide) return null;
  const title = "mb-1 text-[11px] font-bold text-gray-800";
  const marks = ["①", "②", "③", "④"];
  let n = 0;
  const no = () => marks[n++];
  return (
    <details className="group mt-2.5" data-testid={testId}>
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-gray-600 hover:bg-gray-50 [&::-webkit-details-marker]:hidden">
        연동 방법 <span className="transition-transform group-open:rotate-180">▾</span>
      </summary>
      <div className="mt-2 space-y-3 rounded-lg border border-gray-100 bg-gray-50/60 p-3 text-[11px] leading-relaxed text-gray-600">
        <div>
          <p className={title}>{no()} 외부 사이트에서 키 발급</p>
          <ol className="list-decimal space-y-0.5 pl-4">
            {guide.issue.map((s, k) => <li key={k}>{s}</li>)}
          </ol>
          {guide.links && guide.links.length > 0 && (
            <p className="mt-1 flex flex-wrap gap-x-3">
              {guide.links.map((l) => (
                <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand-700 underline">{l.label} ↗</a>
              ))}
            </p>
          )}
        </div>
        {guide.register && guide.register.length > 0 && (
          <div>
            <p className={title}>{no()} 외부 사이트에 등록할 K 라이브 박스 주소</p>
            {guide.register.map((r) => (
              <p key={r.path}>
                {r.label}: <code className="select-all break-all rounded bg-white px-1 py-0.5 font-mono text-[11px] text-gray-900">{base}{r.path}</code>
              </p>
            ))}
          </div>
        )}
        {guide.env && guide.env.length > 0 && (
          <div>
            <p className={title}>{no()} 서버 환경설정(.env)에 넣을 값</p>
            <ul className="space-y-0.5">
              {guide.env.map((e) => <li key={e} className="break-all font-mono text-[11px] text-gray-800">{e}</li>)}
            </ul>
            <p className="mt-0.5 text-gray-400">넣은 뒤 서버를 다시 시작하면 켜져요. (개발 담당에게 요청)</p>
          </div>
        )}
        <div>
          <p className={title}>{no()} K 라이브 박스에서 연결·사용하는 곳</p>
          <ul className="list-disc space-y-0.5 pl-4">
            {guide.inApp.map((s, k) => <li key={k}>{s}</li>)}
          </ul>
        </div>
        {guide.note && <p className="rounded bg-amber-50 px-2 py-1 text-amber-800">{guide.note}</p>}
      </div>
    </details>
  );
}
