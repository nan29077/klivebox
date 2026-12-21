"use client";

import { useState } from "react";
import { Monitor, Smartphone } from "lucide-react";
import HexNumBadge from "@/components/shared/HexNumBadge";
import { liveSharePath } from "@/lib/live/share";
import { Tabs } from "@/components/ui/Tabs";

const programs = [
  { key: "PRISM", label: "PRISM 설정 순서", icon: <Smartphone size={14} aria-hidden /> },
  { key: "OBS", label: "OBS 설정 순서", icon: <Monitor size={14} aria-hidden /> },
] as const;

export default function StreamSetupGuide({ code, platform, live }: { code: string; platform: "IVS" | "YOUTUBE" | "EXTERNAL"; live: boolean }) {
  const [program, setProgram] = useState<(typeof programs)[number]["key"]>("PRISM");
  const direct = platform === "IVS";
  const server = direct ? "위 서버 주소(RTMPS)" : platform === "YOUTUBE" ? "위 YouTube RTMP 서버 주소" : "외부 서비스의 서버 주소";
  const steps = program === "PRISM"
    ? [
        "PRISM Live Studio에서 채널을 추가하세요. 휴대폰은 방송 준비 화면에서, PC는 상단 채널 목록에서 시작하세요.",
        "‘사용자 지정 RTMP(Custom RTMP)’를 선택하고 채널 이름을 입력하세요.",
        `${server}를 URL 칸에, 스트림 키를 스트림 키 칸에 붙여넣고 저장하세요.`,
        "저장한 채널을 켜고 PRISM에서 ‘방송 시작(Go Live)’을 누르세요.",
      ]
    : [
        "OBS Studio에서 ‘설정 → 방송’을 여세요.",
        platform !== "YOUTUBE"
          ? "서비스에서 ‘사용자 지정(Custom)’을 선택하세요."
          : "서비스에서 ‘YouTube - RTMP’ 또는 ‘사용자 지정(Custom)’을 선택하세요.",
        `${server}와 스트림 키를 각각 서버와 스트림 키 칸에 입력하세요.`,
        "‘확인’을 누른 뒤 OBS 메인 화면에서 ‘방송 시작’을 누르세요.",
      ];

  if (direct) {
    if (live) steps.push("‘송출 신호 수신 중’이 표시되면 시청 화면에서 영상과 소리를 확인하세요. 기존 방송이 그대로 이어집니다.");
    else steps.push("이 화면에 ‘송출 신호 수신 중’이 표시되면 라이브 카드의 ‘시작’을 눌러 방송을 공개하세요.");
  }

  return (
    <div className="rounded-xl border border-gray-200 bg-white">
      <Tabs
        ariaLabel="송출 프로그램 설정 순서"
        items={programs}
        value={program}
        onChange={setProgram}
        className="[&_button]:flex-1 [&_button]:justify-center [&_button]:px-1 [&_button]:text-xs [&_button[aria-selected=true]]:text-brand-700"
      />
      <div role="tabpanel" aria-label={`${program} 설정 순서`} tabIndex={0}>
        <ol className="space-y-2 p-3.5">
          {steps.map((step, index) => (
            <li key={index} className="flex items-start gap-2 text-xs leading-relaxed text-gray-700 break-keep">
              <HexNumBadge size={20} fontSize={10} className="shrink-0">{index + 1}</HexNumBadge>
              {step}
            </li>
          ))}
        </ol>
        {platform !== "EXTERNAL" && (
          <div className="mx-3.5 mb-3.5 rounded-xl bg-blue-50 px-3 py-2.5 text-xs leading-relaxed text-blue-950 break-keep">
            <p className="font-bold text-brand-700">{program} 실시간 지연 줄이기</p>
            {direct ? (
              <>
                <p>방송 전에 {program === "OBS" ? "설정 → 출력에서" : "송출 품질 설정에서 변경할 수 있다면"} H.264, 고정 비트레이트(CBR), 키프레임 간격 1초로 맞추세요.</p>
                <p>화면이 끊기면 간격을 2초로 늘리고 비트레이트를 낮추세요. 송출 지연 기능은 꺼 주세요.</p>
              </>
            ) : (
              <p>YouTube 스튜디오에서 시작 전에 ‘지연 시간 매우 짧게’를 선택하세요. 1080p 이하에서 사용하고, 끊기면 ‘지연 시간 짧게’로 조정하세요. {program}의 송출 지연 기능도 꺼 주세요.</p>
            )}
          </div>
        )}
        <details className="mx-3.5 mb-3.5 rounded-xl border border-slate-200 px-3 py-2.5 text-xs leading-relaxed text-slate-700">
          <summary className="cursor-pointer font-bold text-slate-900">방송 지연 측정</summary>
          <p className="mt-2">테스트 방송에서 송출 시계를 카메라로 비추거나 {program} 브라우저 소스로 넣으세요. 시계가 시청자에게도 보이므로 측정 후 제거해 주세요.</p>
          <p className="mt-1">측정 화면을 캡처해 기준 시계에서 영상 속 시각을 빼면 전체 지연을 알 수 있어요. 시계는 분·초·0.1초 단위입니다.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <a href="/live-clock" target="_blank" rel="noopener" className="rounded-lg border border-slate-200 px-3 py-2 font-bold">송출 시계 열기</a>
            {live && <a href={liveSharePath(code, "watch") + "?latency=1"} target="_blank" rel="noopener"
              className="rounded-lg bg-blue-700 px-3 py-2 font-bold text-white">측정 화면 열기</a>}
          </div>
          {!live && <p className="mt-1">라이브를 시작하면 측정 화면을 열 수 있어요.</p>}
        </details>
      </div>
    </div>
  );
}
